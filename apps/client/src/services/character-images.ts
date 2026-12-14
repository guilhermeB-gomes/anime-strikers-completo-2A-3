import { useEffect, useState } from 'react';

/**
 * Imagens de personagens: arquivos em `public/characters/<id-do-personagem>.<ext>` + `manifest.json`
 * (gerado por `npm run images:manifest`). Sem imagem, a carta usa o avatar SVG original como reserva.
 * As imagens são servidas pela mesma origem do jogo; nunca apontamos para sites de terceiros.
 */
export const IMAGE_EXTENSIONS = ['webp', 'avif', 'png', 'jpg', 'jpeg', 'svg'] as const;
const SAFE_FILE = /^[a-z0-9][a-z0-9-]*\.(webp|avif|png|jpe?g|svg)$/;

export type ImageManifest = Record<string, string>;

export interface ManifestReport {
  manifest: ImageManifest;
  /** Ids de personagens que ainda não têm imagem. */
  missing: string[];
  /** Arquivos da pasta que não correspondem a nenhum personagem. */
  unknown: string[];
}

/** Casa arquivos da pasta com ids de personagens. Prefere webp > avif > png > jpg > svg quando há mais de um. */
export function buildImageManifest(ids: readonly string[], files: readonly string[]): ManifestReport {
  const idSet = new Set(ids);
  const best = new Map<string, string>();
  const unknown: string[] = [];
  for (const file of files) {
    const lower = file.toLowerCase();
    if (lower === 'manifest.json' || lower === '.gitkeep' || lower.startsWith('readme')) continue;
    const match = /^(.*)\.(webp|avif|png|jpe?g|svg)$/.exec(lower);
    const id = match?.[1];
    if (!match || !id || !idSet.has(id)) {
      unknown.push(file);
      continue;
    }
    const rank = (name: string) => IMAGE_EXTENSIONS.indexOf((name.split('.').pop() ?? '') as (typeof IMAGE_EXTENSIONS)[number]);
    const current = best.get(id);
    if (!current || rank(lower) < rank(current)) best.set(id, lower);
  }
  const manifest: ImageManifest = {};
  for (const id of ids) {
    const file = best.get(id);
    if (file) manifest[id] = file;
  }
  return { manifest, missing: ids.filter((id) => !(id in manifest)), unknown };
}

/** Aceita só `{ id: "arquivo.ext" }` com nomes seguros (sem caminhos, sem URLs externas). */
export function sanitizeManifest(raw: unknown): ImageManifest {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const out: ImageManifest = {};
  for (const [id, file] of Object.entries(raw)) {
    if (typeof file === 'string' && SAFE_FILE.test(file)) out[id] = file;
  }
  return out;
}

let cache: ImageManifest | null = null;
let pending: Promise<ImageManifest> | null = null;
let apiEnabled: boolean | null = null;
let statusPending: Promise<boolean> | null = null;
const broken = new Set<string>();

/** O servidor informa se a integração com AniList/Jikan está ligada (`CATALOG_PROVIDER`). */
function loadApiStatus(): Promise<boolean> {
  statusPending ??= fetch('/api/characters/status')
    .then((res) => (res.ok ? (res.json() as Promise<{ enabled?: unknown }>) : { enabled: false }))
    .then((s) => (apiEnabled = s.enabled === true))
    .catch(() => (apiEnabled = false));
  return statusPending;
}

/** Lembra que a imagem deste personagem falhou, para não pedir de novo a cada carta. */
export function markImageBroken(id: string): void {
  broken.add(id);
}

function loadManifest(): Promise<ImageManifest> {
  pending ??= fetch('/characters/manifest.json', { cache: 'no-cache' })
    .then((res) => (res.ok ? (res.json() as Promise<unknown>) : {}))
    .then(sanitizeManifest)
    .catch(() => ({}))
    .then((m) => (cache = m));
  return pending;
}

/** URL da imagem do personagem, ou null quando não há (a carta usa o SVG). */
export function useCharacterImage(id: string): string | null {
  const [manifest, setManifest] = useState<ImageManifest | null>(cache);
  const [api, setApi] = useState<boolean | null>(apiEnabled);
  useEffect(() => {
    let alive = true;
    void loadManifest().then((m) => alive && setManifest(m));
    void loadApiStatus().then((e) => alive && setApi(e));
    return () => {
      alive = false;
    };
  }, []);
  if (broken.has(id)) return null;
  const file = manifest?.[id];
  if (file) return `/characters/${file}`; // 1º: arquivo local que você colocou em public/characters
  return api ? `/api/characters/${encodeURIComponent(id)}/image` : null; // 2º: imagem do servidor (AniList/Jikan)
}
