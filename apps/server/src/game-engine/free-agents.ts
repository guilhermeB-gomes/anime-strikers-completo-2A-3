import { listsPosition, type Character } from '@strikers/shared';

export interface FallbackInput {
  /** Orçamento restante do time. */
  budget: number;
  /** Titulares que ainda faltam (≥ 1). */
  missing: number;
  /** O elenco ainda não tem nenhum personagem que jogue no gol. */
  needsKeeper: boolean;
  /** Personagens sem dono. */
  unowned: readonly Character[];
  /** Ganho de força do time ao receber o candidato. */
  gain: (candidate: Character) => number;
}

/**
 * Agente livre de emergência: garante a vaga de titular quando o sorteio dos agentes livres baratos (até 3 M) não achou ninguém.
 * Usa qualquer personagem sem dono que o orçamento pague pelo preço base e nunca passa do orçamento.
 * Escolhe só candidatos que deixam dinheiro para as demais vagas (somando os preços mais baratos que sobrarem);
 * se nenhum cabe assim, contrata o mais barato para preencher o máximo de vagas possível. Prioriza goleiro quando falta.
 * Retorna null quando nenhum personagem livre cabe no orçamento.
 */
export function pickFallbackAgent(input: FallbackInput): Character | null {
  const { budget, missing, needsKeeper, unowned } = input;
  const memo = new Map<string, number>();
  const gain = (c: Character): number => {
    let v = memo.get(c.id);
    if (v === undefined) {
      v = input.gain(c);
      memo.set(c.id, v);
    }
    return v;
  };
  const affordable = unowned.filter((c) => c.basePrice <= budget);
  if (affordable.length === 0) return null;
  const prices = unowned.map((c) => c.basePrice).sort((a, b) => a - b);
  const feasible = affordable.filter((c) => {
    const others = [...prices];
    others.splice(others.indexOf(c.basePrice), 1);
    const reserveNeeded = others.slice(0, Math.max(0, missing - 1)).reduce((s, v) => s + v, 0);
    return budget - c.basePrice >= reserveNeeded;
  });
  if (feasible.length === 0) {
    return [...affordable].sort((a, b) => a.basePrice - b.basePrice || gain(b) - gain(a) || a.id.localeCompare(b.id))[0] ?? null;
  }
  const keepers = needsKeeper ? feasible.filter((c) => listsPosition(c, 'GOL')) : [];
  const pool = keepers.length > 0 ? keepers : feasible;
  return [...pool].sort((a, b) => gain(b) - gain(a) || a.basePrice - b.basePrice || a.id.localeCompare(b.id))[0] ?? null;
}
