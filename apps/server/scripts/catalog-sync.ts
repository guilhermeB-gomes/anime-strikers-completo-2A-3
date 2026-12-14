/**
 * Vincula os personagens do jogo aos de AniList/Jikan e (opcional) baixa as imagens para o cache do servidor.
 * Precisa de internet. Uso:
 *   CATALOG_PROVIDER=anilist npm run catalog:sync                  # só vincula (grava no banco/memória)
 *   CATALOG_PROVIDER=anilist npm run catalog:sync -- --download    # vincula e baixa as imagens
 *   ... -- --force                                                  # ignora o cache e consulta de novo
 */
import { CatalogService } from '../src/anime-catalog/catalog-service';
import { createProvider } from '../src/anime-catalog/factory';
import { loadConfig } from '../src/config';
import { loadDotEnv } from '../src/load-env';
import { MemoryRepository } from '../src/repositories/memory';
import type { GameRepository } from '../src/repositories/types';

loadDotEnv();
const config = loadConfig();
const args = new Set(process.argv.slice(2));

async function main(): Promise<void> {
  if (config.catalog.provider === 'off') {
    console.error('Defina CATALOG_PROVIDER=anilist (ou jikan) para sincronizar. Exemplo:\n  CATALOG_PROVIDER=anilist npm run catalog:sync -- --download');
    process.exitCode = 1;
    return;
  }
  let repo: GameRepository = new MemoryRepository();
  if (config.databaseUrl) {
    const { createPrismaRepository } = await import('../src/repositories/prisma');
    repo = await createPrismaRepository(config.databaseUrl);
    console.log('Cache: PostgreSQL');
  } else {
    console.log('Cache: memória (sem DATABASE_URL: os vínculos não ficam salvos; as imagens baixadas ficam em disco).');
  }
  const provider = createProvider(config.catalog, fetch);
  const service = new CatalogService({ provider, cache: repo, fetchFn: fetch, cacheDir: config.catalog.cacheDir });

  console.log(`Provedor: ${provider?.source}. Consultando os universos (respeitando os limites de taxa, pode levar alguns minutos)...`);
  for (const r of await service.resolveAll(args.has('--force'))) {
    console.log(`\n${r.anime}: ${r.matched.length} vinculados, ${r.notFound.length} sem vínculo${r.error ? ` — ERRO: ${r.error}` : ''}`);
    for (const id of r.notFound) console.log(`   - ${id}  (confira o nome ou acrescente um alias em src/anime-catalog/sources.ts)`);
  }
  if (args.has('--download')) {
    const d = await service.downloadAll();
    console.log(`\nImagens: ${d.downloaded} baixadas, ${d.skipped} já estavam em ${config.catalog.cacheDir}, ${d.failed.length} sem imagem.`);
  }
  const s = await service.status();
  console.log(`\nResumo: ${s.matched}/${s.total} vinculados, ${s.notFound} não encontrados, ${s.pending} pendentes.`);
  await repo.close();
}

main().catch((error: unknown) => {
  console.error('Falha na sincronização:', error);
  process.exitCode = 1;
});
