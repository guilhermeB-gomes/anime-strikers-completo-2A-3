import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CHARACTERS, findCharacter, type Character } from '@strikers/shared';
import { logger } from '../logger';
import type { CatalogCache, ExternalLinkRecord } from '../repositories/types';
import { bestScore } from './names';
import { ANIME_SOURCES, NAME_ALIASES } from './sources';
import type { CharacterProvider, ExternalCharacter, FetchLike } from './types';

/** Só baixamos imagens destes hosts, por HTTPS. */
export const IMAGE_HOSTS = ['s4.anilist.co', 's3.anilist.co', 'cdn.myanimelist.net', 'img.anili.st'] as const;
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const CONTENT_TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const MATCH_THRESHOLD = 0.8;
const DAY = 24 * 60 * 60 * 1000;

export interface CatalogStatus {
  provider: 'ANILIST' | 'JIKAN' | 'off';
  enabled: boolean;
  total: number;
  matched: number;
  notFound: number;
  pending: number;
}

export interface SyncReport {
  anime: string;
  matched: string[];
  notFound: string[];
  error?: string;
}

export interface ServedImage {
  contentType: string;
  data: Buffer;
}

interface Deps {
  provider: CharacterProvider | null;
  cache: CatalogCache;
  fetchFn: FetchLike;
  /** Pasta onde as imagens baixadas ficam guardadas (cache em disco). */
  cacheDir: string;
  now?: () => number;
}

/**
 * Liga o catálogo do jogo a AniList/Jikan. Tudo acontece NO SERVIDOR: consulta, normalização, cache em banco e
 * cache de imagens em disco. O navegador só fala com `/api/characters/:id/image` (mesma origem).
 */
export class CatalogService {
  private readonly inflight = new Map<string, Promise<SyncReport>>();
  private readonly now: () => number;

  constructor(private readonly deps: Deps) {
    this.now = deps.now ?? Date.now;
  }

  get enabled(): boolean {
    return this.deps.provider !== null;
  }

  private isStale(link: ExternalLinkRecord): boolean {
    const age = this.now() - link.fetchedAt;
    return link.status === 'MATCHED' ? age > 30 * DAY : age > 7 * DAY;
  }

  /** Resolve (ou recupera do cache) os personagens de um universo. Chamadas simultâneas compartilham a mesma consulta. */
  resolveAnime(animeId: string, force = false): Promise<SyncReport> {
    const running = this.inflight.get(animeId);
    if (running) return running;
    const job = this.doResolve(animeId, force).finally(() => this.inflight.delete(animeId));
    this.inflight.set(animeId, job);
    return job;
  }

  private async doResolve(animeId: string, force: boolean): Promise<SyncReport> {
    const report: SyncReport = { anime: animeId, matched: [], notFound: [] };
    const provider = this.deps.provider;
    const internal = CHARACTERS.filter((c) => c.animeId === animeId);
    const titles = ANIME_SOURCES[animeId]?.titles;
    if (!provider || !titles) return report;

    if (!force) {
      const links = await Promise.all(internal.map((c) => this.deps.cache.getExternalLink(c.id)));
      if (links.every((l) => l && !this.isStale(l))) {
        internal.forEach((c, i) => (links[i]?.status === 'MATCHED' ? report.matched : report.notFound).push(c.id));
        return report;
      }
    }

    const pool = new Map<number, ExternalCharacter>();
    try {
      for (const title of titles) {
        for (const ext of await provider.charactersOfAnime(title)) {
          const known = pool.get(ext.externalId);
          if (!known || ext.favourites > known.favourites) pool.set(ext.externalId, ext);
        }
      }
    } catch (error) {
      // Falha de rede/limite: NÃO grava "não encontrado" (tentamos de novo depois); o jogo segue com o avatar SVG.
      report.error = error instanceof Error ? error.message : String(error);
      logger.warn(`Catálogo ${provider.source}: falha ao consultar ${animeId}: ${report.error}`);
      return report;
    }

    const candidates = [...pool.values()];
    for (const c of internal) {
      const found = this.bestMatch(c, candidates);
      const link: ExternalLinkRecord = found
        ? { characterId: c.id, source: provider.source, externalId: found.externalId, externalName: found.names[0] ?? null, imageUrl: found.imageUrl, status: 'MATCHED', fetchedAt: this.now() }
        : { characterId: c.id, source: provider.source, externalId: null, externalName: null, imageUrl: null, status: 'NOT_FOUND', fetchedAt: this.now() };
      await this.deps.cache.saveExternalLink(link);
      (found ? report.matched : report.notFound).push(c.id);
    }
    return report;
  }

  private bestMatch(character: Character, candidates: ExternalCharacter[]): ExternalCharacter | null {
    const names = [character.name, ...(NAME_ALIASES[character.id] ?? [])];
    let best: { ext: ExternalCharacter; score: number } | null = null;
    for (const ext of candidates) {
      const score = bestScore(names, ext.names);
      if (score < MATCH_THRESHOLD) continue;
      if (!best || score > best.score || (score === best.score && ext.favourites > best.ext.favourites)) best = { ext, score };
    }
    return best?.ext ?? null;
  }

  async resolveAll(force = false): Promise<SyncReport[]> {
    const reports: SyncReport[] = [];
    for (const animeId of Object.keys(ANIME_SOURCES)) reports.push(await this.resolveAnime(animeId, force));
    return reports;
  }

  async status(): Promise<CatalogStatus> {
    const links = await this.deps.cache.listExternalLinks();
    const matched = links.filter((l) => l.status === 'MATCHED').length;
    const notFound = links.filter((l) => l.status === 'NOT_FOUND').length;
    return {
      provider: this.deps.provider?.source ?? 'off',
      enabled: this.enabled,
      total: CHARACTERS.length,
      matched,
      notFound,
      pending: Math.max(0, CHARACTERS.length - matched - notFound),
    };
  }

  private fileFor(characterId: string): string {
    return join(this.deps.cacheDir, characterId);
  }

  private async readCachedFile(characterId: string): Promise<ServedImage | null> {
    try {
      const files = await readdir(this.deps.cacheDir);
      const file = files.find((f) => f.startsWith(`${characterId}.`));
      if (!file) return null;
      const ext = file.split('.').pop() ?? '';
      const type = Object.entries(CONTENT_TYPES).find(([, e]) => e === ext)?.[0];
      if (!type) return null;
      return { contentType: type, data: await readFile(join(this.deps.cacheDir, file)) };
    } catch {
      return null; // pasta ainda não existe: não há imagem em cache
    }
  }

  /** Imagem do personagem (cache em disco → download controlado). Null quando não há imagem utilizável. */
  async getImage(characterId: string): Promise<ServedImage | null> {
    if (!this.enabled || !findCharacter(characterId)) return null;
    const cached = await this.readCachedFile(characterId);
    if (cached) return cached;

    let link = await this.deps.cache.getExternalLink(characterId);
    if (!link || this.isStale(link)) {
      await this.resolveAnime(findCharacter(characterId)?.animeId ?? '');
      link = await this.deps.cache.getExternalLink(characterId);
    }
    if (!link || link.status !== 'MATCHED' || !link.imageUrl) return null;
    return this.download(characterId, link.imageUrl);
  }

  private async download(characterId: string, url: string): Promise<ServedImage | null> {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return null;
    }
    if (parsed.protocol !== 'https:' || !(IMAGE_HOSTS as readonly string[]).includes(parsed.hostname)) {
      logger.warn(`Imagem recusada (host fora da lista permitida): ${parsed.hostname}`);
      return null;
    }
    try {
      const res = await this.deps.fetchFn(parsed.toString(), { signal: AbortSignal.timeout(10_000), redirect: 'error' });
      if (!res.ok) return null;
      const type = (res.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
      const ext = CONTENT_TYPES[type];
      if (!ext) return null;
      const declared = Number(res.headers.get('content-length'));
      if (Number.isFinite(declared) && declared > MAX_IMAGE_BYTES) return null;
      const data = Buffer.from(await res.arrayBuffer());
      if (data.length === 0 || data.length > MAX_IMAGE_BYTES) return null;
      await mkdir(this.deps.cacheDir, { recursive: true });
      await writeFile(`${this.fileFor(characterId)}.${ext}`, data);
      return { contentType: type, data };
    } catch (error) {
      logger.warn(`Falha ao baixar imagem de ${characterId}: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  }

  /** Baixa e guarda no disco as imagens de todos os personagens já vinculados. */
  async downloadAll(): Promise<{ downloaded: number; skipped: number; failed: string[] }> {
    let downloaded = 0;
    let skipped = 0;
    const failed: string[] = [];
    for (const c of CHARACTERS) {
      if (await this.readCachedFile(c.id)) {
        skipped++;
        continue;
      }
      const img = await this.getImage(c.id);
      if (img) downloaded++;
      else failed.push(c.id);
    }
    return { downloaded, skipped, failed };
  }
}
