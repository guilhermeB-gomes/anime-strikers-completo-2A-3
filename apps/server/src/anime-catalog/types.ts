export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/** Personagem normalizado, independente de qual API de origem. */
export interface ExternalCharacter {
  source: 'ANILIST' | 'JIKAN';
  externalId: number;
  /** Nome principal e variações (apelidos, escrita nativa/romanizada). */
  names: string[];
  imageUrl: string | null;
  favourites: number;
}

export interface CharacterProvider {
  readonly source: 'ANILIST' | 'JIKAN';
  /** Todos os personagens das obras cujo título bate com `title` (várias páginas, se preciso). */
  charactersOfAnime(title: string): Promise<ExternalCharacter[]>;
}

export class ProviderError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}
