# Relatório de montagem e validação — ANIME STRIKERS completo (Marco 2A-3)

Este relatório diz **o que foi montado, o que foi testado e o que NÃO foi testado**. Não declara o projeto "totalmente validado": há pendências (seção 4), principalmente a execução em **Windows real** e o `prisma migrate deploy`.

## 1. Como o pacote foi montado

Base: projeto original do Marco 1 (162 arquivos). Sobre ele, em ordem, as 3 entregas incrementais (7, 28 e 45 arquivos; nenhuma remove arquivos).

| Verificação da montagem | Resultado |
|---|---|
| Patches 2A-1 e 2A-2 aplicados em sequência sobre o Marco 1 (`git apply`) | ✅ limpos |
| Patch 2A-3 (parte de texto) + imagens do `files/` | ✅ limpo |
| Sobreposição direta dos `files/` das 3 entregas × aplicação dos patches | ✅ idênticas |
| Resultado × cópia de trabalho em que o 2A-3 foi desenvolvido | ✅ idênticas (0 diferenças) |
| ZIPs de origem (Marco 1, 2A-1, 2A-2, 2A-3) | ✅ não foram alterados (SHA-256 conferido antes e depois) |

**Achado:** o `marco-2A-3.patch` entregue antes **não aplica por inteiro** porque os 21 arquivos PNG (capturas de tela) foram gerados sem dados binários. Os arquivos em `files/` do 2A-3 estão completos; este pacote usa os arquivos, não o patch. Não afeta o código.

## 2. Alterações feitas na montagem (além das 3 entregas)

| Arquivo | Alteração | Motivo |
|---|---|---|
| `.env.example` | `DATABASE_URL` agora vem **comentada** | Copiar o exemplo e rodar sem PostgreSQL fazia o servidor **não subir**. Agora o primeiro uso funciona em memória; para PostgreSQL basta descomentar |
| `README.md` | 3 linhas sobre o `.env` e uma nota de que a tabela de resultados é do Marco 1 | Coerência com a mudança acima |
| `COMO_EXECUTAR_NO_WINDOWS.md` | **Novo** | Pedido do usuário |
| `docs/RELATORIO_VALIDACAO_2A-3.md`, `docs/PROJECT_STATUS.md` | Novo / atualizado | Registro |
| `apps/server/scripts/*.sh` | Bit de execução gravado | Os `.sh` vinham sem permissão de execução e `npm run test:db` falhava com "Permission denied" (Linux/macOS/Git Bash) |
| `apps/server/src/services/views.ts` | `teamSizeTie` só lista os tamanhos empatados **enquanto o líder não decidiu** | **Defeito dos Marcos 2A-2/2A-3:** depois do desempate a sala continuava exibindo "empate". Teste novo cobre |
| `apps/server/test/team-size.test.ts` | +1 asserção (empate resolvido) | Cobre o defeito acima |
| `apps/server/test/prisma-repository.test.ts` | Expectativas 100 M → 86 M e **2 testes novos** (tamanho/voto/regras persistidos; sala do Marco 1 restaurada como `LEGACY` com migração da escalação) | Esse arquivo não podia ser executado antes; ao executá-lo, 2 testes falhavam só por expectativa desatualizada |
| `apps/client/e2e/flows.spec.ts` | `textContent()` imediato → `toHaveText` com repetição automática | Corrida do próprio teste (a tela do anfitrião atualiza milissegundos depois); falhou 1 vez em 5 execuções |

Nenhuma funcionalidade foi removida. O Combate, o Marco 2B (leilão) e o Marco 3 **não** foram iniciados.

## 3. Verificações executadas (a partir do ZIP extraído em pasta nova, `npm ci`, sem os ZIPs incrementais)

Ambiente: Linux, Node 22, sem acesso a `binaries.prisma.sh`.

| Verificação | Resultado |
|---|---|
| `npm run lint` | ✅ sem erros |
| `npm run typecheck` (shared, cliente, servidor — este com o **cliente Prisma real** gerado) | ✅ sem erros |
| `npm test` — shared | ✅ 53/53 |
| `npm test` — cliente | ✅ 56/56 |
| `npm test` — servidor | ✅ 147 passando, 8 pulados (os de PostgreSQL, pulados sem `TEST_DATABASE_URL`, como projetado) |
| `npm run test:db` — **PostgreSQL 17.5 real**, migrations 0001 → 0002 → 0003 aplicadas em ordem | ✅ 8/8 |
| `npm run build` (cliente Vite + servidor esbuild) | ✅ |
| `npm run demo:multiplayer` (3 clientes Socket.IO reais, memória) | ✅ resultados idênticos nos dois clientes |
| E2E Playwright, Chromium real: Fluxo A, Fluxos B+C, responsivo (desktop, tablet, celular), tamanho de equipe (desktop 11 jogadores e celular 7) | ✅ 7/7 |
| `npm run dev` só com o `.env.example` copiado (modo em memória): cliente em 5173, proxy `/api`, servidor em 3001 | ✅ |
| Modo em memória **sem** cliente Prisma gerado (`npm run dev`) | ✅ sobe e cria convidado (por isso `npm install --ignore-scripts` serve para jogar) |

**Modo em memória:** está realmente suportado. O servidor só carrega o Prisma quando `DATABASE_URL` existe. Se ela estiver definida e o banco estiver desligado, o servidor **não sobe** (comportamento intencional, para não perder dados em silêncio).

## 4. NÃO testado / pendências (não considere validado)

1. **Windows real.** Nada foi executado em Windows. O guia usa só Node/npm, mas não houve teste de `npm install`, `npm run dev` ou do navegador em Windows.
2. **`prisma migrate deploy` (`npm run db:migrate`) nunca foi executado.** O download do `schema-engine` é bloqueado aqui. As 3 migrations (escritas à mão) foram aplicadas com o `pg` pelo `scripts/apply-sql.mjs`, não pelo Prisma. Na sua máquina rode `npm run db:migrate`; se o Prisma apontar diferenças, gere uma migration de ajuste.
3. **`prisma generate` foi executado com `PRISMA_SCHEMA_ENGINE_BINARY=/bin/true`** (o gerador não usa o engine; o `scripts/test-db.sh` do projeto já faz isso). O `postinstall` normal do `npm install` não pôde ser exercitado por falta de rede.
4. **PostgreSQL 16 / `docker compose`**: nada foi executado com Docker. Os testes usaram PostgreSQL 17.5 embutido; o `docker-compose.yml` declara a versão 16.
5. **Modo produção** (`NODE_ENV=production`) com PostgreSQL real: não executado de ponta a ponta. Os E2E rodaram com `NODE_ENV=test` e servidor em memória.
6. **Navegadores:** só Chromium. Firefox e WebKit não foram testados. O tablet foi coberto só pelos testes de rolagem, sem inspeção visual.
7. **E2E em Windows** e `npm run test:db` em Windows (exige `bash`: Git Bash ou WSL) não foram executados.
8. **AniList/Jikan** contra as APIs reais: nunca executado (integração testada só com respostas simuladas).
9. **Servir na rede local** (amigos em outros computadores): não testado.

## 5. Limitações conhecidas do jogo (inalteradas)

- Reservas ainda não entram em campo (Marco 3).
- Se nenhum personagem livre couber no orçamento de um time incompleto, o fallback de agentes livres não contrata e o servidor registra erro.
- Escassez de posições no catálogo (20 ATA, 15 MEI, 14 ZAG, 8 que listam GOL).
- Pendentes por decisão: Marco 2B (leilão), 2C (escudos, mercado, overall oculto), Marco 3 (táticas e partida animada) e Combate.

## 6. Comandos para validar na sua máquina (Windows)

```powershell
npm install
Copy-Item .env.example .env
npm run lint ; npm run typecheck ; npm test ; npm run build
npm run dev                      # abra http://localhost:5173

# PostgreSQL (opcional): descomente DATABASE_URL no .env
docker compose up -d
npm run db:migrate
npm run dev
```
Teste manual de persistência: crie uma sala, vote em 7, inicie o leilão, reinicie o servidor e confirme tamanho, orçamento de 114 M e votos.
