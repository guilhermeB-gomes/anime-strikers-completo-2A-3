/**
 * Lê public/characters/, casa cada arquivo com um personagem pelo NOME DO ARQUIVO (= id do personagem),
 * grava manifest.json e mostra quem ainda está sem imagem. Uso: npm run images:manifest
 */
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CHARACTERS } from '@strikers/shared';
import { buildImageManifest } from '../src/services/character-images';

const dir = resolve(import.meta.dirname, '../public/characters');
mkdirSync(dir, { recursive: true });
const files = readdirSync(dir);
const { manifest, missing, unknown } = buildImageManifest(
  CHARACTERS.map((c) => c.id),
  files,
);
writeFileSync(resolve(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);

console.log(`Imagens encontradas: ${Object.keys(manifest).length} de ${CHARACTERS.length} personagens.`);
if (unknown.length) {
  console.log('\nArquivos que NÃO correspondem a nenhum personagem (confira o nome, que deve ser igual ao id):');
  for (const f of unknown) console.log(`  - ${f}`);
}
if (missing.length) {
  console.log('\nPersonagens sem imagem (continuam com o avatar SVG):');
  for (const id of missing) console.log(`  - ${id}`);
}
