import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CatalogService, MAX_IMAGE_BYTES } from '../src/anime-catalog/catalog-service';
import { AniListProvider } from '../src/anime-catalog/anilist';
import { JikanProvider } from '../src/anime-catalog/jikan';
import { nameScore, nameTokens } from '../src/anime-catalog/names';
import type { CharacterProvider, ExternalCharacter, FetchLike } from '../src/anime-catalog/types';
import { createApp } from '../src/app';
import { loadConfig } from '../src/config';
import { MemoryRepository } from '../src/repositories/memory';

const json = (body: unknown, init: ResponseInit = {}) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' }, ...init });
const noSleep = async () => undefined;
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

const ext = (externalId: number, names: string[], favourites = 0, imageUrl: string | null = `https://s4.anilist.co/img/${externalId}.png`): ExternalCharacter => ({ source: 'ANILIST', externalId, names, imageUrl, favourites });

describe('casamento de nomes', () => {
  it('ignora ordem, acentos e pontuação; aceita nome parcial e variação de romanização', () => {
    expect(nameTokens('Gojō, Satoru!')).toEqual(['gojo', 'satoru']);
    expect(nameScore('Naruto Uzumaki', 'Uzumaki Naruto')).toBe(1);
    expect(nameScore('Endou Mamoru', 'Mamoru Endou')).toBe(1);
    expect(nameScore('Goku', 'Son Goku')).toBe(0.9);
    expect(nameScore('Satoru Gojo', 'Satoru Gojou')).toBe(1);
    expect(nameScore('Yuuto Kidou', 'Yuto Kidou')).toBe(1);
  });
  it('não confunde personagens diferentes da mesma família', () => {
    expect(nameScore('Sasuke Uchiha', 'Itachi Uchiha')).toBeLessThan(0.8);
    expect(nameScore('Son Goku', 'Son Gohan')).toBeLessThan(0.8);
    expect(nameScore('Nami', 'Nico Robin')).toBe(0);
    expect(nameScore('', 'Nami')).toBe(0);
  });
});

describe('AniList (GraphQL)', () => {
  const node = (id: number, full: string, native = 'ナルト') => ({ id, name: { full, native, alternative: ['Apelido'] }, image: { large: `https://s4.anilist.co/c/${id}.png`, medium: 'm' }, favourites: id * 10 });

  it('faz POST GraphQL com busca e página, lê todas as páginas e normaliza', async () => {
    const calls: { url: string; body: { query: string; variables: { search: string; page: number } } }[] = [];
    const fetchFn: FetchLike = async (url, init) => {
      const body = JSON.parse(String(init?.body)) as (typeof calls)[number]['body'];
      calls.push({ url, body });
      const page = body.variables.page;
      return json({ data: { Media: { characters: { pageInfo: { hasNextPage: page === 1 }, nodes: page === 1 ? [node(1, 'Naruto Uzumaki'), null] : [node(2, 'Sasuke Uchiha')] } } } });
    };
    const out = await new AniListProvider(fetchFn, 'https://graphql.anilist.co', noSleep, 4, 0).charactersOfAnime('Naruto');
    expect(calls.map((c) => c.body.variables)).toEqual([{ search: 'Naruto', page: 1 }, { search: 'Naruto', page: 2 }]);
    expect(calls[0]?.url).toBe('https://graphql.anilist.co');
    expect(calls[0]?.body.query).toContain('Media(search: $search, type: ANIME)');
    expect(out).toEqual([
      { source: 'ANILIST', externalId: 1, names: ['Naruto Uzumaki', 'ナルト', 'Apelido'], imageUrl: 'https://s4.anilist.co/c/1.png', favourites: 10 },
      { source: 'ANILIST', externalId: 2, names: ['Sasuke Uchiha', 'ナルト', 'Apelido'], imageUrl: 'https://s4.anilist.co/c/2.png', favourites: 20 },
    ]);
  });

  it('repete em 429 respeitando Retry-After, e falha com erro claro depois de esgotar as tentativas', async () => {
    const sleeps: number[] = [];
    let n = 0;
    const ok = json({ data: { Media: { characters: { pageInfo: { hasNextPage: false }, nodes: [node(1, 'Naruto Uzumaki')] } } } });
    const flaky: FetchLike = async () => (n++ < 2 ? new Response('slow down', { status: 429, headers: { 'retry-after': '2' } }) : ok.clone());
    const p = new AniListProvider(flaky, undefined, async (ms) => void sleeps.push(ms), 1, 0);
    expect(await p.charactersOfAnime('Naruto')).toHaveLength(1);
    expect(sleeps).toEqual([2000, 2000]);

    const dead = new AniListProvider(async () => new Response('x', { status: 500 }), undefined, noSleep, 1, 0);
    await expect(dead.charactersOfAnime('Naruto')).rejects.toThrow(/HTTP 500/);
    const bad = new AniListProvider(async () => new Response('x', { status: 400 }), undefined, noSleep, 1, 0);
    await expect(bad.charactersOfAnime('Naruto')).rejects.toThrow(/HTTP 400/);
  });

  it('erro GraphQL sem dados vira ProviderError', async () => {
    const p = new AniListProvider(async () => json({ errors: [{ message: 'Not Found.' }], data: { Media: null } }), undefined, noSleep, 1, 0);
    await expect(p.charactersOfAnime('???')).rejects.toThrow(/Not Found/);
  });
});

describe('Jikan (REST)', () => {
  it('busca o anime e depois os personagens, invertendo "Sobrenome, Nome" e preferindo webp', async () => {
    const urls: string[] = [];
    const fetchFn: FetchLike = async (url) => {
      urls.push(url);
      if (url.includes('/anime?q=')) return json({ data: [{ mal_id: 20 }] });
      return json({ data: [{ character: { mal_id: 17, name: 'Uzumaki, Naruto', images: { jpg: { image_url: 'https://cdn.myanimelist.net/a.jpg' }, webp: { image_url: 'https://cdn.myanimelist.net/a.webp' } } }, favorites: 99 }, { character: { mal_id: 5, name: 'Gaara' } }] });
    };
    const out = await new JikanProvider(fetchFn, 'https://api.jikan.moe/v4/', noSleep, 0).charactersOfAnime('Naruto Shippuuden');
    expect(urls[0]).toBe('https://api.jikan.moe/v4/anime?q=Naruto%20Shippuuden&limit=1&order_by=members&sort=desc');
    expect(urls[1]).toBe('https://api.jikan.moe/v4/anime/20/characters');
    expect(out[0]).toEqual({ source: 'JIKAN', externalId: 17, names: ['Naruto Uzumaki', 'Uzumaki Naruto'], imageUrl: 'https://cdn.myanimelist.net/a.webp', favourites: 99 });
    expect(out[1]).toMatchObject({ externalId: 5, names: ['Gaara'], imageUrl: null });
  });
  it('anime inexistente devolve lista vazia', async () => {
    const p = new JikanProvider(async () => json({ data: [] }), undefined, noSleep, 0);
    expect(await p.charactersOfAnime('xyz')).toEqual([]);
  });
});

describe('CatalogService', () => {
  const dirs: string[] = [];
  const tmp = () => {
    const d = mkdtempSync(join(tmpdir(), 'strikers-img-'));
    dirs.push(d);
    return d;
  };
  afterEach(() => vi.restoreAllMocks());

  const NARUTO_POOL = [
    ext(1, ['Naruto Uzumaki', 'ナルト'], 500),
    ext(2, ['Sasuke Uchiha'], 400),
    ext(3, ['Gaara'], 300),
    ext(4, ['Itachi Uchiha'], 900),
    ext(5, ['Kakashi Hatake'], 350),
    ext(6, ['Rock Lee'], 100),
    ext(7, ['Maito Gai'], 90),
    ext(8, ['Chouji Akimichi'], 50),
  ];
  const provider = (pool: ExternalCharacter[]): CharacterProvider & { calls: number } => ({
    source: 'ANILIST',
    calls: 0,
    async charactersOfAnime() {
      this.calls++;
      return pool;
    },
  });
  const make = (p: CharacterProvider | null, fetchFn: FetchLike = async () => new Response('', { status: 404 }), cacheDir = tmp()) => {
    const repo = new MemoryRepository();
    return { repo, cacheDir, service: new CatalogService({ provider: p, cache: repo, fetchFn, cacheDir }) };
  };

  it('vincula personagens do catálogo aos da API (inclusive aliases), sem confundir parentes, e grava no cache', async () => {
    const p = provider(NARUTO_POOL);
    const { service, repo } = make(p);
    const report = await service.resolveAnime('naruto');
    expect(report.matched.sort()).toEqual(['naruto-choji-akimichi', 'naruto-gaara', 'naruto-kakashi-hatake', 'naruto-might-guy', 'naruto-naruto-uzumaki', 'naruto-rock-lee', 'naruto-sasuke-uchiha']);
    expect(report.notFound).toEqual(['naruto-shikamaru-nara']);
    expect(await repo.getExternalLink('naruto-sasuke-uchiha')).toMatchObject({ source: 'ANILIST', externalId: 2, status: 'MATCHED', imageUrl: 'https://s4.anilist.co/img/2.png' });
    expect(await repo.getExternalLink('naruto-shikamaru-nara')).toMatchObject({ status: 'NOT_FOUND', imageUrl: null });
    expect(p.calls).toBe(2); // Naruto + Naruto Shippuuden
  });

  it('usa o cache na segunda vez, refaz com force, e compartilha consultas simultâneas', async () => {
    const p = provider(NARUTO_POOL);
    const { service } = make(p);
    await Promise.all([service.resolveAnime('naruto'), service.resolveAnime('naruto')]);
    expect(p.calls).toBe(2);
    await service.resolveAnime('naruto');
    expect(p.calls).toBe(2);
    await service.resolveAnime('naruto', true);
    expect(p.calls).toBe(4);
  });

  it('refaz vínculos vencidos (não encontrados > 7 dias; encontrados > 30 dias)', async () => {
    const p = provider(NARUTO_POOL);
    let now = 1_700_000_000_000;
    const repo = new MemoryRepository();
    const service = new CatalogService({ provider: p, cache: repo, fetchFn: async () => new Response('', { status: 404 }), cacheDir: tmp(), now: () => now });
    await service.resolveAnime('naruto');
    now += 8 * 24 * 3600 * 1000;
    await service.resolveAnime('naruto');
    expect(p.calls).toBe(2 + 2); // o "não encontrado" venceu, então reconsulta
  });

  it('com dois candidatos igualmente bons escolhe o mais popular', async () => {
    const { service, repo } = make(provider([ext(10, ['Gaara'], 5), ext(11, ['Gaara'], 500)]));
    await service.resolveAnime('naruto');
    expect((await repo.getExternalLink('naruto-gaara'))?.externalId).toBe(11);
  });

  it('falha da API não grava "não encontrado": tenta de novo depois e reporta o erro', async () => {
    const failing: CharacterProvider = { source: 'ANILIST', charactersOfAnime: async () => Promise.reject(new Error('HTTP 429')) };
    const { service, repo } = make(failing);
    const report = await service.resolveAnime('naruto');
    expect(report.error).toContain('429');
    expect(await repo.listExternalLinks()).toHaveLength(0);
    expect((await service.status()).pending).toBeGreaterThan(50);
  });

  it('desligado: não consulta nada, não serve imagens', async () => {
    const fetchFn = vi.fn<FetchLike>();
    const { service } = make(null, fetchFn);
    expect(service.enabled).toBe(false);
    expect(await service.resolveAnime('naruto')).toEqual({ anime: 'naruto', matched: [], notFound: [] });
    expect(await service.getImage('naruto-gaara')).toBeNull();
    expect((await service.status()).provider).toBe('off');
    expect(fetchFn).not.toHaveBeenCalled();
  });

  describe('imagens', () => {
    const png = (headers: Record<string, string> = {}) => new Response(PNG, { status: 200, headers: { 'content-type': 'image/png', ...headers } });

    it('baixa uma vez, guarda em disco e serve do disco nas próximas', async () => {
      const fetchFn = vi.fn<FetchLike>(async () => png());
      const { service, cacheDir } = make(provider(NARUTO_POOL), fetchFn);
      const first = await service.getImage('naruto-gaara');
      expect(first?.contentType).toBe('image/png');
      expect(first?.data.equals(PNG)).toBe(true);
      expect(fetchFn).toHaveBeenCalledTimes(1);
      expect(fetchFn.mock.calls[0]?.[0]).toBe('https://s4.anilist.co/img/3.png');
      expect(fetchFn.mock.calls[0]?.[1]?.redirect).toBe('error'); // não segue redirecionamentos para outros hosts
      expect(readdirSync(cacheDir)).toEqual(['naruto-gaara.png']);
      const second = await service.getImage('naruto-gaara');
      expect(second?.data.equals(PNG)).toBe(true);
      expect(fetchFn).toHaveBeenCalledTimes(1);
    });

    it('recusa host fora da lista, http, tipo errado, arquivo grande e resposta com erro', async () => {
      const cases: [string, Response | null][] = [
        ['https://evil.example/x.png', png()],
        ['http://s4.anilist.co/x.png', png()],
        ['https://s4.anilist.co/x.png', new Response('<html>', { headers: { 'content-type': 'text/html' } })],
        ['https://s4.anilist.co/x.png', png({ 'content-length': String(MAX_IMAGE_BYTES + 1) })],
        ['https://s4.anilist.co/x.png', new Response('no', { status: 404 })],
        ['https://s4.anilist.co/x.png', new Response(new Uint8Array(MAX_IMAGE_BYTES + 10), { headers: { 'content-type': 'image/png' } })],
      ];
      for (const [url, response] of cases) {
        const fetchFn = vi.fn<FetchLike>(async () => response?.clone() ?? new Response('', { status: 500 }));
        const { service } = make(provider([ext(3, ['Gaara'], 1, url)]), fetchFn);
        expect(await service.getImage('naruto-gaara'), url).toBeNull();
        if (!url.startsWith('https://s4.anilist.co')) expect(fetchFn, url).not.toHaveBeenCalled();
      }
    });

    it('id desconhecido, personagem sem vínculo ou erro de rede devolvem null', async () => {
      const { service } = make(provider(NARUTO_POOL), async () => Promise.reject(new TypeError('offline')));
      expect(await service.getImage('../../etc/passwd')).toBeNull();
      expect(await service.getImage('nao-existe')).toBeNull();
      expect(await service.getImage('naruto-shikamaru-nara')).toBeNull();
      expect(await service.getImage('naruto-gaara')).toBeNull();
    });

    it('downloadAll baixa os vinculados e lista os que falharam', async () => {
      const { service } = make(provider(NARUTO_POOL), async () => png());
      await service.resolveAnime('naruto');
      const r = await service.downloadAll();
      expect(r.downloaded).toBe(7);
      expect(r.failed).toContain('naruto-shikamaru-nara');
      expect((await service.downloadAll()).skipped).toBe(7);
    });
  });
});

describe('rotas HTTP do catálogo', () => {
  async function appWith(providerName: 'off' | 'anilist') {
    const dir = mkdtempSync(join(tmpdir(), 'strikers-http-'));
    const fetchFn: FetchLike = async (url, init) => {
      if (url === 'https://graphql.anilist.co') {
        void init;
        return json({ data: { Media: { characters: { pageInfo: { hasNextPage: false }, nodes: [{ id: 3, name: { full: 'Gaara' }, image: { large: 'https://s4.anilist.co/g.png' }, favourites: 1 }] } } } });
      }
      return new Response(PNG, { headers: { 'content-type': 'image/png' } });
    };
    const app = createApp({
      config: loadConfig({ NODE_ENV: 'test', SESSION_SECRET: 'test-secret-with-more-than-16-chars', CATALOG_PROVIDER: providerName, CATALOG_CACHE_DIR: dir }),
      repo: new MemoryRepository(),
      fetchFn,
    });
    await new Promise<void>((resolve) => app.httpServer.listen(0, resolve));
    const addr = app.httpServer.address();
    return { app, base: `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}` };
  }

  it('serve a imagem pelo próprio servidor (mesma origem), com cache e sem sniffing', async () => {
    const { app, base } = await appWith('anilist');
    const res = await fetch(`${base}/api/characters/naruto-gaara/image`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('image/png');
    expect(res.headers.get('cache-control')).toContain('max-age=86400');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(Buffer.from(await res.arrayBuffer()).equals(PNG)).toBe(true);
    const status = (await (await fetch(`${base}/api/characters/status`)).json()) as { provider: string; enabled: boolean; matched: number };
    expect(status).toMatchObject({ provider: 'ANILIST', enabled: true, matched: 1 });
    expect((await fetch(`${base}/api/characters/naruto-shikamaru-nara/image`)).status).toBe(404);
    expect((await fetch(`${base}/api/characters/nao-existe/image`)).status).toBe(404);
    expect((await fetch(`${base}/api/characters/..%2F..%2Fetc%2Fpasswd/image`)).status).toBe(404);
    await app.close();
  });

  it('com o provedor desligado (padrão) o status informa e a imagem responde 404', async () => {
    const { app, base } = await appWith('off');
    expect(await (await fetch(`${base}/api/characters/status`)).json()).toMatchObject({ provider: 'off', enabled: false });
    expect((await fetch(`${base}/api/characters/naruto-gaara/image`)).status).toBe(404);
    await app.close();
  });
});
