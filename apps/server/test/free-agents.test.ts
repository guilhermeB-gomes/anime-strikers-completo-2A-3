import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHARACTERS, getCharacter, listsPosition, mulberry32, rngInt, shuffle, type Character } from '@strikers/shared';
import { pickFallbackAgent } from '../src/game-engine/free-agents';
import { logger } from '../src/logger';
import { MemoryRepository } from '../src/repositories/memory';
import type { RoomState } from '../src/types/state';
import { advance, alice, setup } from './helpers';

beforeEach(() => {
  vi.useFakeTimers({ now: 1_700_000_000_000 });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const gk = (c: Character) => listsPosition(c, 'GOL');
const flat = () => 0;

describe('pickFallbackAgent (função pura)', () => {
  it('nunca ultrapassa o orçamento: 2000 casos aleatórios', () => {
    const rng = mulberry32(5);
    for (let i = 0; i < 2000; i++) {
      const unowned = shuffle(CHARACTERS, rng).slice(0, rngInt(rng, 1, 40));
      const budget = rngInt(rng, 0, 60);
      const missing = rngInt(rng, 1, 10);
      const pick = pickFallbackAgent({ budget, missing, needsKeeper: rng() < 0.5, unowned, gain: (c) => c.ovr });
      if (pick) {
        expect(pick.basePrice).toBeLessThanOrEqual(budget);
        expect(unowned).toContain(pick);
      } else {
        expect(unowned.every((c) => c.basePrice > budget)).toBe(true);
      }
    }
  });

  it('retorna null quando nenhum personagem livre cabe no orçamento', () => {
    const unowned = CHARACTERS.filter((c) => c.basePrice >= 4);
    expect(pickFallbackAgent({ budget: 3, missing: 1, needsKeeper: true, unowned, gain: flat })).toBeNull();
    expect(pickFallbackAgent({ budget: 5, missing: 1, needsKeeper: false, unowned: [], gain: flat })).toBeNull();
  });

  it('prioriza goleiro quando falta e há um viável', () => {
    const unowned = CHARACTERS.filter((c) => c.basePrice >= 4);
    const pick = pickFallbackAgent({ budget: 40, missing: 2, needsKeeper: true, unowned, gain: (c) => (gk(c) ? 0 : 100) });
    expect(pick && gk(pick)).toBe(true);
    const other = pickFallbackAgent({ budget: 40, missing: 2, needsKeeper: false, unowned, gain: (c) => (gk(c) ? 0 : 100) });
    expect(other && gk(other)).toBe(false);
  });

  it('deixa dinheiro para as vagas que faltam: não gasta tudo em um personagem caro', () => {
    const cheap = CHARACTERS.filter((c) => c.basePrice === 4).slice(0, 3);
    const dear = CHARACTERS.find((c) => c.basePrice >= 10) as Character;
    // faltam 3 vagas, orçamento 14: o caro (≥10) deixaria ≤4, e as outras duas vagas custam ≥ 4 + 4
    const pick = pickFallbackAgent({ budget: 14, missing: 3, needsKeeper: false, unowned: [dear, ...cheap], gain: (c) => (c.id === dear.id ? 999 : 1) });
    expect(pick?.basePrice).toBe(4);
    // se só cabe o caro, ele é contratado mesmo assim (preenche o que dá)
    expect(pickFallbackAgent({ budget: dear.basePrice, missing: 3, needsKeeper: false, unowned: [dear], gain: flat })?.id).toBe(dear.id);
  });

  it('sem opção viável, contrata o mais barato para preencher o máximo de vagas', () => {
    const unowned = CHARACTERS.filter((c) => c.basePrice >= 4).slice(0, 8);
    const cheapest = Math.min(...unowned.map((c) => c.basePrice));
    const pick = pickFallbackAgent({ budget: cheapest + 1, missing: 6, needsKeeper: false, unowned, gain: (c) => c.ovr });
    expect(pick?.basePrice).toBe(cheapest);
  });
});

/** Sala V2 de tamanho 5 em fim de leilão: a Alice tem `aliceRoster` e os 3 bots dividem todos os personagens de até 3 M. */
async function fixture(opts: { aliceBudget: number; aliceRoster: Character[] }) {
  const repo = new MemoryRepository();
  const first = setup({}, repo);
  first.service.createRoom(alice, { mode: 'solo', maxPlayers: 4, botSlots: 0, botLevel: 'NORMAL' });
  await first.service.flush();
  first.service.shutdown();
  const [stored] = await repo.loadRecentRooms(0);
  const fx = stored as RoomState;
  fx.status = 'AUCTION';
  fx.queue = [];
  fx.queueIndex = 0;
  const cheap = CHARACTERS.filter((c) => c.basePrice <= 3);
  const me = fx.participants.find((p) => p.name === 'Alice') as RoomState['participants'][number];
  const bots = fx.participants.filter((p) => p.isBot);
  me.budget = opts.aliceBudget;
  (fx.teams[me.id] as { roster: unknown }).roster = opts.aliceRoster.map((c) => ({ characterId: c.id, price: c.basePrice }));
  const botRosters = new Map<string, string[]>();
  bots.forEach((b, i) => {
    b.budget = 30;
    const own = cheap.filter((_, k) => k % bots.length === i);
    botRosters.set(b.id, own.map((c) => c.id));
    (fx.teams[b.id] as { roster: unknown }).roster = own.map((c) => ({ characterId: c.id, price: c.basePrice }));
  });
  await repo.saveRoom(fx);
  const ctx = setup({}, repo);
  await ctx.service.restore();
  await advance(5_000);
  const snap = ctx.service.getSnapshot(alice.playerId);
  const mine = snap?.room.participants.find((p) => p.id === snap.room.youId);
  return { ...ctx, snap, mine, botRosters };
}

describe('fallback dos agentes livres no GameService', () => {
  const hired = CHARACTERS.filter((c) => c.basePrice >= 4 && !gk(c) && c.position !== 'GOL').slice(0, 3);

  it('garante a vaga quando não há agentes baratos: goleiro primeiro, dentro do orçamento, sem tocar nos contratados, com registro', async () => {
    const warn = vi.spyOn(logger, 'warn');
    const { snap, mine, service, botRosters } = await fixture({ aliceBudget: 40, aliceRoster: hired });
    expect(snap?.room.status).toBe('TEAM_BUILDING');
    const roster = mine?.roster ?? [];
    expect(roster.slice(0, 3)).toEqual(hired.map((c) => c.id)); // contratados intactos e na mesma ordem
    expect(roster.length).toBe(5); // 5 titulares
    expect(roster.slice(3).some((id) => gk(getCharacter(id)))).toBe(true); // goleiro priorizado
    const team = snap?.teams.find((t) => t.participantId === snap.room.youId);
    const spent = (team?.roster ?? []).reduce((s, r) => s + r.price, 0);
    expect((mine?.budget ?? -1)).toBeGreaterThanOrEqual(0);
    const signedNow = (team?.roster ?? []).slice(3).reduce((sum, r) => sum + r.price, 0);
    expect((mine?.budget ?? 0) + signedNow).toBe(40); // só as contratações de emergência saíram do orçamento
    expect(spent).toBe(hired.reduce((sum, c) => sum + c.basePrice, 0) + signedNow);
    expect(team?.lineup.every((id) => id !== null)).toBe(true);
    for (const [botId, before] of botRosters) {
      expect(snap?.teams.find((t) => t.participantId === botId)?.roster.map((r) => r.characterId)).toEqual(before); // times dos bots intactos
    }
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Fallback de agentes livres acionado'));
    service.shutdown();
  });

  it('avisa o jogador (notice de aviso) quando o fallback entra', async () => {
    const { spy, service } = await fixture({ aliceBudget: 40, aliceRoster: hired });
    expect(spy.notices.some((n) => n.notice.kind === 'warning' && /Vaga garantida/.test(n.notice.message))).toBe(true);
    service.shutdown();
  });

  it('orçamento justo: preenche as duas vagas e termina com saldo ≥ 0', async () => {
    const { mine, snap, service } = await fixture({ aliceBudget: 9, aliceRoster: hired });
    expect(mine?.roster.length).toBe(5);
    expect(mine?.budget).toBeGreaterThanOrEqual(0);
    expect(snap?.teams.find((t) => t.participantId === snap.room.youId)?.lineup.every((id) => id !== null)).toBe(true);
    service.shutdown();
  });

  it('sem nenhum personagem que caiba no orçamento: não contrata, não fica negativo e registra erro', async () => {
    const error = vi.spyOn(logger, 'error');
    const { mine, service } = await fixture({ aliceBudget: 3, aliceRoster: hired });
    expect(mine?.roster).toHaveLength(3);
    expect(mine?.budget).toBe(3);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('Time incompleto após o fallback'));
    service.shutdown();
  });

  it('sem necessidade, o fallback não entra (agentes baratos bastam)', async () => {
    const warn = vi.spyOn(logger, 'warn');
    const repo = new MemoryRepository();
    const first = setup({}, repo);
    first.service.createRoom(alice, { mode: 'solo', maxPlayers: 2, botSlots: 0, botLevel: 'NORMAL' });
    await first.service.flush();
    first.service.shutdown();
    const [stored] = await repo.loadRecentRooms(0);
    const fx = stored as RoomState;
    fx.status = 'AUCTION';
    fx.queue = [];
    fx.queueIndex = 0;
    for (const p of fx.participants) p.budget = 40;
    await repo.saveRoom(fx);
    const ctx = setup({}, repo);
    await ctx.service.restore();
    await advance(5_000);
    expect(ctx.service.getSnapshot(alice.playerId)?.room.status).toBe('TEAM_BUILDING');
    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('Fallback'));
    ctx.service.shutdown();
  });
});
