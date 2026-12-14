/** Títulos usados para localizar cada universo nas APIs (um universo pode ter várias obras). */
export const ANIME_SOURCES: Record<string, { titles: string[] }> = {
  'blue-lock': { titles: ['Blue Lock'] },
  naruto: { titles: ['Naruto', 'Naruto Shippuuden'] },
  'dragon-ball': { titles: ['Dragon Ball Z', 'Dragon Ball', 'Dragon Ball Super'] },
  'one-piece': { titles: ['One Piece'] },
  'jujutsu-kaisen': { titles: ['Jujutsu Kaisen'] },
  'inazuma-eleven': { titles: ['Inazuma Eleven'] },
  'captain-tsubasa': { titles: ['Captain Tsubasa', 'Captain Tsubasa 2018'] },
};

/** Nomes alternativos para casos em que a grafia do jogo difere da usada nas APIs. */
export const NAME_ALIASES: Record<string, string[]> = {
  'dragon-ball-kuririn': ['Krillin'],
  'dragon-ball-mr-satan': ['Hercule Satan', 'Hercule'],
  'dragon-ball-tenshinhan': ['Tien Shinhan', 'Tien'],
  'dragon-ball-son-gohan': ['Gohan'],
  'naruto-might-guy': ['Maito Gai', 'Might Guy'],
  'naruto-choji-akimichi': ['Choji Akimichi', 'Chouji Akimichi'],
  'one-piece-jinbe': ['Jinbe', 'Jimbei'],
  'jujutsu-kaisen-satoru-gojo': ['Satoru Gojo', 'Gojo Satoru'],
};
