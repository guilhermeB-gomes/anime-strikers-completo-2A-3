import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CHARACTERS,
  TEAM_SIZE_PROFILES,
  getCharacter,
  listsPosition,
  validateLineup,
  type Character,
  type TeamSize,
} from '@strikers/shared';
import { budgetReserve, validateBid } from '../src/game-engine/auction-rules';
import { buildAuctionQueue } from '../src/game-engine/queue';
import { tallyTeamSizeVotes } from '../src/game-engine/team-size-vote';
import { decideBid, needFactor } from '../src/bots/bot-brain';
import { DomainError } from '../src/errors';
import type { GameService } from '../src/services/game-service';
import { MemoryRepository } from '../src/repositories/memory';
import type { RoomState } from '../src/types/state';
import { advance, alice, bob, carol, setup } from './helpers';

beforeEach(() => {
  vi.useFakeTimers({ now: 1_700_000_000_000 });
});
afterEach(() => {
  vi.useRealTimers();
});

const code = (fn: () => unknown): string => {
  try {
    fn();
  } catch (e) {
    if (e instanceof DomainError) return e.code;
    throw e;
  }
  return 'OK';
};
const hasGk = (c: Character): boolean => listsPosition(c, 'GOL');

describe('apuração da votação (função pura)', () => {
  const all: TeamSize[] = [5, 7, 11];
  it('sem votos vale o padrão 5', () => {
    expect(tallyTeamSizeVotes([null, null], all, null)).toMatchObject({ size: 5, tie: false, leaders: [] });
  });
  it('maioria simples vence', () => {
    expect(tallyTeamSizeVotes([7, 7, 5], all, null)).toMatchObject({ size: 7, tie: false, leaders: [7] });
  });
  it('empate fica pendente até o líder escolher entre os empatados', () => {
    expect(tallyTeamSizeVotes([5, 7], all, null)).toMatchObject({ size: null, tie: true, leaders: [5, 7] });
    expect(tallyTeamSizeVotes([5, 7], all, 7)).toMatchObject({ size: 7, tie: true });
    expect(tallyTeamSizeVotes([5, 7], all, 11).size).toBeNull(); // 11 não está entre os empatados
  });
  it('ignora votos em tamanhos indisponíveis', () => {
    expect(tallyTeamSizeVotes([11, 11, 5], [5, 7], null)).toMatchObject({ size: 5, counts: { 5: 1, 7: 0, 11: 0 } });
  });
});

describe('fila do leilão com goleiros', () => {
  it('tem o tamanho certo, sem repetição, é determinística e cabe no catálogo', () => {
    for (const size of [5, 7, 11] as const) {
      const { roster, maxParticipants } = TEAM_SIZE_PROFILES[size];
      const q = buildAuctionQueue(99, maxParticipants, roster);
      expect(q).toHaveLength(maxParticipants * roster);
      expect(new Set(q).size).toBe(q.length);
      expect(buildAuctionQueue(99, maxParticipants, roster)).toEqual(q);
    }
    expect(buildAuctionQueue(1, 8)).toHaveLength(56); // padrão do Marco 1: 7 por participante
  });

  it('inclui ao menos um goleiro por participante, para qualquer seed e tamanho', () => {
    for (const size of [5, 7, 11] as const) {
      for (let participants = 2; participants <= TEAM_SIZE_PROFILES[size].maxParticipants; participants++) {
        for (let seed = 1; seed <= 60; seed++) {
          const q = buildAuctionQueue(seed, participants, TEAM_SIZE_PROFILES[size].roster).map((id) => getCharacter(id));
          expect(q.filter(hasGk).length).toBeGreaterThanOrEqual(participants);
        }
      }
    }
  });

  it('espalha os goleiros pela fila (nenhum trecho de 12 leilões seguidos sem goleiro, com 7 participantes no tamanho 5)', () => {
    const q = buildAuctionQueue(7, 7, 6).map((id) => getCharacter(id));
    let gap = 0;
    let longest = 0;
    for (const c of q) {
      gap = hasGk(c) ? 0 : gap + 1;
      longest = Math.max(longest, gap);
    }
    expect(longest).toBeLessThan(12);
  });
});

describe('regras de leilão por tamanho', () => {
  const base = {
    auctionStatus: 'ACTIVE' as const,
    now: 0,
    endsAt: 15_000,
    startingBid: 3,
    currentBid: null,
    leaderId: null,
    bidderId: 'a',
    characterAlreadyOwned: false,
    amount: 3,
  };
  it('reserva de 1 M por titular que falta, para 5, 7 e 11', () => {
    expect(budgetReserve(0, 5)).toBe(4);
    expect(budgetReserve(0, 7)).toBe(6);
    expect(budgetReserve(0, 11)).toBe(10);
    expect(budgetReserve(10, 11)).toBe(0);
    expect(budgetReserve(2)).toBe(2); // padrão do Marco 1 (5 titulares)
  });
  it('elenco máximo respeita a sala: 6, 8 e 13 (7 nas salas antigas)', () => {
    for (const [rosterMax, starters] of [[6, 5], [8, 7], [13, 11]] as const) {
      expect(validateBid({ ...base, bidderBudget: 100, bidderRosterSize: rosterMax, rosterMax, starters })).toMatchObject({ ok: false, code: 'ROSTER_FULL' });
      expect(validateBid({ ...base, bidderBudget: 100, bidderRosterSize: rosterMax - 1, rosterMax, starters }).ok).toBe(true);
    }
    expect(validateBid({ ...base, bidderBudget: 100, bidderRosterSize: 6 }).ok).toBe(true); // padrão: Marco 1 aceita o sétimo
  });
  it('o orçamento protege a vaga dos titulares que faltam no tamanho 11', () => {
    const res = validateBid({ ...base, bidderBudget: 12, bidderRosterSize: 0, starters: 11, rosterMax: 13, amount: 5, startingBid: 3 });
    expect(res).toMatchObject({ ok: false, code: 'INSUFFICIENT_BUDGET' }); // 12 - 10 de reserva = 2 M
  });
});

describe('bots por tamanho', () => {
  const goku = getCharacter('dragon-ball-son-goku');
  const rng = () => 0.5;
  it('não dão lance com o elenco da sala cheio e usam as vagas da sala', () => {
    const roster = CHARACTERS.slice(0, 6);
    expect(decideBid({ level: 'NORMAL', character: goku, minNextBid: 2, budget: 80, roster, rosterMax: 6, starters: 5 }, rng)).toBeNull();
    expect(decideBid({ level: 'NORMAL', character: goku, minNextBid: 2, budget: 80, roster, rosterMax: 8, starters: 7 }, rng)).not.toBeNull();
  });
  it('a necessidade por posição vem das vagas da formação', () => {
    const mei = CHARACTERS.filter((c) => c.position === 'MEI').slice(0, 3);
    const candidate = CHARACTERS.filter((c) => c.position === 'MEI')[3] as Character;
    // com 3 vagas de meio-campo ainda falta um MEI; com apenas 1 vaga o personagem já está coberto
    expect(needFactor(candidate, mei, 13, { MEI: 4 })).toBeGreaterThan(needFactor(candidate, mei, 13, { MEI: 1 }));
  });
});

const solo = (service: GameService, maxPlayers: number) =>
  service.createRoom(alice, { mode: 'solo', maxPlayers, botSlots: 0, botLevel: 'NORMAL' });
const room = (service: GameService, who = alice) => {
  const s = service.getSnapshot(who.playerId);
  if (!s) throw new Error('sem snapshot');
  return s;
};

describe('votação do tamanho e orçamento no lobby', () => {
  it('sala nova: tamanho 5, 86 M, 5 titulares + 1 reserva, sem empate', () => {
    const { service } = setup();
    solo(service, 3);
    const r = room(service).room;
    expect(r).toMatchObject({ teamSize: 5, legacyRules: false, starters: 5, reserves: 1, rosterSize: 6, initialBudget: 86, teamSizeTie: [] });
    expect(r.availableTeamSizes).toEqual([5, 7, 11]);
    expect(r.participants.every((p) => p.budget === 86)).toBe(true);
  });

  it('votos mudam o tamanho em vigor e o orçamento de todos (5 → 7 → 11)', () => {
    const { service } = setup();
    const c = service.createRoom(alice, { mode: 'multi', maxPlayers: 4, botSlots: 1, botLevel: 'NORMAL' });
    service.joinRoom(bob, c);
    service.voteTeamSize(alice, 7);
    expect(room(service).room).toMatchObject({ teamSize: 7, initialBudget: 114, starters: 7, reserves: 1, rosterSize: 8 });
    service.voteTeamSize(bob, 7);
    service.voteTeamSize(alice, 11);
    expect(room(service).room.teamSizeTie).toEqual([7, 11]);
    expect(room(service).room.teamSizeVotes).toEqual({ 5: 0, 7: 1, 11: 1 });
    service.voteTeamSize(bob, 11);
    const r = room(service).room;
    expect(r).toMatchObject({ teamSize: 11, initialBudget: 186, starters: 11, reserves: 2, rosterSize: 13, teamSizeTie: [] });
    expect(r.participants.every((p) => p.budget === 186)).toBe(true);
    const mine = room(service).teams.find((t) => t.participantId === r.youId);
    expect(mine).toMatchObject({ formationId: '4-4-2', teamSize: 11 });
    expect(mine?.lineup).toHaveLength(11);
  });

  it('bots acompanham a preferência dos humanos e nunca desempatam', () => {
    const { service } = setup();
    const c = service.createRoom(alice, { mode: 'multi', maxPlayers: 5, botSlots: 2, botLevel: 'NORMAL' });
    service.joinRoom(bob, c);
    service.voteTeamSize(alice, 7);
    service.voteTeamSize(bob, 5);
    let r = room(service).room;
    expect(r.teamSizeTie).toEqual([5, 7]);
    expect(r.participants.filter((p) => p.isBot).every((p) => p.teamSizeVote === null)).toBe(true); // empate: abstêm-se
    service.voteTeamSize(bob, 7);
    r = room(service).room;
    expect(r.participants.filter((p) => p.isBot).every((p) => p.teamSizeVote === 7)).toBe(true);
    expect(r.teamSizeVotes).toEqual({ 5: 0, 7: 2, 11: 0 }); // votos dos bots não entram na contagem
  });

  it('empate: só o líder decide, entre os empatados, e o início exige a decisão', () => {
    const { service } = setup();
    const c = service.createRoom(alice, { mode: 'multi', maxPlayers: 3, botSlots: 0, botLevel: 'NORMAL' });
    service.joinRoom(bob, c);
    service.voteTeamSize(alice, 5);
    service.voteTeamSize(bob, 7);
    expect(code(() => service.startGame(alice))).toBe('TIE_PENDING');
    expect(code(() => service.chooseTeamSize(bob, 7))).toBe('NOT_HOST');
    expect(code(() => service.chooseTeamSize(alice, 11))).toBe('TEAM_SIZE_UNAVAILABLE');
    service.chooseTeamSize(alice, 7);
    expect(room(service).room.teamSize).toBe(7);
    expect(room(service).room.teamSizeTie).toEqual([]); // empate resolvido: a interface não deve mais mostrá-lo
    service.startGame(alice);
    expect(room(service).room.status).toBe('AUCTION');
  });

  it('entrar ou sair reinicia a votação (incluindo expulsão e ajuste de bots)', () => {
    const { service } = setup();
    const c = service.createRoom(alice, { mode: 'multi', maxPlayers: 5, botSlots: 0, botLevel: 'NORMAL' });
    service.joinRoom(bob, c);
    service.voteTeamSize(alice, 11);
    service.voteTeamSize(bob, 11);
    expect(room(service).room.teamSize).toBe(11);
    service.joinRoom(carol, c); // entrada
    const r = room(service).room;
    expect(r.teamSize).toBe(5);
    expect(r.participants.every((p) => p.teamSizeVote === null)).toBe(true);
    expect(r.participants.every((p) => p.budget === 86)).toBe(true);
    service.voteTeamSize(alice, 7);
    service.leaveRoom(carol); // saída
    expect(room(service).room.participants.every((p) => p.teamSizeVote === null)).toBe(true);
    service.joinRoom(carol, c);
    service.voteTeamSize(alice, 7);
    service.kickParticipant(alice, room(service).room.participants.find((p) => p.name === 'Carol')?.id as string); // expulsão
    expect(room(service).room.participants.every((p) => p.teamSizeVote === null)).toBe(true);
    service.voteTeamSize(alice, 7);
    service.updateSettings(alice, { maxPlayers: 5, botSlots: 1, botLevel: 'NORMAL' }); // bot entra
    expect(room(service).room.participants.every((p) => p.teamSizeVote === null || p.isBot)).toBe(true);
    expect(room(service).room.teamSizeVotes).toEqual({ 5: 0, 7: 0, 11: 0 });
  });

  it('11 jogadores só com até 4 participantes; o voto é recusado quando não cabe', () => {
    const { service } = setup();
    service.createRoom(alice, { mode: 'solo', maxPlayers: 5, botSlots: 4, botLevel: 'NORMAL' });
    expect(room(service).room.availableTeamSizes).toEqual([5, 7]);
    expect(code(() => service.voteTeamSize(alice, 11))).toBe('TEAM_SIZE_UNAVAILABLE');
    expect(code(() => service.voteTeamSize(alice, 9))).toBe('TEAM_SIZE_UNAVAILABLE');
    service.updateSettings(alice, { maxPlayers: 4, botSlots: 3, botLevel: 'NORMAL' });
    expect(room(service).room.availableTeamSizes).toEqual([5, 7, 11]);
    service.voteTeamSize(alice, 11);
    expect(room(service).room.teamSize).toBe(11);
  });

  it('salas novas têm no máximo 7 participantes', () => {
    const { service } = setup();
    expect(code(() => service.createRoom(alice, { mode: 'multi', maxPlayers: 8, botSlots: 0, botLevel: 'NORMAL' }))).toBe('VALIDATION');
    const c = service.createRoom(alice, { mode: 'multi', maxPlayers: 7, botSlots: 0, botLevel: 'NORMAL' });
    expect(c).toHaveLength(5);
    expect(code(() => service.updateSettings(alice, { maxPlayers: 8, botSlots: 0, botLevel: 'NORMAL' }))).toBe('VALIDATION');
  });

  it('o resultado fica bloqueado ao iniciar o leilão e o orçamento do tamanho vencedor vale', () => {
    const { service } = setup();
    service.createRoom(alice, { mode: 'solo', maxPlayers: 3, botSlots: 2, botLevel: 'NORMAL' });
    service.voteTeamSize(alice, 7);
    service.startGame(alice);
    expect(code(() => service.voteTeamSize(alice, 5))).toBe('WRONG_PHASE');
    expect(code(() => service.chooseTeamSize(alice, 5))).toBe('WRONG_PHASE');
    const r = room(service).room;
    expect(r).toMatchObject({ teamSize: 7, status: 'AUCTION', auctionTotal: 3 * 8 });
    expect(r.participants.every((p) => p.budget === 114)).toBe(true);
  });
});

describe('partidas completas por tamanho (bots, leilão, escalação e campeonato)', () => {
  async function playThrough(size: TeamSize, participants: number, inactivity = true) {
    const { service } = setup();
    if (inactivity) service.start(); // inatividade ligada, como no servidor: o humano parado vira piloto automático
    service.createRoom(alice, { mode: 'solo', maxPlayers: participants, botSlots: 0, botLevel: 'NORMAL' });
    service.voteTeamSize(alice, size);
    service.startGame(alice);
    for (let i = 0; i < 900 && room(service).room.status === 'AUCTION'; i++) await advance(5_000);
    const snap = room(service);
    expect(snap.room.status).toBe('TEAM_BUILDING');
    const profile = TEAM_SIZE_PROFILES[size];
    const owned = snap.room.participants.flatMap((p) => p.roster);
    expect(new Set(owned).size).toBe(owned.length);
    for (const p of snap.room.participants) {
      expect(p.budget).toBeGreaterThanOrEqual(0);
      expect(p.roster.length).toBeGreaterThanOrEqual(profile.starters);
      expect(p.roster.length).toBeLessThanOrEqual(profile.roster);
      const team = snap.teams.find((t) => t.participantId === p.id);
      expect(team?.lineup).toHaveLength(size);
      expect(team?.lineup.every((id) => id !== null)).toBe(true);
      expect(validateLineup(team?.lineup ?? [], p.roster, team?.formationId ?? '1-2-1')).toBeNull();
      const spent = (team?.roster ?? []).reduce((s, r) => s + r.price, 0);
      expect(p.budget + spent).toBe(profile.initialBudget);
    }
    service.confirmLineup(alice);
    service.startTournament(alice);
    service.playRound(alice, true);
    const end = room(service);
    expect(end.room.status).toBe('FINISHED');
    expect(end.tournament?.status).toBe('FINISHED');
    expect(end.tournament?.matches.length).toBe(end.tournament?.fixtures.length);
    service.shutdown();
    return end;
  }

  it('tamanho 5 com 7 participantes: elenco 6, orçamento 86', async () => {
    const end = await playThrough(5, 7);
    expect(end.room.participants).toHaveLength(7);
  }, 60_000);

  it('tamanho 7 com 7 participantes (fila = catálogo inteiro): elenco 8, orçamento 114', async () => {
    const end = await playThrough(7, 7);
    expect(end.room.auctionTotal).toBe(56);
  }, 60_000);

  it('tamanho 11 com 4 participantes: elenco 13, orçamento 186, partida de 11 jogadores', async () => {
    const end = await playThrough(11, 4);
    expect(end.room.auctionTotal).toBe(52);
    const first = end.tournament?.matches[0];
    expect(first?.events.some((e) => e.type === 'GOL' || e.type === 'FINALIZACAO' || e.type === 'DEFESA')).toBe(true);
  }, 60_000);
});

describe('humano que nunca dá lance (sem piloto automático): o fallback garante os titulares', () => {
  async function passive(size: TeamSize, participants: number) {
    const { service } = setup();
    service.createRoom(alice, { mode: 'solo', maxPlayers: participants, botSlots: 0, botLevel: 'NORMAL' });
    service.voteTeamSize(alice, size);
    service.startGame(alice);
    for (let i = 0; i < 900 && room(service).room.status === 'AUCTION'; i++) await advance(5_000);
    const snap = room(service);
    const me = snap.room.participants.find((p) => p.id === snap.room.youId);
    const team = snap.teams.find((t) => t.participantId === snap.room.youId);
    expect(snap.room.status).toBe('TEAM_BUILDING');
    expect(me?.roster.length).toBeGreaterThanOrEqual(TEAM_SIZE_PROFILES[size].starters);
    expect(me?.budget).toBeGreaterThanOrEqual(0);
    expect(team?.lineup.every((id) => id !== null)).toBe(true);
    service.confirmLineup(alice); // antes do fallback, esta confirmação ficava bloqueada
    service.shutdown();
  }
  it('tamanho 7 com 7 participantes (antes: 4 de 7 titulares)', async () => passive(7, 7), 60_000);
  it('tamanho 11 com 4 participantes (antes: 6 de 11 titulares)', async () => passive(11, 4), 60_000);
});

describe('escalação por formação no servidor', () => {
  async function toTeamBuilding(size: TeamSize, participants: number) {
    const ctx = setup();
    ctx.service.start();
    ctx.service.createRoom(alice, { mode: 'solo', maxPlayers: participants, botSlots: 0, botLevel: 'NORMAL' });
    ctx.service.voteTeamSize(alice, size);
    ctx.service.startGame(alice);
    for (let i = 0; i < 900 && room(ctx.service).room.status === 'AUCTION'; i++) await advance(5_000);
    return ctx;
  }

  it('aceita as formações do tamanho (e ids antigos) e recusa as de outro tamanho', async () => {
    const { service } = await toTeamBuilding(11, 3);
    const snap = room(service);
    const mine = snap.teams.find((t) => t.participantId === snap.room.youId);
    const lineup = mine?.lineup as string[];
    expect(code(() => service.setLineup(alice, { formation: '2-2-2', lineup }))).toBe('INVALID_LINEUP');
    expect(code(() => service.setLineup(alice, { formation: '4-4-2', lineup: lineup.slice(0, 5) }))).toBe('INVALID_LINEUP');
    service.setLineup(alice, { formation: '3-4-3', lineup });
    expect(room(service).teams.find((t) => t.participantId === snap.room.youId)).toMatchObject({ formation: 'defensiva', formationId: '3-4-3' });
    service.setLineup(alice, { formation: 'ofensiva', lineup }); // id antigo vira a formação equivalente do tamanho
    expect(room(service).teams.find((t) => t.participantId === snap.room.youId)?.formationId).toBe('4-3-3');
    service.shutdown();
  }, 60_000);

  it('jogador de linha no gol é recusado quando há goleiro; sem goleiro no elenco o improviso é aceito', () => {
    const roster = CHARACTERS.filter((c) => c.position === 'ZAG' || c.position === 'MEI' || c.position === 'ATA').slice(0, 6);
    const ids = roster.map((c) => c.id);
    const lineup = [ids[0], ids[1], ids[2], ids[3], ids[4]] as string[];
    expect(validateLineup(lineup, ids, '1-2-1')).toBeNull();
    const withKeeper = [...ids, 'blue-lock-gagamaru'];
    expect(validateLineup(lineup, withKeeper, '1-2-1')).toMatch(/goleiro/);
  });
});

describe('agentes livres: prioridade para goleiro', () => {
  it('quem termina sem goleiro recebe um goleiro primeiro, se houver algum livre', async () => {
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
    const field = CHARACTERS.filter((c) => !hasGk(c) && c.basePrice <= 2);
    for (const [i, p] of fx.participants.entries()) {
      p.budget = 40;
      const team = fx.teams[p.id];
      if (!team) continue;
      team.roster = field.slice(i * 3, i * 3 + 3).map((c) => ({ characterId: c.id, price: c.basePrice }));
    }
    await repo.saveRoom(fx);

    const second = setup({}, repo);
    await second.service.restore();
    await advance(5_000);
    const snap = second.service.getSnapshot(alice.playerId);
    expect(snap?.room.status).toBe('TEAM_BUILDING');
    for (const p of snap?.room.participants ?? []) {
      const chars = p.roster.map((id) => getCharacter(id));
      expect(chars.length).toBeGreaterThanOrEqual(5);
      expect(chars.some(hasGk)).toBe(true);
    }
    second.service.shutdown();
  });
});

describe('compatibilidade com salas do Marco 1', () => {
  /** Grava uma sala "antiga": regras LEGACY, formação e escalação no formato do Marco 1, 5 titulares + 2 reservas, 100 M. */
  async function legacyFixture(status: 'LOBBY' | 'TEAM_BUILDING') {
    const repo = new MemoryRepository();
    const first = setup({}, repo);
    first.service.createRoom(alice, { mode: 'solo', maxPlayers: 2, botSlots: 0, botLevel: 'NORMAL' });
    await first.service.flush();
    first.service.shutdown();
    const [stored] = await repo.loadRecentRooms(0);
    const fx = stored as RoomState;
    fx.rules = 'LEGACY';
    fx.teamSize = 5;
    fx.status = status;
    const gaara = getCharacter('naruto-gaara');
    const ata = CHARACTERS.filter((c) => c.position === 'ATA' && !hasGk(c));
    const mei = CHARACTERS.filter((c) => c.position === 'MEI' && !hasGk(c));
    const zag = CHARACTERS.filter((c) => c.position === 'ZAG' && !hasGk(c));
    const squad = [ata[0], ata[1], mei[0], mei[1], zag[0], gaara, ata[2]] as Character[];
    for (const p of fx.participants) {
      p.budget = 100;
      const team = fx.teams[p.id];
      if (!team) continue;
      team.roster = status === 'LOBBY' ? [] : squad.map((c) => ({ characterId: c.id, price: 5 }));
      if (status === 'TEAM_BUILDING') {
        p.budget = 65;
        // Escalação do Marco 1: GOL, ZAG, MEI, LIVRE, ATA — com um atacante no gol e o goleiro (Gaara) no banco.
        (team as { formation: string }).formation = 'ofensiva';
        team.lineup = [ata[0], zag[0], mei[0], mei[1], ata[1]].map((c) => (c as Character).id);
        p.lineupConfirmed = false;
      }
    }
    await repo.saveRoom(fx);
    return { repo, squad, gaara };
  }

  it('Gaara (GOL secundário) existe como alternativa no gol a 100%', () => {
    const gaara = getCharacter('naruto-gaara');
    expect(gaara.position).not.toBe('GOL');
    expect(gaara.secondaryPositions).toContain('GOL');
  });

  it('restaura sala antiga em montagem: 7 no elenco, orçamento salvo, formação e escalação migradas com o goleiro do banco', async () => {
    const { repo, squad, gaara } = await legacyFixture('TEAM_BUILDING');
    const ctx = setup({}, repo);
    await ctx.service.restore();
    const snap = ctx.service.getSnapshot(alice.playerId);
    expect(snap?.room).toMatchObject({ legacyRules: true, teamSize: 5, starters: 5, reserves: 2, rosterSize: 7 });
    const me = snap?.room.participants.find((p) => p.id === snap.room.youId);
    expect(me?.budget).toBe(65);
    expect(me?.roster).toEqual(squad.map((c) => c.id));
    const team = snap?.teams.find((t) => t.participantId === snap.room.youId);
    expect(team).toMatchObject({ formation: 'ofensiva', formationId: '1-1-2', teamSize: 5 });
    expect(team?.lineup[0]).toBe(gaara.id); // goleiro do banco entra no gol
    expect(team?.profile.warnings.some((w) => w.code === 'IMPROVISED_GOALKEEPER')).toBe(false);
    expect(validateLineup(team?.lineup ?? [], squad.map((c) => c.id), '1-1-2')).toBeNull();
    // 5 titulares distintos, todos do elenco
    expect(new Set(team?.lineup).size).toBe(5);
    ctx.service.confirmLineup(alice);
    ctx.service.shutdown();
  });

  it('sala antiga no lobby: sem votação, 100 M, elenco de 7 e fila de 7 por participante', async () => {
    const { repo } = await legacyFixture('LOBBY');
    const ctx = setup({}, repo);
    await ctx.service.restore();
    expect(code(() => ctx.service.voteTeamSize(alice, 7))).toBe('TEAM_SIZE_UNAVAILABLE');
    expect(code(() => ctx.service.chooseTeamSize(alice, 7))).toBe('TEAM_SIZE_UNAVAILABLE');
    const r = ctx.service.getSnapshot(alice.playerId)?.room;
    expect(r).toMatchObject({ legacyRules: true, teamSize: 5, initialBudget: 100, rosterSize: 7, reserves: 2 });
    ctx.service.startGame(alice);
    const started = ctx.service.getSnapshot(alice.playerId)?.room;
    expect(started?.participants.every((p) => p.budget === 100)).toBe(true);
    expect(started?.auctionTotal).toBe(2 * 7);
    ctx.service.shutdown();
  });
});
