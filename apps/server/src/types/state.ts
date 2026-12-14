import type { BotLevel, ChatMessageView, FormationId, GameMode, MatchResultView, ParticipantWarning, RoomStatus, RoomVisibility, TeamSize } from '@strikers/shared';

export interface GuestRecord {
  id: string;
  name: string;
  wins: number;
  draws: number;
  losses: number;
  createdAt: number;
}

export interface ParticipantState {
  id: string;
  /** Nulo para bots. */
  playerId: string | null;
  name: string;
  isBot: boolean;
  botLevel: BotLevel | null;
  budget: number;
  connected: boolean;
  joinOrder: number;
  ready: boolean;
  muted: boolean;
  /** Um bot controla este time (inatividade ou desconexão) até o jogador voltar. */
  autopilot: boolean;
  lineupConfirmed: boolean;
  /** Voto no tamanho da equipe (só humanos; bots acompanham os humanos). Reiniciado quando alguém entra ou sai. */
  teamSizeVote: TeamSize | null;
  /** Última interação relevante (ms). Base dos prazos de inatividade. */
  lastActivityAt: number;
  warning: ParticipantWarning | null;
  disconnectedAt: number | null;
}

export interface RosterEntry {
  characterId: string;
  price: number;
}

export interface TeamState {
  participantId: string;
  formation: FormationId;
  lineup: (string | null)[];
  roster: RosterEntry[];
}

export interface BidState {
  id: string;
  participantId: string;
  amount: number;
  at: number;
}

export interface AuctionState {
  id: string;
  index: number;
  characterId: string;
  startingBid: number;
  currentBid: number | null;
  leaderId: string | null;
  bids: BidState[];
  status: 'ACTIVE' | 'CLOSED';
  startedAt: number;
  endsAt: number;
  winnerId: string | null;
  finalPrice: number | null;
  nextStartsAt: number | null;
}

export interface FixtureState {
  round: number;
  homeId: string;
  awayId: string;
  matchId: string | null;
}

export interface TournamentState {
  id: string;
  status: 'IN_PROGRESS' | 'FINISHED';
  roundsPlayed: number;
  totalRounds: number;
  fixtures: FixtureState[];
  matches: MatchResultView[];
}

export interface RoomState {
  id: string;
  code: string;
  name: string;
  visibility: RoomVisibility;
  gameMode: GameMode;
  locked: boolean;
  /** playerIds expulsos: não podem voltar a esta sala. */
  banned: string[];
  /** Últimas mensagens do chat (somente memória; não persiste). */
  chat: ChatMessageView[];
  hostId: string;
  status: RoomStatus;
  /** `LEGACY`: sala do Marco 1 (5 titulares + 2 reservas, 100 M, sem votação). `V2`: tamanho votado. */
  rules: 'LEGACY' | 'V2';
  /** Tamanho em vigor. No lobby acompanha a votação; trava ao iniciar o leilão. */
  teamSize: TeamSize;
  /** Escolha do líder para desempatar a votação (reiniciada junto com os votos). */
  teamSizeChoice: TeamSize | null;
  maxPlayers: number;
  botSlots: number;
  botLevel: BotLevel;
  seed: number;
  createdAt: number;
  participants: ParticipantState[];
  teams: Record<string, TeamState>;
  /** Ids dos personagens, na ordem em que serão leiloados. */
  queue: string[];
  /** Quantos leilões já foram iniciados. */
  queueIndex: number;
  auction: AuctionState | null;
  tournament: TournamentState | null;
}
