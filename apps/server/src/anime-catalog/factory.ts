import { AniListProvider } from './anilist';
import { JikanProvider } from './jikan';
import type { CharacterProvider, FetchLike } from './types';

export function createProvider(cfg: { provider: 'off' | 'anilist' | 'jikan'; anilistUrl: string; jikanBaseUrl: string }, fetchFn: FetchLike): CharacterProvider | null {
  if (cfg.provider === 'anilist') return new AniListProvider(fetchFn, cfg.anilistUrl);
  if (cfg.provider === 'jikan') return new JikanProvider(fetchFn, cfg.jikanBaseUrl);
  return null;
}
