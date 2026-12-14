/** Casamento de nomes entre o catálogo do jogo e as APIs externas (ordem, acentos, pontuação e pequenas variações de romanização). */

export function nameTokens(name: string): string[] {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/ou/g, 'o')
    .replace(/uu/g, 'u')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 0);
}

function editDistanceAtMost1(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

const sameToken = (a: string, b: string) => a === b || (a.length >= 4 && b.length >= 4 && editDistanceAtMost1(a, b));

/** 0..1: 1 = mesmos tokens (qualquer ordem); 0,9 = um nome contém o outro (ex.: "Goku" em "Son Goku"). */
export function nameScore(internal: string, candidate: string): number {
  const a = nameTokens(internal);
  const b = nameTokens(candidate);
  if (a.length === 0 || b.length === 0) return 0;
  const matched = a.filter((t) => b.some((u) => sameToken(t, u))).length;
  const matchedB = b.filter((u) => a.some((t) => sameToken(t, u))).length;
  if (matched === a.length && matchedB === b.length) return 1;
  const [small, large, hits] = a.length <= b.length ? [a, b, matched] : [b, a, matchedB];
  if (hits === small.length && small.length / large.length >= 0.5) return 0.9;
  return matched / (a.length + b.length - matched);
}

export function bestScore(internalNames: readonly string[], candidateNames: readonly string[]): number {
  let best = 0;
  for (const a of internalNames) for (const b of candidateNames) best = Math.max(best, nameScore(a, b));
  return best;
}
