import { RateGate, requestJson, type Sleep } from './http';
import type { CharacterProvider, ExternalCharacter, FetchLike } from './types';
import { ProviderError } from './types';

const QUERY = `
query ($search: String, $page: Int) {
  Media(search: $search, type: ANIME) {
    id
    title { romaji english }
    characters(page: $page, perPage: 25, sort: [FAVOURITES_DESC]) {
      pageInfo { hasNextPage currentPage }
      nodes {
        id
        name { full native alternative }
        image { large medium }
        favourites
      }
    }
  }
}`;

interface AniListNode {
  id: number;
  name: { full?: string | null; native?: string | null; alternative?: (string | null)[] | null };
  image?: { large?: string | null; medium?: string | null } | null;
  favourites?: number | null;
}

interface AniListResponse {
  data?: { Media?: { characters?: { pageInfo?: { hasNextPage?: boolean }; nodes?: (AniListNode | null)[] } | null } | null };
  errors?: { message: string }[];
}

/** AniList (GraphQL público, ~90 req/min). Docs: https://github.com/AniList/docs */
export class AniListProvider implements CharacterProvider {
  readonly source = 'ANILIST' as const;
  private readonly gate: RateGate;

  constructor(
    private readonly fetchFn: FetchLike,
    private readonly url = 'https://graphql.anilist.co',
    private readonly sleep?: Sleep,
    private readonly maxPages = 4,
    minIntervalMs = 800,
  ) {
    this.gate = new RateGate(minIntervalMs, sleep);
  }

  async charactersOfAnime(title: string): Promise<ExternalCharacter[]> {
    const out: ExternalCharacter[] = [];
    for (let page = 1; page <= this.maxPages; page++) {
      const body = (await requestJson(
        this.url,
        { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ query: QUERY, variables: { search: title, page } }) },
        { fetchFn: this.fetchFn, gate: this.gate, ...(this.sleep ? { sleep: this.sleep } : {}) },
      )) as AniListResponse;
      if (body.errors?.length && !body.data?.Media) throw new ProviderError(`AniList: ${body.errors[0]?.message ?? 'erro'}`);
      const chars = body.data?.Media?.characters;
      for (const n of chars?.nodes ?? []) if (n) out.push(AniListProvider.normalize(n));
      if (!chars?.pageInfo?.hasNextPage) break;
    }
    return out;
  }

  static normalize(n: AniListNode): ExternalCharacter {
    const names = [n.name.full, n.name.native, ...(n.name.alternative ?? [])].filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
    return { source: 'ANILIST', externalId: n.id, names, imageUrl: n.image?.large ?? n.image?.medium ?? null, favourites: n.favourites ?? 0 };
  }
}
