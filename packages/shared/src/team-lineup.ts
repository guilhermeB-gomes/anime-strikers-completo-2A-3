import { findCharacter } from './catalog';
import { TEAM_FORMATIONS, formationForStyle, type FormationId } from './formations';
import { EMPTY_SLOT_OVR, listsPosition, synergyBonusPct } from './lineup';
import { ovrFor } from './ovr';
import type { Character, Formation, Position } from './types';

/** Posições vizinhas (relação simétrica). ZAG e ATA são distantes; o goleiro não tem vizinhas. */
export const NEIGHBOR_POSITIONS: Record<Position, readonly Position[]> = {
  GOL: [],
  ZAG: ['MEI'],
  MEI: ['ZAG', 'ATA'],
  ATA: ['MEI'],
};

export type PositionFit = 'NATURAL' | 'NEIGHBOR' | 'DISTANT';

/** Eficiência por encaixe: posição principal ou secundária 100%, vizinha 90%, distante 50%. */
export const FIT_FACTOR: Record<PositionFit, number> = { NATURAL: 1, NEIGHBOR: 0.9, DISTANT: 0.5 };

/** Penalidade de sinergia (pontos %) por ocorrência distante, com limite total. */
export const DISTANT_SYNERGY_PENALTY = 2;
export const MAX_SYNERGY_PENALTY = 4;

/** Encaixe de um personagem em um slot. Usa a melhor das posições que ele lista (principal e secundárias). */
export function positionFit(c: Character, slot: Position): PositionFit {
  if (listsPosition(c, slot)) return 'NATURAL';
  const listed: Position[] = [c.position, ...c.secondaryPositions];
  if (slot !== 'GOL' && listed.some((p) => NEIGHBOR_POSITIONS[p].includes(slot))) return 'NEIGHBOR';
  return 'DISTANT';
}

/** OVR efetivo do personagem no slot, já com a eficiência do encaixe. */
export function effectiveOvr(c: Character, slot: Position): number {
  return Math.round(ovrFor(c.attributes, slot) * FIT_FACTOR[positionFit(c, slot)]);
}

export type TeamWarningCode = 'EMPTY_SLOT' | 'POSITION_NEIGHBOR' | 'POSITION_DISTANT' | 'GOALKEEPER_IN_FIELD' | 'IMPROVISED_GOALKEEPER';

export interface TeamWarning {
  code: TeamWarningCode;
  slot: Position;
  /** Índice do slot na escalação. */
  index: number;
  message: string;
  /** Só as ocorrências distantes tiram pontos de sinergia; vazio e vizinha são informativos. */
  penalizesSynergy: boolean;
}

export interface TeamLineupProfile {
  gk: number;
  defense: number;
  mid: number;
  attack: number;
  /** Média ponderada das linhas, já com a formação, antes da sinergia. */
  base: number;
  synergyPct: number;
  strength: number;
  formation: FormationId;
  warnings: TeamWarning[];
}

const SLOT_NAME: Record<Position, string> = { GOL: 'Goleiro', ZAG: 'Defesa', MEI: 'Meio-campo', ATA: 'Ataque' };
const round1 = (n: number): number => Math.round(n * 10) / 10;
const avg = (v: number[]): number => v.reduce((a, b) => a + b, 0) / v.length;

/** Força do time. Cada linha é a média dos jogadores dela; a formação aplica os multiplicadores do Marco 1. */
export function computeLineupProfile(lineup: readonly (Character | null)[], formationId: FormationId): TeamLineupProfile {
  const formation = TEAM_FORMATIONS[formationId];
  const warnings: TeamWarning[] = [];
  const byLine: Record<Position, number[]> = { GOL: [], ZAG: [], MEI: [], ATA: [] };

  formation.slots.forEach((slot, index) => {
    const c = lineup[index] ?? null;
    if (!c) {
      byLine[slot].push(EMPTY_SLOT_OVR);
      warnings.push({ code: 'EMPTY_SLOT', slot, index, message: `Posição vazia: ${SLOT_NAME[slot]}.`, penalizesSynergy: false });
      return;
    }
    byLine[slot].push(effectiveOvr(c, slot));
    const fit = positionFit(c, slot);
    if (fit === 'NEIGHBOR') {
      warnings.push({ code: 'POSITION_NEIGHBOR', slot, index, message: `${c.name} joga em posição vizinha (${SLOT_NAME[slot]}, 90% do OVR).`, penalizesSynergy: false });
    } else if (fit === 'DISTANT') {
      const code: TeamWarningCode = slot === 'GOL' ? 'IMPROVISED_GOALKEEPER' : c.position === 'GOL' ? 'GOALKEEPER_IN_FIELD' : 'POSITION_DISTANT';
      const message =
        code === 'IMPROVISED_GOALKEEPER'
          ? `${c.name} improvisado no gol (50% do OVR; sinergia reduzida).`
          : code === 'GOALKEEPER_IN_FIELD'
            ? `${c.name} é goleiro e joga na linha (50% do OVR; sinergia reduzida).`
            : `${c.name} joga em posição distante (${SLOT_NAME[slot]}, 50% do OVR; sinergia reduzida).`;
      warnings.push({ code, slot, index, message, penalizesSynergy: true });
    }
  });

  const gk = byLine.GOL[0] ?? EMPTY_SLOT_OVR;
  const defense = avg(byLine.ZAG) * formation.defense;
  const mid = avg(byLine.MEI) * formation.mid;
  const attack = avg(byLine.ATA) * formation.attack;
  const base = 0.3 * attack + 0.3 * mid + 0.25 * defense + 0.15 * gk;

  const present = lineup.filter((c): c is Character => c !== null && c !== undefined);
  const penalty = Math.min(MAX_SYNERGY_PENALTY, warnings.filter((w) => w.penalizesSynergy).length * DISTANT_SYNERGY_PENALTY);
  const synergyPct = Math.max(-4, Math.min(8, synergyBonusPct(present) - penalty));

  return {
    gk: round1(gk),
    defense: round1(defense),
    mid: round1(mid),
    attack: round1(attack),
    base: round1(base),
    synergyPct,
    strength: round1(base * (1 + synergyPct / 100)),
    formation: formationId,
    warnings,
  };
}

/** O elenco tem algum personagem que joga no gol? Enquanto tiver, só ele pode ser o goleiro. */
export function rosterHasGoalkeeper(roster: readonly Character[]): boolean {
  return roster.some((c) => listsPosition(c, 'GOL'));
}

/**
 * Valida uma escalação (ids na ordem dos slots da formação). Retorna mensagem de erro ou null.
 * Posições vazias (null) são aceitas aqui; a confirmação exige escalação completa.
 * Jogador de linha no gol é proibido, exceto improviso de emergência: elenco sem nenhum goleiro.
 */
export function validateLineup(ids: readonly (string | null)[], rosterIds: readonly string[], formationId: FormationId): string | null {
  const slots = TEAM_FORMATIONS[formationId].slots;
  if (ids.length !== slots.length) return `A escalação precisa ter ${slots.length} posições.`;
  const seen = new Set<string>();
  for (const id of ids) {
    if (id === null) continue;
    if (!rosterIds.includes(id)) return 'Personagem não pertence ao seu elenco.';
    if (seen.has(id)) return 'Personagem repetido na escalação.';
    seen.add(id);
  }
  const goalie = ids[0] ? findCharacter(ids[0]) : undefined;
  if (goalie && !listsPosition(goalie, 'GOL')) {
    const roster = rosterIds.map((id) => findCharacter(id)).filter((c): c is Character => c !== undefined);
    if (rosterHasGoalkeeper(roster)) return 'Jogador de linha não pode jogar no gol: use o goleiro do seu elenco.';
  }
  return null;
}

/**
 * Melhor escalação para a formação (soma do OVR efetivo), por programação dinâmica sobre o conjunto de
 * personagens usados. Com goleiro no elenco, só ele ocupa o gol; sem goleiro, o melhor improvisado assume
 * (nunca bloqueia). Elenco menor que a formação deixa posições vazias (null). Determinística.
 * Suporta elencos de até 16 personagens (o maior é 13).
 */
export function autoLineupFor(roster: readonly Character[], formationId: FormationId): (string | null)[] {
  const slots = TEAM_FORMATIONS[formationId].slots;
  const n = slots.length;
  const pool: (Character | null)[] = [...roster];
  while (pool.length < n) pool.push(null);
  const m = pool.length;
  if (m > 16) throw new RangeError('Elenco grande demais para a escalação automática.');
  const hasGoalkeeper = rosterHasGoalkeeper(roster);

  const total = 1 << m;
  const best = new Float64Array(total).fill(Number.NEGATIVE_INFINITY);
  const prev = new Int16Array(total).fill(-1);
  const bits = new Uint8Array(total);
  for (let mask = 1; mask < total; mask++) bits[mask] = (bits[mask >> 1] as number) + (mask & 1);
  best[0] = 0;

  let terminal = -1;
  for (let mask = 0; mask < total; mask++) {
    const score = best[mask] as number;
    if (score === Number.NEGATIVE_INFINITY) continue;
    const k = bits[mask] as number;
    if (k === n) {
      if (terminal === -1 || score > (best[terminal] as number)) terminal = mask;
      continue;
    }
    if (k > n) continue;
    const slot = slots[k] as Position;
    for (let j = 0; j < m; j++) {
      if (mask & (1 << j)) continue;
      const c = pool[j] ?? null;
      if (slot === 'GOL' && hasGoalkeeper && !(c && listsPosition(c, 'GOL'))) continue;
      const next = mask | (1 << j);
      const value = score + (c ? effectiveOvr(c, slot) : EMPTY_SLOT_OVR);
      if (value > (best[next] as number)) {
        best[next] = value;
        prev[next] = j;
      }
    }
  }

  const result: (string | null)[] = Array.from({ length: n }, () => null);
  let mask = terminal;
  for (let k = n - 1; k >= 0 && mask > 0; k--) {
    const j = prev[mask] as number;
    result[k] = pool[j]?.id ?? null;
    mask &= ~(1 << j);
  }
  return result;
}

/**
 * Converte uma escalação do Marco 1 (5 posições com LIVRE, formação equilibrada/defensiva/ofensiva)
 * para o layout atual de 5 jogadores. Os mesmos titulares são reencaixados na melhor distribuição dos novos slots.
 * Com o elenco completo (`roster`, incluindo reservas): se os titulares não têm goleiro e há um no banco,
 * ele entra no lugar do titular que menos contribui, em vez de improvisar um jogador de linha no gol.
 */
export function migrateLegacyLineup(
  ids: readonly (string | null)[],
  style: Formation,
  roster?: readonly Character[],
): { formation: FormationId; lineup: (string | null)[] } {
  if (ids.length !== 5) throw new RangeError('Escalação do Marco 1 tem 5 posições.');
  const starters = ids.filter((id): id is string => id !== null).map((id) => findCharacter(id)).filter((c): c is Character => c !== undefined);
  const formation = formationForStyle(style, 5).id;
  const pool = [...starters];
  if (roster && !rosterHasGoalkeeper(starters)) {
    const bench = roster.filter((c) => !starters.some((s) => s.id === c.id) && listsPosition(c, 'GOL'));
    const keeper = [...bench].sort((a, b) => effectiveOvr(b, 'GOL') - effectiveOvr(a, 'GOL') || a.id.localeCompare(b.id))[0];
    if (keeper) pool.push(keeper);
  }
  return { formation, lineup: autoLineupFor(pool, formation) };
}
