import { CHARACTERS, CHARACTERS_PER_PLAYER, mulberry32, shuffle, type Character } from '@strikers/shared';

const listsGoalkeeper = (c: Character): boolean => c.position === 'GOL' || c.secondaryPositions.includes('GOL');

/**
 * Fila de leilão determinística pela seed da sala: participantes × elenco por técnico (limitada ao catálogo).
 * Garante ao menos um goleiro por participante (quando o catálogo tem) e espalha os goleiros ao longo da fila,
 * para ninguém ficar sem goleiro por sorteio e para eles não se concentrarem no fim.
 */
export function buildAuctionQueue(seed: number, participantCount: number, perPlayer: number = CHARACTERS_PER_PLAYER): string[] {
  const size = Math.min(CHARACTERS.length, participantCount * perPlayer);
  const shuffled = shuffle(CHARACTERS, mulberry32(seed));
  const keepers = shuffled.filter(listsGoalkeeper);
  const field = shuffled.filter((c) => !listsGoalkeeper(c));
  const wanted = Math.min(participantCount, keepers.length, size);
  // Mantém os goleiros que o sorteio já trouxe e completa até o mínimo; o resto da fila segue o sorteio.
  const natural = shuffled.slice(0, size);
  const naturalKeepers = natural.filter(listsGoalkeeper);
  const keeperCount = Math.max(wanted, naturalKeepers.length);
  const chosenKeepers = keepers.slice(0, keeperCount);
  const chosenField = field.slice(0, size - chosenKeepers.length);

  const queue: Character[] = Array.from({ length: size });
  const taken = new Set<number>();
  chosenKeepers.forEach((c, i) => {
    let at = Math.floor(((i + 0.5) * size) / chosenKeepers.length);
    while (taken.has(at)) at = (at + 1) % size;
    taken.add(at);
    queue[at] = c;
  });
  let next = 0;
  for (let i = 0; i < size; i++) if (!taken.has(i)) queue[i] = chosenField[next++] as Character;
  return queue.map((c) => c.id);
}
