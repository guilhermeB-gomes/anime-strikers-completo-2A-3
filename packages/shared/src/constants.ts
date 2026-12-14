/** Valores monetários são inteiros em milhões de Strikers Coins (M). */
export const INITIAL_BUDGET = 100;
export const BID_INCREMENT = 1;
export const MIN_PRICE = 1;

export const AUCTION_DURATION_MS = 15_000;
export const ANTI_SNIPE_WINDOW_MS = 3_000;
export const ANTI_SNIPE_EXTENSION_MS = 5_000;
export const INTERMISSION_MS = 3_000;

export const STARTERS = 5;
export const MAX_ROSTER = 7;
export const CHARACTERS_PER_PLAYER = 7;

export const MIN_PARTICIPANTS = 2;
export const MAX_PARTICIPANTS = 8;
export const ROOM_CODE_LENGTH = 5;
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const POINTS_WIN = 3;
export const POINTS_DRAW = 1;
export const POINTS_LOSS = 0;

// ── Salas v2 ────────────────────────────────────────────────
export const ROOM_NAME_MIN = 2;
export const ROOM_NAME_MAX = 30;

export const CHAT_MAX_LENGTH = 120;
export const CHAT_HISTORY_SIZE = 50;
/** No máximo 5 mensagens a cada 10 s por jogador. */
export const CHAT_RATE = { maxMessages: 5, windowMs: 10_000 } as const;

/** Prazos de inatividade (ms). `graceMs` é a contagem final depois do aviso. */
export const INACTIVITY = {
  lobbyIdleMs: 180_000,
  auctionIdleMs: 180_000,
  lineupIdleMs: 30_000,
  graceMs: 10_000,
  /** Quanto tempo o líder pode ficar desconectado antes de a liderança passar para outro. */
  leaderDisconnectMs: 60_000,
  /** Desconectado há este tempo em leilão/campeonato: um bot assume o time. */
  disconnectAutopilotMs: 15_000,
} as const;

/** Máximo de participantes ao criar salas novas (Marco 2A): 7 goleiros no catálogo e fila de 56 personagens. Salas do Marco 1 mantêm até 8. */
export const MAX_PARTICIPANTS_V2 = 7;
