import type { Character, Formation, Position } from './types';

/** Multiplicadores de cada orientação tática (valores do Marco 1). Os slots de cada formação vêm de formations.ts. */
export interface FormationInfo {
  id: Formation;
  name: string;
  attack: number;
  mid: number;
  defense: number;
}

export const FORMATIONS: Record<Formation, FormationInfo> = {
  equilibrada: { id: 'equilibrada', name: 'Equilibrada', attack: 1, mid: 1, defense: 1 },
  defensiva: { id: 'defensiva', name: 'Defensiva', attack: 0.97, mid: 1, defense: 1.04 },
  ofensiva: { id: 'ofensiva', name: 'Ofensiva', attack: 1.04, mid: 1, defense: 0.97 },
};

/** OVR de uma posição vazia na escalação. */
export const EMPTY_SLOT_OVR = 30;

/** O personagem lista a posição como principal ou secundária? */
export function listsPosition(c: Character, pos: Position): boolean {
  return c.position === pos || c.secondaryPositions.includes(pos);
}

/** Pontos de sinergia (%): universo em comum + tags em comum, com teto de +8 e piso de -4. */
export function synergyBonusPct(chars: Character[]): number {
  const byAnime = new Map<string, number>();
  const byTag = new Map<string, number>();
  for (const c of chars) {
    byAnime.set(c.animeId, (byAnime.get(c.animeId) ?? 0) + 1);
    for (const tag of new Set(c.tags)) byTag.set(tag, (byTag.get(tag) ?? 0) + 1);
  }
  const animeTable: Record<number, number> = { 2: 1, 3: 3, 4: 5, 5: 7 };
  const animeBonus = Math.max(0, ...[...byAnime.values()].map((n) => animeTable[Math.min(n, 5)] ?? 0));
  let pairs = 0;
  for (const n of byTag.values()) if (n >= 2) pairs += (n * (n - 1)) / 2;
  const tagBonus = Math.min(3, pairs);
  return Math.min(8, animeBonus + tagBonus);
}
