import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHARACTERS, getCharacter } from '@strikers/shared';
import { buildImageManifest, sanitizeManifest } from '../src/services/character-images';

const ids = CHARACTERS.map((c) => c.id);

describe('buildImageManifest', () => {
  it('casa arquivos com personagens pelo nome (sem diferenciar maiúsculas) e lista o que falta', () => {
    const r = buildImageManifest(ids, ['naruto-naruto-uzumaki.webp', 'Dragon-Ball-Son-Goku.PNG', 'manifest.json', '.gitkeep']);
    expect(r.manifest).toEqual({ 'naruto-naruto-uzumaki': 'naruto-naruto-uzumaki.webp', 'dragon-ball-son-goku': 'dragon-ball-son-goku.png' });
    expect(r.missing).toHaveLength(ids.length - 2);
    expect(r.missing).not.toContain('naruto-naruto-uzumaki');
    expect(r.unknown).toEqual([]);
  });

  it('prefere webp > avif > png > jpg > svg e denuncia arquivos que não casam com ninguém', () => {
    const r = buildImageManifest(ids, ['naruto-gaara.png', 'naruto-gaara.webp', 'naruto-gaara.jpg', 'goku.png', 'naruto-sasuke-uchiha.gif', 'LEIAME.txt']);
    expect(r.manifest['naruto-gaara']).toBe('naruto-gaara.webp');
    expect(r.unknown.sort()).toEqual(['LEIAME.txt', 'goku.png', 'naruto-sasuke-uchiha.gif']);
  });
});

describe('sanitizeManifest', () => {
  it('aceita só nomes de arquivo seguros: sem URLs externas, caminhos ou scripts', () => {
    const out = sanitizeManifest({
      a: 'a.webp',
      b: 'https://evil.example/x.png',
      c: '../../etc/passwd.png',
      d: 'javascript:alert(1).png',
      e: 42,
      f: 'sub/dir.png',
      g: 'ok-name.JPG',
      h: 'ok-name.jpeg',
    });
    expect(out).toEqual({ a: 'a.webp', h: 'ok-name.jpeg' });
    expect(sanitizeManifest(null)).toEqual({});
    expect(sanitizeManifest([1, 2])).toEqual({});
    expect(sanitizeManifest('x')).toEqual({});
  });
});

describe('CharacterAvatar com imagens', () => {
  const naruto = getCharacter('naruto-naruto-uzumaki');
  const goku = getCharacter('dragon-ball-son-goku');

  beforeEach(() => vi.resetModules());
  afterEach(() => vi.unstubAllGlobals());

  const mount = async () => {
    const { CharacterAvatar } = await import('../src/components/CharacterAvatar');
    return CharacterAvatar;
  };

  it('usa a imagem do manifesto quando existe e mantém o SVG para quem não tem', async () => {
    const fetchMock = vi.fn(async (url: string) => ({ ok: true, json: async () => (url.endsWith('/status') ? { enabled: false } : { [naruto.id]: `${naruto.id}.webp` }) }));
    vi.stubGlobal('fetch', fetchMock);
    const CharacterAvatar = await mount();
    const { container } = render(
      <>
        <CharacterAvatar character={naruto} />
        <CharacterAvatar character={goku} />
      </>,
    );
    await waitFor(() => expect(container.querySelector('img')).not.toBeNull());
    const img = container.querySelector('img');
    expect(img).toHaveAttribute('src', `/characters/${naruto.id}.webp`);
    expect(img).toHaveAttribute('alt', 'Ilustração de Naruto Uzumaki');
    expect(screen.getByRole('img', { name: 'Ilustração de Son Goku' }).tagName.toLowerCase()).toBe('svg');
    expect(fetchMock.mock.calls.map((c) => c[0]).sort()).toEqual(['/api/characters/status', '/characters/manifest.json']); // cada um é baixado uma vez só
  });

  it('volta para o avatar SVG se o arquivo da imagem falhar ao carregar', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ [naruto.id]: `${naruto.id}.png` }) }));
    const CharacterAvatar = await mount();
    const { container } = render(<CharacterAvatar character={naruto} />);
    const img = await waitFor(() => {
      const el = container.querySelector('img');
      expect(el).not.toBeNull();
      return el as HTMLImageElement;
    });
    img.dispatchEvent(new Event('error'));
    await waitFor(() => expect(container.querySelector('img')).toBeNull());
    expect(screen.getByRole('img', { name: 'Ilustração de Naruto Uzumaki' }).tagName.toLowerCase()).toBe('svg');
  });

  it('com a integração AniList/Jikan ligada no servidor, usa o proxy do servidor para quem não tem arquivo local', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => ({ ok: true, json: async () => (url.endsWith('/status') ? { enabled: true } : { [naruto.id]: `${naruto.id}.webp` }) })),
    );
    const CharacterAvatar = await mount();
    const { container } = render(
      <>
        <CharacterAvatar character={naruto} />
        <CharacterAvatar character={goku} />
      </>,
    );
    await waitFor(() => expect(container.querySelectorAll('img')).toHaveLength(2));
    const srcs = [...container.querySelectorAll('img')].map((i) => i.getAttribute('src'));
    expect(srcs).toEqual([`/characters/${naruto.id}.webp`, `/api/characters/${goku.id}/image`]); // 1º arquivo local, 2º proxy
  });

  it('se o proxy responder 404/erro, a carta cai para o SVG e não pede a imagem de novo', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ok: true, json: async () => (url.endsWith('/status') ? { enabled: true } : {}) })));
    const CharacterAvatar = await mount();
    const first = render(<CharacterAvatar character={goku} />);
    const img = await waitFor(() => {
      const el = first.container.querySelector('img');
      expect(el).not.toBeNull();
      return el as HTMLImageElement;
    });
    img.dispatchEvent(new Event('error'));
    await waitFor(() => expect(first.container.querySelector('img')).toBeNull());
    const second = render(<CharacterAvatar character={goku} />); // outra carta do mesmo personagem
    await new Promise((r) => setTimeout(r, 20));
    expect(second.container.querySelector('img')).toBeNull();
    expect(second.container.querySelector('svg')).not.toBeNull();
  });

  it('sem manifesto (404 ou erro de rede) tudo continua em SVG', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    const CharacterAvatar = await mount();
    const { container } = render(<CharacterAvatar character={goku} />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('svg')).not.toBeNull();
  });
});
