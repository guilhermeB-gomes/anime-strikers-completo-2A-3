import { INITIAL_BUDGET, MAX_ROSTER } from './constants';

/** Tamanhos de equipe do Modo Futebol (titulares, contando o goleiro). */
export const TEAM_SIZES = [5, 7, 11] as const;
export type TeamSize = (typeof TEAM_SIZES)[number];
export const DEFAULT_TEAM_SIZE: TeamSize = 5;

export interface TeamSizeProfile {
  teamSize: TeamSize;
  starters: number;
  reserves: number;
  /** Elenco total por técnico = titulares + reservas (o "lote" do leilão). */
  roster: number;
  /** Orçamento inicial em milhões (M), inteiro. */
  initialBudget: number;
  /** Máximo de participantes (humanos + bots) com o catálogo atual de 56 personagens. */
  maxParticipants: number;
}

/**
 * Orçamento proporcional ao elenco. Referência: a economia do Marco 1, 100 M para 7 personagens
 * (14,29 M por vaga de elenco), arredondada ao inteiro mais próximo: 6 → 86, 8 → 114, 13 → 186.
 */
export const TEAM_SIZE_PROFILES: Record<TeamSize, TeamSizeProfile> = {
  5: { teamSize: 5, starters: 5, reserves: 1, roster: 6, initialBudget: 86, maxParticipants: 7 },
  7: { teamSize: 7, starters: 7, reserves: 1, roster: 8, initialBudget: 114, maxParticipants: 7 },
  11: { teamSize: 11, starters: 11, reserves: 2, roster: 13, initialBudget: 186, maxParticipants: 4 },
};

/** Perfil das salas criadas no Marco 1: 5 titulares + 2 reservas, 100 M (valor realmente salvo na sala vale mais). */
export const LEGACY_ROOM_PROFILE: TeamSizeProfile = {
  teamSize: 5,
  starters: 5,
  reserves: MAX_ROSTER - 5,
  roster: MAX_ROSTER,
  initialBudget: INITIAL_BUDGET,
  maxParticipants: 8,
};

export function isTeamSize(value: unknown): value is TeamSize {
  return typeof value === 'number' && (TEAM_SIZES as readonly number[]).includes(value);
}

export function teamSizeProfile(size: TeamSize): TeamSizeProfile {
  return TEAM_SIZE_PROFILES[size];
}

/** Tamanhos que comportam essa quantidade de participantes (humanos + bots). */
export function availableTeamSizes(participantCount: number): TeamSize[] {
  return TEAM_SIZES.filter((size) => participantCount <= TEAM_SIZE_PROFILES[size].maxParticipants);
}
