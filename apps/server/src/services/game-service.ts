import { randomInt, randomUUID } from 'node:crypto';
import {
  ANTI_SNIPE_EXTENSION_MS,
  ANTI_SNIPE_WINDOW_MS,
  AUCTION_DURATION_MS,
  CHAT_HISTORY_SIZE,
  CHAT_RATE,
  INACTIVITY,
  moderateChat,
  CHARACTERS,
  DEFAULT_TEAM_SIZE,
  INTERMISSION_MS,
  MAX_PARTICIPANTS_V2,
  MIN_PARTICIPANTS,
  MIN_PRICE,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  TEAM_FORMATIONS,
  autoLineupFor,
  availableTeamSizes,
  computeLineupProfile,
  defaultFormationId,
  getCharacter,
  hashString,
  isTeamSize,
  listsPosition,
  migrateLegacyLineup,
  mulberry32,
  resolveFormationId,
  rosterHasGoalkeeper,
  validateLineup,
  type Character,
  type ChatMessageView,
  type PublicRoomView,
  type WarningKind,
  type LineupInput,
  type Notice,
  type RoomCreateInput,
  type RoomSettingsInput,
  type RoomStatus,
  type FormationId,
} from '@strikers/shared';
import { budgetReserve, nextEndsAt, validateBid } from '../game-engine/auction-rules';
import { computeStandings, generateRoundRobin, totalRoundsFor } from '../game-engine/fixtures';
import { simulateMatch, type TeamInput } from '../game-engine/match';
import { buildAuctionQueue } from '../game-engine/queue';
import { pickFallbackAgent } from '../game-engine/free-agents';
import { tallyTeamSizeVotes } from '../game-engine/team-size-vote';
import { decideBid } from '../bots/bot-brain';
import { BOT_NAMES } from '../bots/names';
import { DomainError } from '../errors';
import { logger } from '../logger';
import type { GameRepository } from '../repositories/types';
import type { AuctionState, BidState, ParticipantState, RoomState, TeamState } from '../types/state';
import { positionNeeds, roomProfile } from './room-rules';
import { buildAuctionView, buildRoomView, buildTeamViews, buildTournamentView } from './views';

export interface Actor {
  playerId: string;
  name: string;
}

/** Como o GameService avisa os clientes. A camada de socket implementa; os testes podem espiar. */
export interface Broadcaster {
  roomChanged(room: RoomState): void;
  auctionChanged(room: RoomState): void;
  teamsChanged(room: RoomState): void;
  tournamentChanged(room: RoomState): void;
  notice(room: RoomState, notice: Notice, onlyPlayerId?: string): void;
  chat(room: RoomState, message: ChatMessageView): void;
  /** Avisa UM jogador que ele saiu da sala (expulso ou removido por inatividade). */
  kicked(playerId: string, reason: 'KICKED' | 'INACTIVE'): void;
}

export interface GameConfig {
  auctionDurationMs: number;
  intermissionMs: number;
  firstAuctionDelayMs: number;
  antiSnipeWindowMs: number;
  antiSnipeExtensionMs: number;
  lobbyIdleMs: number;
  auctionIdleMs: number;
  lineupIdleMs: number;
  graceMs: number;
  leaderDisconnectMs: number;
  disconnectAutopilotMs: number;
  /** Intervalo da verificação de inatividade. */
  tickMs: number;
  /** Multiplica o atraso dos bots (testes usam valores pequenos). */
  botDelayScale: number;
}

export const DEFAULT_GAME_CONFIG: GameConfig = {
  auctionDurationMs: AUCTION_DURATION_MS,
  intermissionMs: INTERMISSION_MS,
  firstAuctionDelayMs: 3_000,
  antiSnipeWindowMs: ANTI_SNIPE_WINDOW_MS,
  antiSnipeExtensionMs: ANTI_SNIPE_EXTENSION_MS,
  lobbyIdleMs: INACTIVITY.lobbyIdleMs,
  auctionIdleMs: INACTIVITY.auctionIdleMs,
  lineupIdleMs: INACTIVITY.lineupIdleMs,
  graceMs: INACTIVITY.graceMs,
  leaderDisconnectMs: INACTIVITY.leaderDisconnectMs,
  disconnectAutopilotMs: INACTIVITY.disconnectAutopilotMs,
  tickMs: 1_000,
  botDelayScale: 1,
};

export interface Timers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface GameServiceDeps {
  repo: GameRepository;
  broadcaster: Broadcaster;
  config?: Partial<GameConfig>;
  now?: () => number;
  timers?: Timers;
  newSeed?: () => number;
  newId?: () => string;
}

interface RoomTimers {
  end: unknown;
  next: unknown;
  bots: Map<string, unknown>;
}

export interface RoomInfo {
  code: string;
  status: RoomStatus;
  humans: number;
  humanCapacity: number;
  maxPlayers: number;
}

export interface Snapshot {
  room: ReturnType<typeof buildRoomView>;
  auction: ReturnType<typeof buildAuctionView>;
  teams: ReturnType<typeof buildTeamViews>;
  tournament: ReturnType<typeof buildTournamentView>;
  chat: ChatMessageView[];
}

const RESTORE_WINDOW_MS = 24 * 60 * 60 * 1000;

export class GameService {
  private readonly rooms = new Map<string, RoomState>();
  private readonly playerRoom = new Map<string, string>();
  private readonly roomTimers = new Map<string, RoomTimers>();
  private readonly persistQueues = new Map<string, Promise<void>>();
  private usedCodes = new Set<string>();
  private readonly chatTimes = new Map<string, number[]>();
  private ticking = false;
  private tickHandle: unknown;

  private readonly repo: GameRepository;
  private readonly out: Broadcaster;
  private readonly config: GameConfig;
  private readonly now: () => number;
  private readonly timers: Timers;
  private readonly newSeed: () => number;
  private readonly newId: () => string;

  constructor(deps: GameServiceDeps) {
    this.repo = deps.repo;
    this.out = deps.broadcaster;
    this.config = { ...DEFAULT_GAME_CONFIG, ...deps.config };
    this.now = deps.now ?? Date.now;
    this.timers = deps.timers ?? {
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (h) => clearTimeout(h as NodeJS.Timeout),
    };
    this.newSeed = deps.newSeed ?? (() => randomInt(1, 2 ** 31 - 1));
    this.newId = deps.newId ?? randomUUID;
  }

  // ───────────────────────── infraestrutura ─────────────────────────

  /** Grava em ordem por sala. Erros são registrados (nunca engolidos) e não derrubam o jogo. */
  private persist(room: RoomState, task: (snapshot: RoomState) => Promise<void>): void {
    const snapshot = structuredClone(room);
    const previous = this.persistQueues.get(room.id) ?? Promise.resolve();
    const next = previous.then(() => task(snapshot)).catch((error: unknown) => {
      logger.error(`Falha ao persistir sala ${room.code}:`, error);
    });
    this.persistQueues.set(room.id, next);
  }

  /** Aguarda todas as gravações pendentes (testes e desligamento). */
  async flush(): Promise<void> {
    await Promise.all([...this.persistQueues.values()]);
  }

  shutdown(): void {
    this.ticking = false;
    this.timers.clearTimeout(this.tickHandle);
    for (const t of this.roomTimers.values()) {
      this.timers.clearTimeout(t.end);
      this.timers.clearTimeout(t.next);
      for (const h of t.bots.values()) this.timers.clearTimeout(h);
    }
    this.roomTimers.clear();
  }

  private timersOf(room: RoomState): RoomTimers {
    let t = this.roomTimers.get(room.id);
    if (!t) {
      t = { end: undefined, next: undefined, bots: new Map() };
      this.roomTimers.set(room.id, t);
    }
    return t;
  }

  private clearBotTimers(room: RoomState): void {
    const t = this.timersOf(room);
    for (const h of t.bots.values()) this.timers.clearTimeout(h);
    t.bots.clear();
  }

  private requireRoom(actor: Actor): RoomState {
    const code = this.playerRoom.get(actor.playerId);
    const room = code ? this.rooms.get(code) : undefined;
    if (!room) throw new DomainError('ROOM_NOT_FOUND', 'Você não está em nenhuma sala.');
    return room;
  }

  private requireParticipant(room: RoomState, actor: Actor): ParticipantState {
    const p = room.participants.find((x) => x.playerId === actor.playerId);
    if (!p) throw new DomainError('NOT_PARTICIPANT', 'Você não participa desta sala.');
    return p;
  }

  private requireHost(room: RoomState, actor: Actor): ParticipantState {
    const p = this.requireParticipant(room, actor);
    if (room.hostId !== p.id) throw new DomainError('NOT_HOST', 'Apenas o anfitrião pode fazer isso.');
    return p;
  }

  private humans(room: RoomState): ParticipantState[] {
    return room.participants.filter((p) => !p.isBot);
  }

  private broadcastAll(room: RoomState): void {
    this.out.roomChanged(room);
    this.out.auctionChanged(room);
    this.out.teamsChanged(room);
    this.out.tournamentChanged(room);
  }

  // ───────────────────────── recuperação ─────────────────────────

  /** Carrega salas recentes do banco e retoma timers (leilão em andamento, próximo leilão, bots). */
  async restore(): Promise<number> {
    this.usedCodes = new Set(await this.repo.listRoomCodes());
    const stored = await this.repo.loadRecentRooms(this.now() - RESTORE_WINDOW_MS);
    for (const room of stored.sort((a, b) => a.createdAt - b.createdAt)) {
      for (const p of room.participants) {
        if (p.isBot) continue;
        p.connected = false;
        p.disconnectedAt = this.now();
      }
      this.normalizeRestored(room);
      this.rooms.set(room.code, room);
      this.usedCodes.add(room.code);
      if (room.status !== 'FINISHED') {
        for (const p of room.participants) if (p.playerId) this.playerRoom.set(p.playerId, room.code);
      }
      this.resumeTimers(room);
    }
    return stored.length;
  }

  /**
   * Compatibilidade com salas gravadas antes do Marco 2A: formação antiga (equilibrada/defensiva/ofensiva) e layout com LIVRE
   * viram o layout atual de 5 jogadores. Considera o elenco completo (reservas incluídas), então um goleiro no banco entra no
   * lugar de uma improvisação. Salas `LEGACY` seguem com 5 titulares, 2 reservas e o orçamento salvo.
   */
  private normalizeRestored(room: RoomState): void {
    if (room.rules === 'LEGACY') room.teamSize = DEFAULT_TEAM_SIZE;
    for (const p of room.participants) p.teamSizeVote ??= null;
    room.teamSizeChoice ??= null;
    for (const team of Object.values(room.teams)) {
      const rosterChars = team.roster.map((r) => getCharacter(r.characterId));
      const raw = team.formation as string;
      if (raw === 'equilibrada' || raw === 'defensiva' || raw === 'ofensiva') {
        const migrated = migrateLegacyLineup(team.lineup.length === 5 ? team.lineup : Array<string | null>(5).fill(null), raw, rosterChars);
        team.formation = migrated.formation;
        team.lineup = migrated.lineup;
      }
      const slots = TEAM_FORMATIONS[team.formation]?.slots;
      if (!slots) {
        team.formation = defaultFormationId(room.teamSize);
        team.lineup = autoLineupFor(rosterChars, team.formation);
      } else if (team.lineup.length !== slots.length) {
        team.lineup = autoLineupFor(rosterChars, team.formation);
      }
    }
  }

  private resumeTimers(room: RoomState): void {
    if (room.status !== 'AUCTION') return;
    const a = room.auction;
    if (a && a.status === 'ACTIVE') {
      this.scheduleEnd(room, a);
      this.scheduleBots(room);
    } else if (a && a.status === 'CLOSED') {
      this.scheduleNext(room, Math.max(0, (a.nextStartsAt ?? this.now()) - this.now()));
    } else {
      this.scheduleNext(room, this.config.firstAuctionDelayMs);
    }
  }

  // ───────────────────────── salas ─────────────────────────

  private generateCode(): string {
    for (let attempt = 0; attempt < 50; attempt++) {
      let code = '';
      for (let i = 0; i < ROOM_CODE_LENGTH; i++) code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
      if (!this.usedCodes.has(code) && !this.rooms.has(code)) return code;
    }
    throw new DomainError('INTERNAL', 'Não foi possível gerar um código de sala.');
  }

  private newParticipant(room: RoomState, init: Pick<ParticipantState, 'playerId' | 'name' | 'isBot' | 'botLevel'>): ParticipantState {
    const joinOrder = room.participants.reduce((max, p) => Math.max(max, p.joinOrder), -1) + 1;
    const p: ParticipantState = {
      id: this.newId(),
      budget: roomProfile(room).initialBudget,
      connected: !init.isBot,
      joinOrder,
      ready: init.isBot,
      muted: false,
      autopilot: false,
      lineupConfirmed: false,
      teamSizeVote: null,
      lastActivityAt: this.now(),
      warning: null,
      disconnectedAt: null,
      ...init,
    };
    room.participants.push(p);
    room.teams[p.id] = { participantId: p.id, formation: defaultFormationId(room.teamSize), lineup: Array<string | null>(roomProfile(room).starters).fill(null), roster: [] };
    return p;
  }

  private syncBots(room: RoomState): void {
    const bots = room.participants.filter((p) => p.isBot);
    for (const bot of bots) bot.botLevel = room.botLevel;
    while (bots.length > room.botSlots) {
      const removed = bots.pop();
      if (!removed) break;
      room.participants = room.participants.filter((p) => p.id !== removed.id);
      delete room.teams[removed.id];
    }
    while (bots.length < room.botSlots) {
      const used = new Set(room.participants.map((p) => p.name));
      const name = BOT_NAMES.find((n) => !used.has(n)) ?? `Bot ${bots.length + 1}`;
      bots.push(this.newParticipant(room, { playerId: null, name, isBot: true, botLevel: room.botLevel }));
    }
  }

  private detachFromCurrentRoom(actor: Actor): void {
    const code = this.playerRoom.get(actor.playerId);
    const current = code ? this.rooms.get(code) : undefined;
    if (!current) {
      this.playerRoom.delete(actor.playerId);
      return;
    }
    if (current.status === 'LOBBY') {
      this.leaveRoom(actor);
    } else if (current.status === 'FINISHED') {
      this.playerRoom.delete(actor.playerId);
    } else {
      throw new DomainError('WRONG_PHASE', `Você já está em uma partida em andamento (sala ${current.code}). Saia dela antes de criar outra.`);
    }
  }

  createRoom(actor: Actor, input: RoomCreateInput): string {
    if ((input.gameMode ?? 'FUTEBOL') === 'COMBATE') {
      throw new DomainError('MODE_UNAVAILABLE', 'O modo Combate ainda está em desenvolvimento. Use o modo Futebol por enquanto.');
    }
    if (input.maxPlayers > MAX_PARTICIPANTS_V2) {
      throw new DomainError('VALIDATION', `O máximo é ${MAX_PARTICIPANTS_V2} participantes por sala.`);
    }
    this.detachFromCurrentRoom(actor);
    const room: RoomState = {
      id: this.newId(),
      code: this.generateCode(),
      name: input.name ?? `Sala de ${actor.name}`,
      visibility: input.visibility ?? 'PRIVATE',
      gameMode: input.gameMode ?? 'FUTEBOL',
      locked: false,
      banned: [],
      chat: [],
      hostId: '',
      status: 'LOBBY',
      rules: 'V2',
      teamSize: DEFAULT_TEAM_SIZE,
      teamSizeChoice: null,
      maxPlayers: input.maxPlayers,
      botSlots: input.mode === 'solo' ? input.maxPlayers - 1 : input.botSlots,
      botLevel: input.botLevel,
      seed: this.newSeed(),
      createdAt: this.now(),
      participants: [],
      teams: {},
      queue: [],
      queueIndex: 0,
      auction: null,
      tournament: null,
    };
    const host = this.newParticipant(room, { playerId: actor.playerId, name: actor.name, isBot: false, botLevel: null });
    room.hostId = host.id;
    host.ready = true;
    this.syncBots(room);
    this.rooms.set(room.code, room);
    this.usedCodes.add(room.code);
    this.playerRoom.set(actor.playerId, room.code);
    this.persist(room, (s) => this.repo.saveRoom(s));
    this.out.roomChanged(room);
    return room.code;
  }

  joinRoom(actor: Actor, code: string): string {
    const room = this.rooms.get(code);
    if (!room) throw new DomainError('ROOM_NOT_FOUND', 'Sala não encontrada. Confira o código.');

    if (room.banned.includes(actor.playerId)) throw new DomainError('BANNED', 'Você foi removido desta sala pelo líder.');
    const existing = room.participants.find((p) => p.playerId === actor.playerId);
    if (existing) {
      // Reentrada/reconexão: devolve o jogador à sala sem mudar nada no jogo.
      const previous = this.playerRoom.get(actor.playerId);
      if (previous && previous !== code) this.detachFromCurrentRoom(actor);
      this.playerRoom.set(actor.playerId, code);
      existing.connected = true;
      existing.disconnectedAt = null;
      this.touch(room, existing);
      this.out.roomChanged(room);
      return code;
    }
    if (room.status !== 'LOBBY') throw new DomainError('ROOM_STARTED', 'Esta partida já começou.');
    if (room.locked) throw new DomainError('ROOM_LOCKED', 'A sala está trancada pelo líder.');
    if (this.humans(room).length >= room.maxPlayers - room.botSlots) throw new DomainError('ROOM_FULL', 'A sala está cheia.');
    this.detachFromCurrentRoom(actor);
    this.newParticipant(room, { playerId: actor.playerId, name: actor.name, isBot: false, botLevel: null });
    this.resetTeamSizeVotes(room);
    this.playerRoom.set(actor.playerId, code);
    this.persist(room, (s) => this.repo.saveRoom(s));
    this.out.roomChanged(room);
    this.out.teamsChanged(room);
    this.out.notice(room, { kind: 'info', message: `${actor.name} entrou na sala.` });
    return code;
  }

  leaveRoom(actor: Actor): void {
    const room = this.requireRoom(actor);
    const me = this.requireParticipant(room, actor);
    this.playerRoom.delete(actor.playerId);

    if (room.status !== 'LOBBY') {
      me.connected = false;
      me.disconnectedAt = this.now();
      if (room.hostId === me.id) this.reassignLeader(room, me.id);
      this.out.roomChanged(room);
      return;
    }
    room.participants = room.participants.filter((p) => p.id !== me.id);
    delete room.teams[me.id];
    const remainingHumans = this.humans(room);
    if (remainingHumans.length === 0) {
      this.rooms.delete(room.code);
      this.persist(room, (s) => this.repo.deleteRoom(s.id));
      return;
    }
    if (room.hostId === me.id) {
      const nextHost = [...remainingHumans].sort((a, b) => a.joinOrder - b.joinOrder)[0];
      if (nextHost) room.hostId = nextHost.id;
    }
    this.resetTeamSizeVotes(room);
    this.persist(room, (s) => this.repo.saveRoom(s));
    this.out.roomChanged(room);
    this.out.teamsChanged(room);
    this.out.notice(room, { kind: 'info', message: `${actor.name} saiu da sala.` });
  }

  updateSettings(actor: Actor, input: RoomSettingsInput): void {
    const room = this.requireRoom(actor);
    this.requireHost(room, actor);
    if (room.status !== 'LOBBY') throw new DomainError('WRONG_PHASE', 'As configurações só podem mudar no lobby.');
    if (this.humans(room).length > input.maxPlayers - input.botSlots) {
      throw new DomainError('ROOM_FULL', 'Há mais jogadores na sala do que vagas com essa configuração.');
    }
    if (room.rules === 'V2' && input.maxPlayers > MAX_PARTICIPANTS_V2) {
      throw new DomainError('VALIDATION', `O máximo é ${MAX_PARTICIPANTS_V2} participantes por sala.`);
    }
    const before = room.participants.length;
    room.maxPlayers = input.maxPlayers;
    room.botSlots = input.botSlots;
    room.botLevel = input.botLevel;
    this.syncBots(room);
    if (room.participants.length !== before) this.resetTeamSizeVotes(room);
    this.persist(room, (s) => this.repo.saveRoom(s));
    this.out.roomChanged(room);
    this.out.teamsChanged(room);
  }

  // ───────────────────────── tamanho da equipe ─────────────────────────

  private tallyOf(room: RoomState) {
    const available = room.rules === 'LEGACY' ? [room.teamSize] : availableTeamSizes(room.participants.length);
    return tallyTeamSizeVotes(
      room.participants.filter((p) => !p.isBot).map((p) => p.teamSizeVote),
      available,
      room.teamSizeChoice,
    );
  }

  /** Aplica o tamanho que a votação indica (padrão 5 enquanto há empate): orçamento, formação e escalação vazia. Só no lobby. */
  private applyTeamSize(room: RoomState): void {
    if (room.rules === 'LEGACY' || room.status !== 'LOBBY') return;
    room.teamSize = this.tallyOf(room).size ?? DEFAULT_TEAM_SIZE;
    const profile = roomProfile(room);
    for (const p of room.participants) {
      p.budget = profile.initialBudget;
      const team = room.teams[p.id];
      if (team) {
        team.formation = defaultFormationId(room.teamSize);
        team.lineup = Array<string | null>(profile.starters).fill(null);
      }
    }
  }

  /** Entrada ou saída de participantes reinicia a votação. */
  private resetTeamSizeVotes(room: RoomState): void {
    if (room.rules === 'LEGACY') return;
    for (const p of room.participants) p.teamSizeVote = null;
    room.teamSizeChoice = null;
    this.applyTeamSize(room);
  }

  private requireVoting(room: RoomState): void {
    if (room.status !== 'LOBBY') throw new DomainError('WRONG_PHASE', 'O tamanho da equipe só muda no lobby.');
    if (room.rules === 'LEGACY') throw new DomainError('TEAM_SIZE_UNAVAILABLE', 'Esta sala usa o formato antigo (5 titulares + 2 reservas) e não tem votação.');
  }

  voteTeamSize(actor: Actor, size: number): void {
    const room = this.requireRoom(actor);
    const me = this.requireParticipant(room, actor);
    this.requireVoting(room);
    if (!isTeamSize(size) || !availableTeamSizes(room.participants.length).includes(size)) {
      throw new DomainError('TEAM_SIZE_UNAVAILABLE', 'Esse tamanho de equipe não comporta o número de participantes da sala.');
    }
    me.teamSizeVote = size;
    room.teamSizeChoice = null;
    this.touch(room, me);
    this.applyTeamSize(room);
    this.persist(room, (s) => this.repo.saveRoom(s));
    this.out.roomChanged(room);
    this.out.teamsChanged(room);
  }

  /** O líder decide um empate na votação. */
  chooseTeamSize(actor: Actor, size: number): void {
    const room = this.requireRoom(actor);
    this.requireHost(room, actor);
    this.requireVoting(room);
    const tally = this.tallyOf(room);
    if (!tally.tie || !isTeamSize(size) || !tally.leaders.includes(size)) {
      throw new DomainError('TEAM_SIZE_UNAVAILABLE', 'Só é possível escolher entre os tamanhos empatados na votação.');
    }
    room.teamSizeChoice = size;
    this.applyTeamSize(room);
    this.persist(room, (s) => this.repo.saveRoom(s));
    this.out.roomChanged(room);
    this.out.teamsChanged(room);
  }

  setConnected(playerId: string, connected: boolean): void {
    const code = this.playerRoom.get(playerId);
    const room = code ? this.rooms.get(code) : undefined;
    const p = room?.participants.find((x) => x.playerId === playerId);
    if (!room || !p || p.connected === connected) return;
    p.connected = connected;
    if (connected) {
      // Voltou pela mesma sessão autenticada: recupera o controle do time.
      p.disconnectedAt = null;
      this.touch(room, p);
    } else {
      p.disconnectedAt = this.now();
    }
    this.out.roomChanged(room);
  }

  getSnapshot(playerId: string): Snapshot | null {
    const code = this.playerRoom.get(playerId);
    const room = code ? this.rooms.get(code) : undefined;
    const me = room?.participants.find((p) => p.playerId === playerId);
    if (!room || !me) return null;
    return {
      room: buildRoomView(room, me.id),
      auction: buildAuctionView(room, this.now()),
      teams: buildTeamViews(room),
      tournament: buildTournamentView(room),
      chat: [...room.chat],
    };
  }

  isInRoom(playerId: string, code: string): boolean {
    return this.playerRoom.get(playerId) === code;
  }

  getRoomInfo(code: string): RoomInfo | null {
    const room = this.rooms.get(code);
    if (!room) return null;
    return {
      code: room.code,
      status: room.status,
      humans: this.humans(room).length,
      humanCapacity: room.maxPlayers - room.botSlots,
      maxPlayers: room.maxPlayers,
    };
  }

  /** Remove salas finalizadas/abandonadas da memória (o banco continua com o histórico). */
  sweepIdleRooms(ttlMs: number): number {
    let removed = 0;
    for (const room of [...this.rooms.values()]) {
      const anyConnected = this.humans(room).some((p) => p.connected);
      if (anyConnected || this.now() - room.createdAt < ttlMs) continue;
      const t = this.roomTimers.get(room.id);
      if (t) {
        this.timers.clearTimeout(t.end);
        this.timers.clearTimeout(t.next);
        for (const h of t.bots.values()) this.timers.clearTimeout(h);
        this.roomTimers.delete(room.id);
      }
      this.rooms.delete(room.code);
      this.persistQueues.delete(room.id);
      for (const p of room.participants) if (p.playerId && this.playerRoom.get(p.playerId) === room.code) this.playerRoom.delete(p.playerId);
      removed++;
    }
    return removed;
  }

  // ───────────────────────── início e leilão ─────────────────────────

  startGame(actor: Actor): void {
    const room = this.requireRoom(actor);
    this.requireHost(room, actor);
    if (room.status !== 'LOBBY') throw new DomainError('WRONG_PHASE', 'A partida já começou.');
    if (room.participants.length < MIN_PARTICIPANTS) {
      throw new DomainError('NOT_ENOUGH_PLAYERS', `São necessários pelo menos ${MIN_PARTICIPANTS} participantes (use bots para completar).`);
    }
    if (room.rules === 'V2') {
      const tally = this.tallyOf(room);
      if (tally.tie && tally.size === null) {
        throw new DomainError('TIE_PENDING', `Empate na votação do tamanho da equipe (${tally.leaders.join(' ou ')}): o líder precisa escolher.`);
      }
      if (!availableTeamSizes(room.participants.length).includes(tally.size ?? DEFAULT_TEAM_SIZE)) {
        throw new DomainError('TEAM_SIZE_UNAVAILABLE', 'O tamanho de equipe escolhido não comporta o número de participantes.');
      }
      this.applyTeamSize(room); // fixa o resultado: orçamento, formação e escalação do tamanho vencedor
    }
    room.status = 'AUCTION';
    for (const p of this.humans(room)) {
      p.lastActivityAt = this.now();
      p.warning = null;
    }
    room.queue = buildAuctionQueue(room.seed, room.participants.length, roomProfile(room).roster);
    room.queueIndex = 0;
    room.auction = null;
    this.persist(room, (s) => this.repo.saveRoom(s));
    this.broadcastAll(room);
    this.out.notice(room, { kind: 'success', message: 'O leilão vai começar!' });
    this.scheduleNext(room, this.config.firstAuctionDelayMs);
  }

  private scheduleNext(room: RoomState, delayMs: number): void {
    const t = this.timersOf(room);
    this.timers.clearTimeout(t.next);
    t.next = this.timers.setTimeout(() => this.startNextAuction(room), delayMs);
  }

  private scheduleEnd(room: RoomState, auction: AuctionState): void {
    const t = this.timersOf(room);
    this.timers.clearTimeout(t.end);
    t.end = this.timers.setTimeout(() => this.closeAuction(room, auction.id), Math.max(0, auction.endsAt - this.now()));
  }

  private startNextAuction(room: RoomState): void {
    if (room.status !== 'AUCTION') return;
    const characterId = room.queue[room.queueIndex];
    if (characterId === undefined) {
      this.finishAuctionPhase(room);
      return;
    }
    const character = getCharacter(characterId);
    const now = this.now();
    const auction: AuctionState = {
      id: this.newId(),
      index: room.queueIndex,
      characterId,
      startingBid: character.basePrice,
      currentBid: null,
      leaderId: null,
      bids: [],
      status: 'ACTIVE',
      startedAt: now,
      endsAt: now + this.config.auctionDurationMs,
      winnerId: null,
      finalPrice: null,
      nextStartsAt: null,
    };
    room.queueIndex++;
    room.auction = auction;
    this.persist(room, (s) => this.repo.saveRoom(s).then(() => this.repo.saveAuction(s, auction)));
    this.out.roomChanged(room);
    this.out.auctionChanged(room);

    if (!this.anyoneCanBid(room, auction)) {
      // Ninguém pode cobrir nem o valor inicial: encerra sem vencedor em vez de esperar o relógio.
      this.closeAuction(room, auction.id, true);
      return;
    }
    this.scheduleEnd(room, auction);
    this.scheduleBots(room);
  }

  private anyoneCanBid(room: RoomState, auction: AuctionState): boolean {
    return room.participants.some((p) => this.checkBid(room, auction, p, auction.startingBid).ok);
  }

  private checkBid(room: RoomState, auction: AuctionState, bidder: ParticipantState, amount: number) {
    const owned = room.participants.some((p) => room.teams[p.id]?.roster.some((r) => r.characterId === auction.characterId));
    return validateBid({
      auctionStatus: auction.status,
      now: this.now(),
      endsAt: auction.endsAt,
      startingBid: auction.startingBid,
      currentBid: auction.currentBid,
      leaderId: auction.leaderId,
      bidderId: bidder.id,
      bidderBudget: bidder.budget,
      bidderRosterSize: room.teams[bidder.id]?.roster.length ?? 0,
      characterAlreadyOwned: owned,
      amount,
      starters: roomProfile(room).starters,
      rosterMax: roomProfile(room).roster,
    });
  }

  placeBid(actor: Actor, input: { auctionId: string; amount: number }): number {
    const room = this.requireRoom(actor);
    const me = this.requireParticipant(room, actor);
    this.touch(room, me);
    if (room.status !== 'AUCTION') throw new DomainError('WRONG_PHASE', 'Não há leilão em andamento.');
    const auction = room.auction;
    if (!auction || auction.id !== input.auctionId) {
      throw new DomainError('AUCTION_MISMATCH', 'Este leilão já mudou. Acompanhe o personagem atual.');
    }
    this.submitBid(room, auction, me, input.amount);
    return input.amount;
  }

  /**
   * Único ponto que altera um leilão ativo. É síncrono: o loop de eventos do Node processa um lance
   * por vez, então lances simultâneos são ordenados pela chegada ao servidor (primeiro válido vence;
   * o seguinte com o mesmo valor é rejeitado como BID_TOO_LOW).
   */
  private submitBid(room: RoomState, auction: AuctionState, bidder: ParticipantState, amount: number): void {
    const check = this.checkBid(room, auction, bidder, amount);
    if (!check.ok) throw new DomainError(check.code, check.message);

    const now = this.now();
    const bid: BidState = { id: this.newId(), participantId: bidder.id, amount, at: now };
    auction.bids.push(bid);
    auction.currentBid = amount;
    auction.leaderId = bidder.id;
    const newEnd = nextEndsAt(now, auction.endsAt, this.config.antiSnipeWindowMs, this.config.antiSnipeExtensionMs);
    const extended = newEnd !== auction.endsAt;
    auction.endsAt = newEnd;
    if (extended) this.scheduleEnd(room, auction);

    this.persist(room, (s) => this.repo.saveBid(s, auction, bid));
    this.out.auctionChanged(room);
    this.scheduleBots(room);
  }

  private scheduleBots(room: RoomState): void {
    const auction = room.auction;
    if (!auction || auction.status !== 'ACTIVE') return;
    const t = this.timersOf(room);
    for (const bot of room.participants.filter((p) => (p.isBot && p.botLevel) || p.autopilot)) {
      if (auction.leaderId === bot.id || t.bots.has(bot.id)) continue;
      const decision = this.botDecision(room, auction, bot);
      if (!decision) continue;
      const handle = this.timers.setTimeout(() => {
        t.bots.delete(bot.id);
        const current = room.auction;
        if (!current || current.id !== auction.id || current.status !== 'ACTIVE' || current.leaderId === bot.id) return;
        const again = this.botDecision(room, current, bot);
        if (!again) return;
        try {
          this.submitBid(room, current, bot, again.amount);
        } catch (error) {
          if (!(error instanceof DomainError)) throw error;
          logger.info(`Bot ${bot.name} teve lance recusado: ${error.code}`);
        }
      }, Math.max(1, Math.round(decision.delayMs * this.config.botDelayScale)));
      t.bots.set(bot.id, handle);
    }
  }

  private botDecision(room: RoomState, auction: AuctionState, bot: ParticipantState) {
    const level = bot.botLevel ?? 'NORMAL';
    const min = auction.currentBid === null ? auction.startingBid : auction.currentBid + 1;
    const rng = mulberry32(hashString(`${room.seed}:${auction.index}:${bot.id}:${auction.bids.length}`));
    return decideBid(
      {
        level,
        character: getCharacter(auction.characterId),
        minNextBid: min,
        budget: bot.budget,
        roster: (room.teams[bot.id]?.roster ?? []).map((r) => getCharacter(r.characterId)),
        starters: roomProfile(room).starters,
        rosterMax: roomProfile(room).roster,
        needs: room.rules === 'V2' ? positionNeeds(room) : undefined,
      },
      rng,
    );
  }

  private closeAuction(room: RoomState, auctionId: string, immediate = false): void {
    const auction = room.auction;
    if (!auction || auction.id !== auctionId || auction.status !== 'ACTIVE') return;
    if (!immediate && this.now() < auction.endsAt) {
      this.scheduleEnd(room, auction);
      return;
    }
    const t = this.timersOf(room);
    this.timers.clearTimeout(t.end);
    this.clearBotTimers(room);

    const character = getCharacter(auction.characterId);
    const winner = auction.leaderId ? room.participants.find((p) => p.id === auction.leaderId) : undefined;
    const price = auction.currentBid;
    const team = winner ? room.teams[winner.id] : undefined;
    const owned = room.participants.some((p) => room.teams[p.id]?.roster.some((r) => r.characterId === character.id));
    auction.status = 'CLOSED';

    if (winner && team && price !== null) {
      if (winner.budget >= price && team.roster.length < roomProfile(room).roster && !owned) {
        winner.budget -= price;
        team.roster.push({ characterId: character.id, price });
        team.lineup = autoLineupFor(team.roster.map((r) => getCharacter(r.characterId)), team.formation);
        auction.winnerId = winner.id;
        auction.finalPrice = price;
      } else {
        logger.error(`Contratação recusada no fechamento (sala ${room.code}, ${winner.name}, ${character.name}).`);
      }
    }
    const delay = auction.winnerId ? this.config.intermissionMs : Math.min(this.config.intermissionMs, 1_000);
    auction.nextStartsAt = this.now() + delay;

    this.persist(room, (s) => this.repo.saveRoom(s).then(() => this.repo.saveAuction(s, auction)));
    this.broadcastAll(room);
    this.out.notice(
      room,
      auction.winnerId && winner
        ? { kind: 'success', message: `${winner.name} contratou ${character.name} por ${auction.finalPrice} M!` }
        : { kind: 'info', message: `${character.name} ficou sem lances.` },
    );
    this.scheduleNext(room, delay);
  }

  private finishAuctionPhase(room: RoomState): void {
    this.clearBotTimers(room);
    this.completeRosters(room);
    room.status = 'TEAM_BUILDING';
    for (const p of room.participants) {
      p.lineupConfirmed = p.isBot;
      p.lastActivityAt = this.now();
      p.warning = null;
    }
    this.persist(room, (s) => this.repo.saveRoom(s));
    this.broadcastAll(room);
    this.out.notice(room, { kind: 'success', message: 'Leilão encerrado! Monte sua escalação.' });
  }

  /**
   * Quem terminou com menos titulares que o tamanho da equipe recebe agentes livres. Completam só vagas de titulares.
   * 1ª passada: agentes baratos (até 3 M, pelo preço base, se houver orçamento), com goleiro primeiro para quem não tem.
   * 2ª passada (fallback, só se alguém continuar incompleto): qualquer personagem sem dono que o orçamento pague, começando
   * pelos times com mais vagas faltando, sempre dentro do orçamento e sem tocar em quem já foi contratado. É registrada em log
   * e avisada ao jogador.
   */
  private completeRosters(room: RoomState): void {
    const starters = roomProfile(room).starters;
    const owned = new Set(room.participants.flatMap((p) => (room.teams[p.id]?.roster ?? []).map((r) => r.characterId)));
    for (const p of room.participants) {
      const team = room.teams[p.id];
      if (!team) continue;
      const signed: Character[] = [];
      while (team.roster.length < starters) {
        const missing = starters - team.roster.length;
        const maxPrice = Math.min(3, p.budget - (missing - 1) * MIN_PRICE);
        const pool = CHARACTERS.filter((c) => !owned.has(c.id) && c.basePrice <= maxPrice && p.budget - c.basePrice >= budgetReserve(team.roster.length, starters));
        const current = team.roster.map((r) => getCharacter(r.characterId));
        const keepers = rosterHasGoalkeeper(current) ? [] : pool.filter((c) => listsPosition(c, 'GOL'));
        const candidates = keepers.length > 0 ? keepers : pool;
        const needed = this.neededSlotCharacter(current, team.formation);
        const pick = [...candidates].sort((a, b) => needed(b) - needed(a) || b.ovr - a.ovr || a.id.localeCompare(b.id))[0];
        if (!pick) break;
        owned.add(pick.id);
        p.budget -= pick.basePrice;
        team.roster.push({ characterId: pick.id, price: pick.basePrice });
        signed.push(pick);
      }
      if (p.playerId && signed.length > 0) {
        const list = signed.map((c) => `${c.name} (${c.basePrice} M)`).join(', ');
        this.out.notice(room, { kind: 'info', message: `Agentes livres contratados para completar seu time: ${list}.` }, p.playerId);
      }
    }
    this.fallbackFreeAgents(room, starters, owned);
    for (const p of room.participants) {
      const team = room.teams[p.id];
      if (team) team.lineup = autoLineupFor(team.roster.map((r) => getCharacter(r.characterId)), team.formation);
    }
  }

  /** Fallback que garante a vaga de titular (ver `completeRosters`). Um personagem por time por rodada, do time mais incompleto ao menos. */
  private fallbackFreeAgents(room: RoomState, starters: number, owned: Set<string>): void {
    const signedBy = new Map<string, Character[]>();
    const short = () =>
      room.participants
        .filter((p) => (room.teams[p.id]?.roster.length ?? starters) < starters)
        .sort((a, b) => (room.teams[a.id]?.roster.length ?? 0) - (room.teams[b.id]?.roster.length ?? 0) || a.joinOrder - b.joinOrder);
    for (let progressed = true; progressed && short().length > 0; ) {
      progressed = false;
      for (const p of short()) {
        const team = room.teams[p.id];
        if (!team) continue;
        const current = team.roster.map((r) => getCharacter(r.characterId));
        const pick = pickFallbackAgent({
          budget: p.budget,
          missing: starters - team.roster.length,
          needsKeeper: !rosterHasGoalkeeper(current),
          unowned: CHARACTERS.filter((c) => !owned.has(c.id)),
          gain: this.neededSlotCharacter(current, team.formation),
        });
        if (!pick || pick.basePrice > p.budget) continue;
        owned.add(pick.id);
        p.budget -= pick.basePrice;
        team.roster.push({ characterId: pick.id, price: pick.basePrice });
        signedBy.set(p.id, [...(signedBy.get(p.id) ?? []), pick]);
        progressed = true;
      }
    }
    for (const [participantId, chars] of signedBy) {
      const p = room.participants.find((x) => x.id === participantId);
      if (!p) continue;
      const list = chars.map((c) => `${c.name} (${c.basePrice} M)`).join(', ');
      logger.warn(`Fallback de agentes livres acionado (sala ${room.code}, ${p.name}): ${list}; orçamento restante ${p.budget} M.`);
      if (p.playerId) {
        this.out.notice(room, { kind: 'warning', message: `Vaga garantida: sem agentes baratos disponíveis, contratamos para o seu time ${list}.` }, p.playerId);
      }
    }
    for (const p of short()) {
      const have = room.teams[p.id]?.roster.length ?? 0;
      logger.error(`Time incompleto após o fallback de agentes livres (sala ${room.code}, ${p.name}): ${have}/${starters} titulares; orçamento ${p.budget} M sem personagem livre que caiba.`);
    }
  }

  /** Pontua candidatos pelo ganho na escalação atual (quanto mais o time melhora, maior). */
  private neededSlotCharacter(current: Character[], formation: FormationId): (candidate: Character) => number {
    const strength = (chars: Character[]) => computeLineupProfile(autoLineupFor(chars, formation).map((id) => (id ? getCharacter(id) : null)), formation).strength;
    const base = strength(current);
    return (candidate) => strength([...current, candidate]) - base;
  }

  // ───────────────────────── elenco e campeonato ─────────────────────────

  setLineup(actor: Actor, input: LineupInput): void {
    const room = this.requireRoom(actor);
    const me = this.requireParticipant(room, actor);
    if (room.status !== 'TEAM_BUILDING') throw new DomainError('WRONG_PHASE', 'A escalação só pode ser alterada depois do leilão e antes do campeonato.');
    const team = room.teams[me.id] as TeamState;
    const formation = resolveFormationId(input.formation, room.teamSize);
    if (!formation) throw new DomainError('INVALID_LINEUP', `Formação inválida para equipes de ${room.teamSize} jogadores.`);
    const error = validateLineup(input.lineup, team.roster.map((r) => r.characterId), formation);
    if (error) throw new DomainError('INVALID_LINEUP', error);
    team.formation = formation;
    team.lineup = [...input.lineup];
    me.lineupConfirmed = false;
    this.touch(room, me);
    this.persist(room, (s) => this.repo.saveRoom(s));
    this.out.teamsChanged(room);
  }

  startTournament(actor: Actor): void {
    const room = this.requireRoom(actor);
    this.requireHost(room, actor);
    if (room.status !== 'TEAM_BUILDING') throw new DomainError('WRONG_PHASE', 'O campeonato só começa depois do leilão.');
    const pending = room.participants.filter((p) => !p.lineupConfirmed);
    if (pending.length > 0) {
      throw new DomainError('LINEUP_PENDING', `Aguardando ${pending.length} treinador(es) confirmarem a escalação: ${pending.map((p) => p.name).join(', ')}.`);
    }
    const ids = [...room.participants].sort((a, b) => a.joinOrder - b.joinOrder).map((p) => p.id);
    room.tournament = {
      id: this.newId(),
      status: 'IN_PROGRESS',
      roundsPlayed: 0,
      totalRounds: totalRoundsFor(ids.length),
      fixtures: generateRoundRobin(ids).map((f) => ({ ...f, matchId: null })),
      matches: [],
    };
    room.status = 'TOURNAMENT';
    this.persist(room, (s) => this.repo.saveRoom(s).then(() => this.repo.saveTournament(s)));
    this.out.roomChanged(room);
    this.out.tournamentChanged(room);
    this.out.notice(room, { kind: 'success', message: 'O campeonato começou!' });
  }

  playRound(actor: Actor, all = false): void {
    const room = this.requireRoom(actor);
    this.requireHost(room, actor);
    const t = room.tournament;
    if (room.status !== 'TOURNAMENT' || !t) throw new DomainError('WRONG_PHASE', 'O campeonato não está em andamento.');
    do {
      this.simulateNextRound(room);
    } while (all && t.status === 'IN_PROGRESS');

    this.persist(room, (s) => this.repo.saveRoom(s).then(() => this.repo.saveTournament(s)));
    if (t.status === 'FINISHED') {
      this.persist(room, (s) => this.repo.recordResults(s));
      const champion = computeStandings(
        [...room.participants].sort((a, b) => a.joinOrder - b.joinOrder).map((p) => p.id),
        t.matches,
      )[0];
      const name = room.participants.find((p) => p.id === champion?.participantId)?.name ?? '?';
      this.out.notice(room, { kind: 'success', message: `Campeonato encerrado! Campeão: ${name}.` });
    }
    this.out.roomChanged(room);
    this.out.tournamentChanged(room);
  }

  private teamInput(room: RoomState, participantId: string): TeamInput {
    const team = room.teams[participantId] as TeamState;
    const lineup = team.lineup.map((id) => (id ? getCharacter(id) : null));
    return { participantId, lineup, slots: TEAM_FORMATIONS[team.formation].slots, profile: computeLineupProfile(lineup, team.formation) };
  }

  private simulateNextRound(room: RoomState): void {
    const t = room.tournament;
    if (!t || t.status !== 'IN_PROGRESS') return;
    const round = t.roundsPlayed + 1;
    for (const fixture of t.fixtures.filter((f) => f.round === round)) {
      const matchId = this.newId();
      const result = simulateMatch({
        matchId,
        round,
        home: this.teamInput(room, fixture.homeId),
        away: this.teamInput(room, fixture.awayId),
        seed: hashString(`${room.seed}|${round}|${fixture.homeId}|${fixture.awayId}`),
      });
      fixture.matchId = matchId;
      t.matches.push(result);
    }
    t.roundsPlayed = round;
    if (round >= t.totalRounds) {
      t.status = 'FINISHED';
      room.status = 'FINISHED';
    }
  }

  // ───────────────────────── líder, chat e inatividade ─────────────────────────

  listPublicRooms(): PublicRoomView[] {
    return [...this.rooms.values()]
      .filter((r) => r.visibility === 'PUBLIC' && r.status !== 'FINISHED')
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((r) => {
        const humans = this.humans(r).length;
        const humanCapacity = r.maxPlayers - r.botSlots;
        return {
          code: r.code,
          name: r.name,
          gameMode: r.gameMode,
          status: r.status,
          humans,
          humanCapacity,
          maxPlayers: r.maxPlayers,
          bots: r.botSlots,
          locked: r.locked,
          joinable: r.status === 'LOBBY' && !r.locked && humans < humanCapacity,
        };
      });
  }

  /** Registra uma interação do jogador: zera o prazo de inatividade, cancela avisos e devolve o controle do time. */
  private touch(room: RoomState, p: ParticipantState): void {
    p.lastActivityAt = this.now();
    let changed = false;
    if (p.warning) {
      p.warning = null;
      changed = true;
    }
    if (p.autopilot) {
      p.autopilot = false;
      const t = this.timersOf(room);
      const pending = t.bots.get(p.id);
      if (pending !== undefined) {
        this.timers.clearTimeout(pending);
        t.bots.delete(p.id);
      }
      this.out.notice(room, { kind: 'success', message: 'Você recuperou o controle do seu time.' }, p.playerId ?? undefined);
      changed = true;
    }
    if (changed) this.out.roomChanged(room);
  }

  setReady(actor: Actor, ready: boolean): void {
    const room = this.requireRoom(actor);
    const me = this.requireParticipant(room, actor);
    if (room.status !== 'LOBBY') throw new DomainError('WRONG_PHASE', 'Só dá para mudar o "Pronto" no lobby.');
    me.ready = me.id === room.hostId ? true : ready;
    this.touch(room, me);
    this.persist(room, (s) => this.repo.saveRoom(s));
    this.out.roomChanged(room);
  }

  confirmActivity(actor: Actor): void {
    const room = this.requireRoom(actor);
    this.touch(room, this.requireParticipant(room, actor));
  }

  resumeControl(actor: Actor): void {
    const room = this.requireRoom(actor);
    this.touch(room, this.requireParticipant(room, actor));
  }

  private removeParticipant(room: RoomState, target: ParticipantState, reason: 'KICKED' | 'INACTIVE'): void {
    room.participants = room.participants.filter((p) => p.id !== target.id);
    delete room.teams[target.id];
    if (room.status === 'LOBBY') this.resetTeamSizeVotes(room);
    if (target.playerId) {
      this.playerRoom.delete(target.playerId);
      this.out.kicked(target.playerId, reason);
    }
    this.persist(room, (s) => this.repo.saveRoom(s));
    this.out.roomChanged(room);
    this.out.teamsChanged(room);
    this.out.notice(room, {
      kind: 'info',
      message: reason === 'KICKED' ? `${target.name} foi removido da sala pelo líder.` : `${target.name} foi removido por inatividade.`,
    });
  }

  private findHuman(room: RoomState, participantId: string): ParticipantState {
    const target = room.participants.find((p) => p.id === participantId);
    if (!target) throw new DomainError('TARGET_NOT_FOUND', 'Participante não encontrado.');
    if (target.isBot) throw new DomainError('TARGET_INVALID', 'Essa ação vale só para jogadores. Para bots, use as configurações da sala.');
    return target;
  }

  kickParticipant(actor: Actor, targetId: string): void {
    const room = this.requireRoom(actor);
    const me = this.requireHost(room, actor);
    if (room.status !== 'LOBBY') throw new DomainError('WRONG_PHASE', 'Só dá para expulsar antes do início da partida.');
    const target = this.findHuman(room, targetId);
    if (target.id === me.id) throw new DomainError('TARGET_INVALID', 'Você não pode expulsar a si mesmo.');
    if (target.playerId) room.banned.push(target.playerId);
    this.removeParticipant(room, target, 'KICKED');
  }

  transferLeader(actor: Actor, targetId: string): void {
    const room = this.requireRoom(actor);
    const me = this.requireHost(room, actor);
    const target = this.findHuman(room, targetId);
    if (target.id === me.id) throw new DomainError('TARGET_INVALID', 'Você já é o líder.');
    room.hostId = target.id;
    target.ready = true;
    this.persist(room, (s) => this.repo.saveRoom(s));
    this.out.roomChanged(room);
    this.out.notice(room, { kind: 'info', message: `${target.name} agora é o líder da sala.` });
  }

  /** Passa a liderança para outro humano (prefere conectados). Retorna false se não houver candidato. */
  private reassignLeader(room: RoomState, excludeId: string): boolean {
    const candidates = this.humans(room)
      .filter((p) => p.id !== excludeId)
      .sort((a, b) => Number(b.connected) - Number(a.connected) || a.joinOrder - b.joinOrder);
    const next = candidates[0];
    if (!next) return false;
    room.hostId = next.id;
    next.ready = true;
    this.persist(room, (s) => this.repo.saveRoom(s));
    this.out.notice(room, { kind: 'info', message: `${next.name} assumiu a liderança da sala.` });
    return true;
  }

  setLocked(actor: Actor, locked: boolean): void {
    const room = this.requireRoom(actor);
    this.requireHost(room, actor);
    room.locked = locked;
    this.persist(room, (s) => this.repo.saveRoom(s));
    this.out.roomChanged(room);
    this.out.notice(room, { kind: 'info', message: locked ? 'A sala foi trancada.' : 'A sala foi destrancada.' });
  }

  setMuted(actor: Actor, targetId: string, muted: boolean): void {
    const room = this.requireRoom(actor);
    const me = this.requireHost(room, actor);
    const target = this.findHuman(room, targetId);
    if (target.id === me.id) throw new DomainError('TARGET_INVALID', 'Você não pode silenciar a si mesmo.');
    target.muted = muted;
    this.persist(room, (s) => this.repo.saveRoom(s));
    this.out.roomChanged(room);
    if (target.playerId) {
      this.out.notice(room, { kind: muted ? 'warning' : 'info', message: muted ? 'O líder silenciou você no chat.' : 'Você pode voltar a falar no chat.' }, target.playerId);
    }
  }

  sendChat(actor: Actor, text: string): void {
    const room = this.requireRoom(actor);
    const me = this.requireParticipant(room, actor);
    if (me.muted) throw new DomainError('CHAT_MUTED', 'Você foi silenciado pelo líder.');
    const now = this.now();
    const recent = (this.chatTimes.get(me.id) ?? []).filter((t) => now - t < CHAT_RATE.windowMs);
    if (recent.length >= CHAT_RATE.maxMessages) throw new DomainError('RATE_LIMITED', 'Muitas mensagens seguidas. Espere alguns segundos.');
    const check = moderateChat(text);
    if (!check.ok) throw new DomainError('CHAT_BLOCKED', check.message);
    recent.push(now);
    this.chatTimes.set(me.id, recent);
    const message: ChatMessageView = { id: this.newId(), participantId: me.id, name: me.name, text: check.text, at: now, masked: check.masked };
    room.chat.push(message);
    if (room.chat.length > CHAT_HISTORY_SIZE) room.chat.splice(0, room.chat.length - CHAT_HISTORY_SIZE);
    this.touch(room, me);
    this.out.chat(room, message);
  }

  confirmLineup(actor: Actor): void {
    const room = this.requireRoom(actor);
    const me = this.requireParticipant(room, actor);
    if (room.status !== 'TEAM_BUILDING') throw new DomainError('WRONG_PHASE', 'A escalação só é confirmada depois do leilão e antes do campeonato.');
    const team = room.teams[me.id] as TeamState;
    if (team.lineup.some((id) => id === null)) {
      throw new DomainError('INVALID_LINEUP', `Escalação incompleta: preencha os ${roomProfile(room).starters} titulares antes de confirmar.`);
    }
    me.lineupConfirmed = true;
    this.touch(room, me);
    this.persist(room, (s) => this.repo.saveRoom(s));
    this.out.roomChanged(room);
  }

  /** Confirma uma escalação válida pelo jogador inativo. Nunca confirma uma escalação inválida. */
  private autoConfirmLineup(room: RoomState, p: ParticipantState): boolean {
    const team = room.teams[p.id];
    if (!team) return false;
    const rosterIds = team.roster.map((r) => r.characterId);
    const current = team.lineup;
    let lineup: (string | null)[] = current;
    if (current.some((id) => id === null) || validateLineup(current, rosterIds, team.formation) !== null) {
      lineup = autoLineupFor(rosterIds.map((id) => getCharacter(id)), team.formation);
    }
    if (lineup.some((id) => id === null) || validateLineup(lineup, rosterIds, team.formation) !== null) return false;
    team.lineup = [...lineup];
    p.lineupConfirmed = true;
    this.persist(room, (s) => this.repo.saveRoom(s));
    this.out.teamsChanged(room);
    return true;
  }

  // ── inatividade ──

  start(): void {
    if (this.ticking) return;
    this.ticking = true;
    this.scheduleTick();
  }

  private scheduleTick(): void {
    this.tickHandle = this.timers.setTimeout(() => {
      this.tick();
      if (this.ticking) this.scheduleTick();
    }, this.config.tickMs);
  }

  /** Verifica prazos de inatividade/desconexão de todas as salas. Público para testes. */
  tick(): void {
    const now = this.now();
    for (const room of [...this.rooms.values()]) this.tickRoom(room, now);
  }

  private idleRule(room: RoomState, p: ParticipantState): { kind: WarningKind; idleMs: number } | null {
    switch (room.status) {
      case 'LOBBY':
        return p.id !== room.hostId && !p.ready ? { kind: 'LOBBY_READY', idleMs: this.config.lobbyIdleMs } : null;
      case 'AUCTION':
        return !p.autopilot && (room.teams[p.id]?.roster.length ?? 0) < roomProfile(room).starters ? { kind: 'AUCTION_IDLE', idleMs: this.config.auctionIdleMs } : null;
      case 'TEAM_BUILDING':
        return !p.lineupConfirmed ? { kind: 'LINEUP', idleMs: this.config.lineupIdleMs } : null;
      default:
        return null;
    }
  }

  private warningMessage(kind: WarningKind): string {
    const secs = Math.round(this.config.graceMs / 1000);
    if (kind === 'LOBBY_READY') return `Você está inativo. Clique em "Pronto" em até ${secs}s ou será removido da sala.`;
    if (kind === 'AUCTION_IDLE') return `Você está inativo no leilão. Responda em até ${secs}s ou um bot assumirá seu time.`;
    return `Confirme sua escalação em até ${secs}s ou ela será confirmada automaticamente.`;
  }

  private tickRoom(room: RoomState, now: number): void {
    if (room.status === 'FINISHED') return;
    const c = this.config;
    let changed = false;

    const host = room.participants.find((p) => p.id === room.hostId);
    if (host && !host.isBot && !host.connected && host.disconnectedAt !== null && now - host.disconnectedAt >= c.leaderDisconnectMs) {
      if (this.reassignLeader(room, host.id)) changed = true;
    }

    for (const p of this.humans(room)) {
      if (!p.connected && p.disconnectedAt !== null && !p.autopilot && room.status !== 'LOBBY' && now - p.disconnectedAt >= c.disconnectAutopilotMs) {
        p.autopilot = true;
        changed = true;
        this.out.notice(room, { kind: 'warning', message: `${p.name} desconectou: um bot assumiu o time até a volta.` });
        if (room.status === 'AUCTION') this.scheduleBots(room);
      }

      const rule = this.idleRule(room, p);
      if (!rule) {
        if (p.warning) {
          p.warning = null;
          changed = true;
        }
        continue;
      }
      if (p.warning) {
        if (now >= p.warning.deadline) {
          this.applyIdleAction(room, p, p.warning.kind, now);
          changed = true;
        }
      } else if (now - p.lastActivityAt >= rule.idleMs) {
        p.warning = { kind: rule.kind, deadline: now + c.graceMs };
        changed = true;
        if (p.playerId) this.out.notice(room, { kind: 'warning', message: this.warningMessage(rule.kind) }, p.playerId);
      }
    }
    if (changed) this.out.roomChanged(room);
  }

  private applyIdleAction(room: RoomState, p: ParticipantState, kind: WarningKind, now: number): void {
    p.warning = null;
    p.lastActivityAt = now;
    if (kind === 'LOBBY_READY') {
      this.removeParticipant(room, p, 'INACTIVE');
    } else if (kind === 'AUCTION_IDLE') {
      p.autopilot = true;
      if (p.playerId) this.out.notice(room, { kind: 'warning', message: 'Um bot assumiu o seu time por inatividade. Clique em "Retomar controle" quando voltar.' }, p.playerId);
      this.scheduleBots(room);
    } else if (this.autoConfirmLineup(room, p)) {
      if (p.playerId) this.out.notice(room, { kind: 'info', message: 'Sua escalação foi confirmada automaticamente.' }, p.playerId);
    } else if (p.playerId) {
      this.out.notice(room, { kind: 'error', message: 'Não foi possível confirmar sua escalação automaticamente: ela está incompleta.' }, p.playerId);
    }
  }
}
