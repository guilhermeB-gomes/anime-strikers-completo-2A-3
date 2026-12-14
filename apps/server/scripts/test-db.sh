#!/usr/bin/env bash
# Roda os testes de integração com PostgreSQL REAL: sobe um Postgres embutido (sem Docker),
# aplica TODAS as migrations SQL em ordem, executa o vitest com TEST_DATABASE_URL e desliga o banco.
# Com Docker/PostgreSQL próprio: defina TEST_DATABASE_URL e rode `npx vitest run test/prisma-repository.test.ts`.
set -euo pipefail
cd "$(dirname "$0")/.."
export PRISMA_SCHEMA_ENGINE_BINARY="${PRISMA_SCHEMA_ENGINE_BINARY:-/bin/true}"
URL="$(scripts/embedded-postgres.sh start)"
trap 'scripts/embedded-postgres.sh stop || true' EXIT
first=1
for f in prisma/migrations/*/migration.sql; do
  if [ "$first" = 1 ]; then DATABASE_URL="$URL" node scripts/apply-sql.mjs "$f" --reset; first=0; else DATABASE_URL="$URL" node scripts/apply-sql.mjs "$f"; fi
done
TEST_DATABASE_URL="$URL" npx vitest run test/prisma-repository.test.ts "$@"
