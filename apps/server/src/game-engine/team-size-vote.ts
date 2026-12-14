import { DEFAULT_TEAM_SIZE, TEAM_SIZES, type TeamSize } from '@strikers/shared';

export interface VoteTally {
  /** Votos válidos (de tamanhos disponíveis) por tamanho. */
  counts: Record<TeamSize, number>;
  /** Tamanhos empatados em primeiro lugar; vazio se ninguém votou. */
  leaders: TeamSize[];
  /** Há empate pendente de decisão do líder. */
  tie: boolean;
  /** Tamanho decidido: o único líder, a escolha do líder entre os empatados, ou o padrão sem votos. Null enquanto o empate não é resolvido. */
  size: TeamSize | null;
}

/**
 * Apura a votação do tamanho da equipe. Um voto por participante humano; vence a maioria simples.
 * Bots acompanham a preferência dos humanos e nunca desempatam, então só os votos humanos contam.
 * Sem votos válidos, vale o padrão (5). Em empate, o líder escolhe entre os tamanhos empatados.
 */
export function tallyTeamSizeVotes(votes: readonly (TeamSize | null)[], available: readonly TeamSize[], leaderChoice: TeamSize | null): VoteTally {
  const counts: Record<TeamSize, number> = { 5: 0, 7: 0, 11: 0 };
  for (const v of votes) if (v !== null && available.includes(v)) counts[v]++;
  const top = Math.max(...TEAM_SIZES.map((s) => counts[s]));
  if (top === 0) return { counts, leaders: [], tie: false, size: available.includes(DEFAULT_TEAM_SIZE) ? DEFAULT_TEAM_SIZE : (available[0] ?? null) };
  const leaders = TEAM_SIZES.filter((s) => counts[s] === top);
  if (leaders.length === 1) return { counts, leaders, tie: false, size: leaders[0] as TeamSize };
  const chosen = leaderChoice !== null && leaders.includes(leaderChoice) ? leaderChoice : null;
  return { counts, leaders, tie: true, size: chosen };
}
