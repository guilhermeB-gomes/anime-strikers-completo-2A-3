import type { BotLevel, Formation, GameMode, RoomVisibility } from './types';
import type { FormationId } from './formations';
import type { TeamLineupProfile } from './team-lineup';
import type { TeamSize } from './team-size';

/** Códigos de erro de domínio, estáveis para o cliente traduzir em mensagens amigáveis. */
export const ERROR_CODES = [
  'VALIDATION',
  'UNAUTHENTICATED',
  'ROOM_NOT_FOUND',
  'INVALID_CODE',
  'ROOM_FULL',
  'ROOM_STARTED',
  'NOT_HOST',
  'NOT_PARTICIPANT',
  'NOT_ENOUGH_PLAYERS',
  'WRONG_PHASE',
  'AUCTION_CLOSED',
  'AUCTION_MISMATCH',
  'BID_TOO_LOW',
  'ALREADY_LEADING',
  'INSUFFICIENT_BUDGET',
  'ROSTER_FULL',
  'ALREADY_OWNED',
  'INVALID_LINEUP',
  'RATE_LIMITED',
  'ROOM_LOCKED',
  'BANNED',
  'TARGET_NOT_FOUND',
  'TARGET_INVALID',
  'CHAT_BLOCKED',
  'CHAT_MUTED',
  'LINEUP_PENDING',
  'MODE_UNAVAILABLE',
  'TEAM_SIZE_UNAVAILABLE',
  'TIE_PENDING',
  'INTERNAL',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export interface DomainErrorPayload {
  code: ErrorCode;
  message: string;
}

export type Ack<T = undefined> = { ok: true; data: T } | { ok: false; error: DomainErrorPayload };

export type RoomStatus = 'LOBBY' | 'AUCTION' | 'TEAM_BUILDING' | 'TOURNAMENT' | 'FINISHED';

export interface ParticipantView {
  id: string;
  name: string;
  isBot: boolean;
  botLevel: BotLevel | null;
  budget: number;
  connected: boolean;
  isHost: boolean;
  /** Ids dos personagens contratados (informação pública). */
  roster: string[];
  ready: boolean;
  muted: boolean;
  /** Um bot está controlando este time (inatividade ou desconexão). */
  autopilot: boolean;
  lineupConfirmed: boolean;
  /** Voto no tamanho da equipe (humanos; bots acompanham a preferência dos humanos). */
  teamSizeVote: TeamSize | null;
  /** Aviso de inatividade pendente. Só é preenchido para o próprio jogador. */
  warning: ParticipantWarning | null;
}

export type WarningKind = 'LOBBY_READY' | 'AUCTION_IDLE' | 'LINEUP';

export interface ParticipantWarning {
  kind: WarningKind;
  /** Horário do servidor em que a ação automática acontece. */
  deadline: number;
}

export interface RoomView {
  code: string;
  name: string;
  visibility: RoomVisibility;
  gameMode: GameMode;
  locked: boolean;
  serverNow: number;
  status: RoomStatus;
  maxPlayers: number;
  botSlots: number;
  botLevel: BotLevel;
  hostId: string;
  youId: string;
  participants: ParticipantView[];
  auctionIndex: number;
  auctionTotal: number;
  /** Tamanho de equipe em vigor (no lobby: o que está vencendo a votação; padrão 5). */
  teamSize: TeamSize;
  /** Sala criada antes do Marco 2A: 5 titulares + 2 reservas, sem votação. */
  legacyRules: boolean;
  /** Titulares, reservas, elenco total (lote) e orçamento inicial do tamanho em vigor. */
  starters: number;
  reserves: number;
  rosterSize: number;
  initialBudget: number;
  /** Tamanhos que comportam os participantes atuais. */
  availableTeamSizes: TeamSize[];
  /** Votos humanos por tamanho. */
  teamSizeVotes: Record<TeamSize, number>;
  /** Tamanhos empatados em primeiro (o líder decide); vazio se não há empate pendente. */
  teamSizeTie: TeamSize[];
}

export interface BidView {
  id: string;
  participantId: string;
  amount: number;
  at: number;
}

export type AuctionStatus = 'ACTIVE' | 'CLOSED';

export interface AuctionView {
  id: string;
  index: number;
  total: number;
  characterId: string;
  startingBid: number;
  currentBid: number | null;
  leaderId: string | null;
  bids: BidView[];
  status: AuctionStatus;
  endsAt: number;
  /** Relógio do servidor no momento do envio; o cliente calcula o offset. */
  serverNow: number;
  minNextBid: number;
  winnerId: string | null;
  finalPrice: number | null;
  /** Quando o próximo leilão começa (apenas depois de encerrado). */
  nextStartsAt: number | null;
}

export interface TeamView {
  participantId: string;
  /** Orientação da formação (equilibrada, defensiva, ofensiva). */
  formation: Formation;
  /** Formação concreta (ex.: "4-3-3"). */
  formationId: FormationId;
  teamSize: TeamSize;
  lineup: (string | null)[];
  roster: { characterId: string; price: number }[];
  profile: TeamLineupProfile;
}

export type MatchEventType = 'INICIO' | 'ATAQUE' | 'CONTRA_ATAQUE' | 'PASSE' | 'FINALIZACAO' | 'DEFESA' | 'GOL' | 'HABILIDADE' | 'FIM';

export interface MatchEventView {
  minute: number;
  type: MatchEventType;
  participantId: string | null;
  characterId: string | null;
  assistCharacterId: string | null;
  text: string;
}

export interface MatchSideStats {
  possession: number;
  shots: number;
  onTarget: number;
  saves: number;
}

export interface MatchResultView {
  id: string;
  round: number;
  homeId: string;
  awayId: string;
  homeGoals: number;
  awayGoals: number;
  events: MatchEventView[];
  stats: { home: MatchSideStats; away: MatchSideStats };
  mvpCharacterId: string | null;
}

export interface StandingView {
  participantId: string;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDiff: number;
  points: number;
}

export interface FixtureView {
  round: number;
  homeId: string;
  awayId: string;
  matchId: string | null;
}

export interface TournamentView {
  status: 'IN_PROGRESS' | 'FINISHED';
  roundsPlayed: number;
  totalRounds: number;
  fixtures: FixtureView[];
  matches: MatchResultView[];
  standings: StandingView[];
}

export interface ChatMessageView {
  id: string;
  participantId: string;
  name: string;
  text: string;
  at: number;
  masked: boolean;
}

export interface PublicRoomView {
  code: string;
  name: string;
  gameMode: GameMode;
  status: RoomStatus;
  humans: number;
  humanCapacity: number;
  maxPlayers: number;
  bots: number;
  locked: boolean;
  /** Dá para entrar agora (lobby, com vaga e destrancada). */
  joinable: boolean;
}

export interface Notice {
  kind: 'info' | 'success' | 'warning' | 'error';
  message: string;
}

export interface RoomCreateResult {
  code: string;
}

export interface ClientToServerEvents {
  'room:create': (payload: unknown, ack: (res: Ack<RoomCreateResult>) => void) => void;
  'room:join': (payload: unknown, ack: (res: Ack<RoomCreateResult>) => void) => void;
  'room:leave': (payload: unknown, ack: (res: Ack) => void) => void;
  'room:settings': (payload: unknown, ack: (res: Ack) => void) => void;
  /** Voto de um participante no tamanho da equipe (lobby). */
  'room:voteTeamSize': (payload: unknown, ack: (res: Ack) => void) => void;
  /** O líder decide um empate na votação do tamanho. */
  'room:setTeamSize': (payload: unknown, ack: (res: Ack) => void) => void;
  'room:start': (payload: unknown, ack: (res: Ack) => void) => void;
  'room:ready': (payload: unknown, ack: (res: Ack) => void) => void;
  'room:kick': (payload: unknown, ack: (res: Ack) => void) => void;
  'room:transfer': (payload: unknown, ack: (res: Ack) => void) => void;
  'room:lock': (payload: unknown, ack: (res: Ack) => void) => void;
  'room:mute': (payload: unknown, ack: (res: Ack) => void) => void;
  'room:resume': (payload: unknown, ack: (res: Ack) => void) => void;
  'activity:confirm': (payload: unknown, ack: (res: Ack) => void) => void;
  'team:confirm': (payload: unknown, ack: (res: Ack) => void) => void;
  'chat:send': (payload: unknown, ack: (res: Ack) => void) => void;
  'auction:bid': (payload: unknown, ack: (res: Ack<{ amount: number }>) => void) => void;
  'team:setLineup': (payload: unknown, ack: (res: Ack) => void) => void;
  'tournament:start': (payload: unknown, ack: (res: Ack) => void) => void;
  'tournament:playRound': (payload: unknown, ack: (res: Ack) => void) => void;
}

export interface ServerToClientEvents {
  'room:state': (room: RoomView) => void;
  'auction:state': (auction: AuctionView | null) => void;
  'teams:state': (teams: TeamView[]) => void;
  'tournament:state': (tournament: TournamentView | null) => void;
  'chat:message': (message: ChatMessageView) => void;
  'chat:history': (messages: ChatMessageView[]) => void;
  /** reason: NO_ROOM | KICKED | INACTIVE */
  'room:closed': (payload: { reason: string }) => void;
  notice: (notice: Notice) => void;
}

export interface SocketAuth {
  token: string;
}
