import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { INACTIVITY } from '@strikers/shared';
import { DomainError } from '../src/errors';
import type { GameService } from '../src/services/game-service';
import { advance, alice, bob, carol, setup, type SpyBroadcaster } from './helpers';

beforeEach(() => {
  vi.useFakeTimers({ now: 1_700_000_000_000 });
});
afterEach(() => {
  vi.useRealTimers();
});

const code = (fn: () => unknown): string | undefined => {
  try {
    fn();
  } catch (e) {
    if (e instanceof DomainError) return e.code;
    throw e;
  }
  return undefined;
};

const base = { mode: 'multi', maxPlayers: 4, botSlots: 0, botLevel: 'NORMAL' } as const;
const me = (s: GameService, who: { playerId: string }) => {
  const snap = s.getSnapshot(who.playerId);
  const p = snap?.room.participants.find((x) => x.id === snap.room.youId);
  if (!snap || !p) throw new Error('sem snapshot');
  return { snap, p };
};

describe('salas públicas e privadas', () => {
  it('lista só salas públicas, com nome, modo, vagas e status; privadas nunca aparecem', () => {
    const { service } = setup();
    service.createRoom(alice, { ...base, name: 'Sala dos Brabos', visibility: 'PUBLIC' });
    service.createRoom(bob, { ...base, name: 'Segredo', visibility: 'PRIVATE' });
    service.createRoom(carol, { ...base, maxPlayers: 3, botSlots: 1, visibility: 'PUBLIC' });
    const list = service.listPublicRooms();
    expect(list).toHaveLength(2);
    expect(list.map((r) => r.name).sort()).toEqual(['Sala de Carol', 'Sala dos Brabos']);
    expect(list.find((r) => r.name === 'Sala dos Brabos')).toMatchObject({ gameMode: 'FUTEBOL', status: 'LOBBY', humans: 1, humanCapacity: 4, maxPlayers: 4, bots: 0, locked: false, joinable: true });
    expect(list.find((r) => r.name === 'Sala de Carol')).toMatchObject({ humans: 1, humanCapacity: 2, bots: 1 });
    expect(JSON.stringify(list)).not.toContain('Segredo');
  });

  it('padrão é privada, futebol e "Sala de <anfitrião>"; Combate ainda não está disponível', () => {
    const { service } = setup();
    service.createRoom(alice, base);
    const room = service.getSnapshot(alice.playerId)?.room;
    expect(room).toMatchObject({ name: 'Sala de Alice', visibility: 'PRIVATE', gameMode: 'FUTEBOL', locked: false });
    expect(service.listPublicRooms()).toHaveLength(0);
    expect(code(() => service.createRoom(bob, { ...base, gameMode: 'COMBATE' }))).toBe('MODE_UNAVAILABLE');
  });

  it('deixa de ser "entrável" quando cheia, trancada ou iniciada, e some ao terminar', () => {
    const { service } = setup();
    const c = service.createRoom(alice, { ...base, maxPlayers: 2, visibility: 'PUBLIC' });
    expect(service.listPublicRooms()[0]?.joinable).toBe(true);
    service.setLocked(alice, true);
    expect(service.listPublicRooms()[0]).toMatchObject({ locked: true, joinable: false });
    service.setLocked(alice, false);
    service.joinRoom(bob, c);
    expect(service.listPublicRooms()[0]?.joinable).toBe(false);
    service.startGame(alice);
    expect(service.listPublicRooms()[0]).toMatchObject({ status: 'AUCTION', joinable: false });
  });

  it('sala trancada recusa novos jogadores, mas quem já está nela reconecta', () => {
    const { service } = setup();
    const c = service.createRoom(alice, base);
    service.joinRoom(bob, c);
    service.setLocked(alice, true);
    expect(code(() => service.joinRoom(carol, c))).toBe('ROOM_LOCKED');
    expect(code(() => service.setLocked(bob, false))).toBe('NOT_HOST');
    service.setConnected(bob.playerId, false);
    expect(service.joinRoom(bob, c)).toBe(c);
    service.setLocked(alice, false);
    expect(service.joinRoom(carol, c)).toBe(c);
  });
});

describe('líder: expulsar, transferir, silenciar', () => {
  it('expulsa no lobby, bloqueia o retorno e avisa o expulso; valida alvos', () => {
    const { service, spy } = setup();
    const c = service.createRoom(alice, { ...base, botSlots: 1 });
    service.joinRoom(bob, c);
    const bobId = me(service, bob).p.id;
    const botId = service.getSnapshot(alice.playerId)?.room.participants.find((p) => p.isBot)?.id as string;
    expect(code(() => service.kickParticipant(bob, bobId))).toBe('NOT_HOST');
    expect(code(() => service.kickParticipant(alice, me(service, alice).p.id))).toBe('TARGET_INVALID');
    expect(code(() => service.kickParticipant(alice, botId))).toBe('TARGET_INVALID');
    expect(code(() => service.kickParticipant(alice, 'nao-existe'))).toBe('TARGET_NOT_FOUND');
    service.kickParticipant(alice, bobId);
    expect(service.getSnapshot(bob.playerId)).toBeNull();
    expect(spy.kickedPlayers).toEqual([{ playerId: bob.playerId, reason: 'KICKED' }]);
    expect(service.getSnapshot(alice.playerId)?.room.participants.some((p) => p.name === 'Bob')).toBe(false);
    expect(code(() => service.joinRoom(bob, c))).toBe('BANNED');
    expect(service.joinRoom(carol, c)).toBe(c); // a vaga foi liberada na hora
  });

  it('não expulsa depois que a partida começa', () => {
    const { service } = setup();
    const c = service.createRoom(alice, { ...base, maxPlayers: 2 });
    service.joinRoom(bob, c);
    service.startGame(alice);
    expect(code(() => service.kickParticipant(alice, me(service, bob).p.id))).toBe('WRONG_PHASE');
  });

  it('transfere a liderança a qualquer momento; só o novo líder administra', async () => {
    const { service } = setup();
    const c = service.createRoom(alice, { ...base, maxPlayers: 2 });
    service.joinRoom(bob, c);
    const bobId = me(service, bob).p.id;
    expect(code(() => service.transferLeader(bob, bobId))).toBe('NOT_HOST');
    expect(code(() => service.transferLeader(alice, me(service, alice).p.id))).toBe('TARGET_INVALID');
    service.transferLeader(alice, bobId);
    expect(service.getSnapshot(alice.playerId)?.room.hostId).toBe(bobId);
    expect(code(() => service.setLocked(alice, true))).toBe('NOT_HOST');
    service.setLocked(bob, true);
    service.startGame(bob);
    await advance(3_000);
    service.transferLeader(bob, me(service, alice).p.id); // também durante a partida
    expect(service.getSnapshot(bob.playerId)?.room.hostId).toBe(me(service, alice).p.id);
  });

  it('liderança passa sozinha quando o líder sai, ou fica desconectado por 60 s', async () => {
    const { service } = setup();
    const c = service.createRoom(alice, { ...base, maxPlayers: 2 });
    service.joinRoom(bob, c);
    service.startGame(alice);
    service.start();
    service.setConnected(alice.playerId, false);
    await advance(INACTIVITY.leaderDisconnectMs - 2_000);
    expect(service.getSnapshot(bob.playerId)?.room.hostId).toBe(me(service, alice).p.id);
    service.setConnected(alice.playerId, true); // voltou a tempo: continua líder
    await advance(10_000);
    expect(service.getSnapshot(bob.playerId)?.room.hostId).toBe(me(service, alice).p.id);

    service.setConnected(alice.playerId, false);
    await advance(INACTIVITY.leaderDisconnectMs + 2_000);
    expect(service.getSnapshot(bob.playerId)?.room.hostId).toBe(me(service, bob).p.id);
    service.shutdown();
  });

  it('o líder que sai no meio da partida passa o comando a outro humano', async () => {
    const { service } = setup();
    const c = service.createRoom(alice, { ...base, maxPlayers: 3 });
    service.joinRoom(bob, c);
    service.joinRoom(carol, c);
    service.startGame(alice);
    await advance(3_000);
    service.leaveRoom(alice);
    const hostId = service.getSnapshot(bob.playerId)?.room.hostId;
    expect([me(service, bob).p.id, me(service, carol).p.id]).toContain(hostId);
  });
});

describe('chat', () => {
  function twoPlayers() {
    const ctx = setup();
    const c = ctx.service.createRoom(alice, { ...base, maxPlayers: 2 });
    ctx.service.joinRoom(bob, c);
    return ctx;
  }

  it('entrega a mensagem com autor, guarda o histórico e devolve no snapshot', () => {
    const { service, spy } = twoPlayers();
    service.sendChat(bob, 'boa sorte, pessoal!');
    expect(spy.chats).toHaveLength(1);
    expect(spy.chats[0]).toMatchObject({ name: 'Bob', text: 'boa sorte, pessoal!', masked: false });
    expect(service.getSnapshot(alice.playerId)?.chat.map((m) => m.text)).toEqual(['boa sorte, pessoal!']);
  });

  it('valida no servidor: 120 caracteres, links, telefones; ofensas são mascaradas', () => {
    const { service, spy } = twoPlayers();
    expect(code(() => service.sendChat(bob, 'a'.repeat(121)))).toBe('CHAT_BLOCKED');
    expect(code(() => service.sendChat(bob, 'veja https://site.com'))).toBe('CHAT_BLOCKED');
    expect(code(() => service.sendChat(bob, 'zap 11 99999-8888'))).toBe('CHAT_BLOCKED');
    expect(code(() => service.sendChat(bob, '   '))).toBe('CHAT_BLOCKED');
    service.sendChat(bob, 'que merda de lance');
    expect(spy.chats.at(-1)).toMatchObject({ text: 'que ***** de lance', masked: true });
    expect(service.getSnapshot(alice.playerId)?.chat).toHaveLength(1);
  });

  it('o líder silencia e dessilencia; só o líder pode; o silenciado não consegue falar', () => {
    const { service } = twoPlayers();
    const bobId = me(service, bob).p.id;
    expect(code(() => service.setMuted(bob, me(service, alice).p.id, true))).toBe('NOT_HOST');
    expect(code(() => service.setMuted(alice, me(service, alice).p.id, true))).toBe('TARGET_INVALID');
    service.setMuted(alice, bobId, true);
    expect(me(service, bob).p.muted).toBe(true);
    expect(code(() => service.sendChat(bob, 'oi'))).toBe('CHAT_MUTED');
    service.sendChat(alice, 'oi'); // o líder continua falando
    service.setMuted(alice, bobId, false);
    expect(code(() => service.sendChat(bob, 'oi'))).toBeUndefined();
  });

  it('limita spam: 5 mensagens a cada 10 s', async () => {
    const { service } = twoPlayers();
    for (let i = 0; i < 5; i++) service.sendChat(bob, `msg ${i}`);
    expect(code(() => service.sendChat(bob, 'msg 6'))).toBe('RATE_LIMITED');
    service.sendChat(alice, 'outro jogador não é afetado');
    await advance(10_001);
    expect(code(() => service.sendChat(bob, 'agora vai'))).toBeUndefined();
  });

  it('guarda só as 50 últimas mensagens', async () => {
    const { service } = twoPlayers();
    for (let i = 0; i < 60; i++) {
      service.sendChat(i % 2 === 0 ? alice : bob, `mensagem ${i}`);
      if (i % 4 === 3) await advance(10_001);
    }
    const chat = service.getSnapshot(alice.playerId)?.chat ?? [];
    expect(chat).toHaveLength(50);
    expect(chat.at(-1)?.text).toBe('mensagem 59');
    expect(chat[0]?.text).toBe('mensagem 10');
  });
});

describe('inatividade no saguão', () => {
  const warningOf = (s: GameService, who: { playerId: string }) => me(s, who).p.warning;

  it('avisa após 3 min sem "Pronto", dá 10 s e remove; o líder é isento; a vaga é liberada', async () => {
    const { service, spy } = setup();
    const c = service.createRoom(alice, { ...base, maxPlayers: 3 });
    service.joinRoom(bob, c);
    service.start();
    await advance(INACTIVITY.lobbyIdleMs - 1_000);
    expect(warningOf(service, bob)).toBeNull();
    await advance(2_000);
    const w = warningOf(service, bob);
    expect(w).toMatchObject({ kind: 'LOBBY_READY' });
    expect((w?.deadline ?? 0) - Date.now()).toBeLessThanOrEqual(INACTIVITY.graceMs);
    expect(spy.notices.some((n) => n.to === bob.playerId && n.notice.message.includes('10s'))).toBe(true);
    expect(warningOf(service, alice)).toBeNull(); // líder isento
    expect(service.getSnapshot(alice.playerId)?.room.participants).toHaveLength(2);

    await advance(INACTIVITY.graceMs + 1_500);
    expect(service.getSnapshot(bob.playerId)).toBeNull();
    expect(spy.kickedPlayers).toEqual([{ playerId: bob.playerId, reason: 'INACTIVE' }]);
    expect(service.getSnapshot(alice.playerId)?.room.participants.map((p) => p.name)).toEqual(['Alice']);
    expect(service.joinRoom(bob, c)).toBe(c); // removido por inatividade não é banido
    expect(service.joinRoom(carol, c)).toBe(c);
    service.shutdown();
  });

  it('clicar em "Pronto" ou confirmar presença cancela o aviso; quem está pronto nunca é avisado', async () => {
    const { service } = setup();
    const c = service.createRoom(alice, { ...base, maxPlayers: 3 });
    service.joinRoom(bob, c);
    service.joinRoom(carol, c);
    service.start();
    service.setReady(carol, true);
    await advance(INACTIVITY.lobbyIdleMs + 1_500);
    expect(warningOf(service, bob)?.kind).toBe('LOBBY_READY');
    expect(warningOf(service, carol)).toBeNull();
    service.setReady(bob, true);
    expect(warningOf(service, bob)).toBeNull();
    await advance(INACTIVITY.lobbyIdleMs + INACTIVITY.graceMs + 5_000);
    expect(service.getSnapshot(alice.playerId)?.room.participants).toHaveLength(3);

    service.setReady(bob, false); // volta a ficar "não pronto": novo ciclo de 3 min
    await advance(INACTIVITY.lobbyIdleMs - 2_000);
    expect(warningOf(service, bob)).toBeNull();
    await advance(3_500);
    expect(warningOf(service, bob)).not.toBeNull();
    service.confirmActivity(bob);
    expect(warningOf(service, bob)).toBeNull();
    service.shutdown();
  });

  it('só o próprio jogador vê o aviso dele', async () => {
    const { service } = setup();
    const c = service.createRoom(alice, { ...base, maxPlayers: 2 });
    service.joinRoom(bob, c);
    service.start();
    await advance(INACTIVITY.lobbyIdleMs + 1_500);
    const alicesView = service.getSnapshot(alice.playerId)?.room.participants.find((p) => p.name === 'Bob');
    expect(alicesView?.warning).toBeNull();
    expect(warningOf(service, bob)).not.toBeNull();
    service.shutdown();
  });
});

describe('inatividade no leilão e piloto automático', () => {
  async function auctionWith(ctxOverrides = {}) {
    const ctx = setup(ctxOverrides);
    const c = ctx.service.createRoom(alice, { ...base, maxPlayers: 2 });
    ctx.service.joinRoom(bob, c);
    ctx.service.setReady(bob, true);
    ctx.service.startGame(alice);
    ctx.service.start();
    await advance(3_000);
    return ctx;
  }
  const keepAlive = (s: GameService) => s.confirmActivity(alice);

  it('após 3 min sem interação avisa; +10 s depois um bot assume o time e disputa o leilão', async () => {
    const { service } = await auctionWith();
    // 3 s já se passaram desde o início. Aos ~168 s ainda não há aviso.
    for (let t = 0; t < 165_000; t += 5_000) {
      keepAlive(service);
      await advance(5_000);
    }
    keepAlive(service);
    expect(me(service, bob).p.warning).toBeNull();
    await advance(15_000); // ~183 s: passou dos 3 min
    keepAlive(service);
    expect(me(service, bob).p.warning).toMatchObject({ kind: 'AUCTION_IDLE' });
    expect(me(service, bob).p.autopilot).toBe(false);
    await advance(INACTIVITY.graceMs + 1_500);
    expect(me(service, bob).p.autopilot).toBe(true);
    expect(me(service, bob).p.warning).toBeNull();

    // O bot joga pelo Bob: respeita orçamento, vagas e regras.
    for (let i = 0; i < 60; i++) {
      keepAlive(service);
      await advance(5_000);
    }
    const snap = service.getSnapshot(alice.playerId);
    const bobNow = snap?.room.participants.find((p) => p.name === 'Bob');
    expect(bobNow?.budget).toBeGreaterThanOrEqual(0);
    expect(bobNow?.roster.length).toBeLessThanOrEqual(7);
    expect(bobNow?.roster.length).toBeGreaterThan(0);
    const spent = snap?.teams.find((t) => t.participantId === bobNow?.id)?.roster.reduce((s, r) => s + r.price, 0) ?? 0;
    expect((bobNow?.budget ?? 0) + spent).toBe(86);
    service.shutdown();
  });

  it('o jogador recupera o controle ao agir (lance), ao clicar em retomar ou ao reconectar', async () => {
    const { service } = await auctionWith({ auctionIdleMs: 20_000 });
    for (let i = 0; i < 6; i++) {
      keepAlive(service);
      await advance(5_000);
    }
    expect(me(service, bob).p.autopilot).toBe(true);
    service.resumeControl(bob);
    expect(me(service, bob).p.autopilot).toBe(false);

    for (let i = 0; i < 7; i++) {
      keepAlive(service);
      await advance(5_000);
    }
    expect(me(service, bob).p.autopilot).toBe(true);
    service.setConnected(bob.playerId, false);
    service.setConnected(bob.playerId, true);
    expect(me(service, bob).p.autopilot).toBe(false);
    service.shutdown();
  });

  it('desconexão no leilão: depois de 15 s um bot assume; a volta pela mesma sessão devolve o time', async () => {
    const { service, spy } = await auctionWith();
    service.setConnected(bob.playerId, false);
    await advance(INACTIVITY.disconnectAutopilotMs - 2_000);
    keepAlive(service);
    expect(service.getSnapshot(alice.playerId)?.room.participants.find((p) => p.name === 'Bob')?.autopilot).toBe(false);
    await advance(3_500);
    expect(service.getSnapshot(alice.playerId)?.room.participants.find((p) => p.name === 'Bob')?.autopilot).toBe(true);
    expect(spy.notices.some((n) => n.notice.message.includes('desconectou'))).toBe(true);
    const before = service.getSnapshot(alice.playerId)?.room.participants.find((p) => p.name === 'Bob');
    service.setConnected(bob.playerId, true);
    const after = me(service, bob);
    expect(after.p.autopilot).toBe(false);
    expect(after.p.budget).toBe(before?.budget);
    expect(after.p.roster).toEqual(before?.roster);
    service.shutdown();
  });

  it('quem já completou as vagas não é tratado como inativo no leilão', async () => {
    const { service } = await auctionWith({ auctionIdleMs: 10_000 });
    expect(service.getSnapshot(alice.playerId)?.room.status).toBe('AUCTION');
    expect(me(service, alice).p.autopilot).toBe(false);
    service.shutdown();
  });
});

describe('escalação: confirmação e prazo', () => {
  async function toTeamBuilding(spy?: SpyBroadcaster) {
    const ctx = setup();
    void spy;
    ctx.service.createRoom(alice, { mode: 'solo', maxPlayers: 4, botSlots: 3, botLevel: 'NORMAL' });
    ctx.service.startGame(alice);
    for (let i = 0; i < 400 && ctx.service.getSnapshot(alice.playerId)?.room.status === 'AUCTION'; i++) await advance(5_000);
    return ctx;
  }

  it('bots entram confirmados; humano precisa confirmar; escalação incompleta não confirma', async () => {
    const { service } = await toTeamBuilding();
    const snap = service.getSnapshot(alice.playerId);
    expect(snap?.room.participants.filter((p) => p.isBot).every((p) => p.lineupConfirmed)).toBe(true);
    expect(me(service, alice).p.lineupConfirmed).toBe(false);
    const mine = snap?.teams.find((t) => t.participantId === snap.room.youId);
    const ids = mine?.roster.map((r) => r.characterId) ?? [];
    service.setLineup(alice, { formation: 'equilibrada', lineup: [ids[0] ?? null, null, null, null, null] });
    expect(code(() => service.confirmLineup(alice))).toBe('INVALID_LINEUP');
    service.setLineup(alice, { formation: 'equilibrada', lineup: ids.slice(0, 5) });
    service.confirmLineup(alice);
    expect(me(service, alice).p.lineupConfirmed).toBe(true);
    service.setLineup(alice, { formation: 'ofensiva', lineup: ids.slice(0, 5) }); // editar desfaz a confirmação
    expect(me(service, alice).p.lineupConfirmed).toBe(false);
  });

  it('após 30 s avisa; +10 s confirma automaticamente uma escalação VÁLIDA (completa, sem repetição)', async () => {
    const { service, spy } = await toTeamBuilding();
    const snap0 = service.getSnapshot(alice.playerId);
    const ids = snap0?.teams.find((t) => t.participantId === snap0.room.youId)?.roster.map((r) => r.characterId) ?? [];
    service.setLineup(alice, { formation: 'defensiva', lineup: [ids[0] ?? null, null, null, null, null] }); // incompleta de propósito
    service.start();
    await advance(INACTIVITY.lineupIdleMs - 2_000);
    expect(me(service, alice).p.warning).toBeNull();
    await advance(3_500);
    expect(me(service, alice).p.warning).toMatchObject({ kind: 'LINEUP' });
    await advance(INACTIVITY.graceMs + 1_500);
    const after = service.getSnapshot(alice.playerId);
    const team = after?.teams.find((t) => t.participantId === after.room.youId);
    expect(me(service, alice).p.lineupConfirmed).toBe(true);
    expect(team?.lineup.every((id) => id !== null)).toBe(true);
    expect(new Set(team?.lineup).size).toBe(5);
    expect(team?.lineup.every((id) => ids.includes(id as string))).toBe(true);
    expect(team?.profile.warnings.filter((w) => w.code === 'EMPTY_SLOT')).toHaveLength(0);
    expect(spy.notices.some((n) => n.notice.message.includes('confirmada automaticamente'))).toBe(true);
    service.startTournament(alice); // agora todos estão confirmados
    expect(service.getSnapshot(alice.playerId)?.room.status).toBe('TOURNAMENT');
    service.shutdown();
  });

  it('quem confirma dentro do prazo não é avisado nem alterado', async () => {
    const { service } = await toTeamBuilding();
    service.confirmLineup(alice);
    const before = service.getSnapshot(alice.playerId)?.teams;
    service.start();
    await advance(INACTIVITY.lineupIdleMs + INACTIVITY.graceMs + 5_000);
    expect(me(service, alice).p.warning).toBeNull();
    expect(service.getSnapshot(alice.playerId)?.teams).toEqual(before);
    service.shutdown();
  });
});
