import { RateGate, requestJson, type Sleep } from './http';
import type { CharacterProvider, ExternalCharacter, FetchLike } from './types';

interface JikanAnimeSearch {
  data?: { mal_id: number; title?: string }[];
}

interface JikanCharacterEntry {
  character?: {
    mal_id: number;
    name?: string;
    images?: { jpg?: { image_url?: string | null }; webp?: { image_url?: string | null } };
  };
  favorites?: number;
}

interface JikanCharacters {
  data?: JikanCharacterEntry[];
}

/**
 * Jikan v4 (API não oficial do MyAnimeList; ~3 req/s e 60/min na instância pública).
 * Para volume maior, rode o seu próprio https://github.com/jikan-me/jikan-rest e aponte JIKAN_BASE_URL para ele.
 */
export class JikanProvider implements CharacterProvider {
  readonly source = 'JIKAN' as const;
  private readonly gate: RateGate;

  constructor(
    private readonly fetchFn: FetchLike,
    private readonly baseUrl = 'https://api.jikan.moe/v4',
    private readonly sleep?: Sleep,
    minIntervalMs = 1100,
  ) {
    this.gate = new RateGate(minIntervalMs, sleep);
  }

  private get<T>(path: string): Promise<T> {
    return requestJson(`${this.baseUrl.replace(/\/$/, '')}${path}`, { headers: { accept: 'application/json' } }, { fetchFn: this.fetchFn, gate: this.gate, ...(this.sleep ? { sleep: this.sleep } : {}) }) as Promise<T>;
  }

  async charactersOfAnime(title: string): Promise<ExternalCharacter[]> {
    const search = await this.get<JikanAnimeSearch>(`/anime?q=${encodeURIComponent(title)}&limit=1&order_by=members&sort=desc`);
    const malId = search.data?.[0]?.mal_id;
    if (!malId) return [];
    const list = await this.get<JikanCharacters>(`/anime/${malId}/characters`);
    const out: ExternalCharacter[] = [];
    for (const entry of list.data ?? []) if (entry.character) out.push(JikanProvider.normalize(entry));
    return out;
  }

  static normalize(entry: JikanCharacterEntry): ExternalCharacter {
    const c = entry.character as NonNullable<JikanCharacterEntry['character']>;
    const raw = (c.name ?? '').trim();
    // O Jikan devolve "Sobrenome, Nome": guardamos as duas ordens.
    const flipped = raw.includes(',') ? raw.split(',').map((p) => p.trim()).reverse().join(' ') : raw;
    return {
      source: 'JIKAN',
      externalId: c.mal_id,
      names: [...new Set([flipped, raw.replace(',', '')].filter((n) => n.length > 0))],
      imageUrl: c.images?.webp?.image_url ?? c.images?.jpg?.image_url ?? null,
      favourites: entry.favorites ?? 0,
    };
  }
}
