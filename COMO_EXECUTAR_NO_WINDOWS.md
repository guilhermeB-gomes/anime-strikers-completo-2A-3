# ANIME STRIKERS — Como executar no Windows

Guia passo a passo, da instalação até abrir o jogo no navegador. O caminho mais simples **não precisa de PostgreSQL** (o jogo roda em memória: tudo funciona, mas os dados somem quando você fecha o servidor).

> **Sobre a validação:** este projeto foi testado em Linux (Node 22). **Não foi testado em um Windows real.** Os comandos abaixo usam apenas Node/npm, que funcionam igual no Windows, mas se algo falhar, veja a seção [Problemas comuns](#problemas-comuns).

---

## 1. O que instalar

| Item | Versão | Para quê |
|---|---|---|
| **Node.js** (inclui o npm) | **20.12 ou superior** (recomendado: 22 LTS) | Rodar o jogo. Baixe em <https://nodejs.org> |
| Navegador moderno | Chrome, Edge ou Firefox atual | Jogar |
| Docker Desktop *(opcional)* | atual | Só se quiser PostgreSQL (passo 7) |
| Git para Windows *(opcional)* | atual | Só para os testes `npm run test:db` (precisam do `bash`) |

Depois de instalar o Node, abra um **novo** terminal e confira:

```powershell
node -v
npm -v
```

`node -v` deve mostrar `v20.12` ou maior. Se mostrar menos, reinstale o Node.

Você precisa de **internet** durante a instalação (o `npm install` baixa as dependências e o gerador do banco).

## 2. Extrair o projeto

1. Extraia o `anime-strikers-completo-2A-3.zip`.
2. Prefira um caminho **curto e fora do OneDrive**, por exemplo `C:\anime-strikers`. Caminhos longos ou sincronizados causam erros no Windows.
3. Dentro da pasta extraída, você deve ver `package.json`, `apps`, `packages` e `docs`. (Se houver uma pasta `anime-strikers` dentro de outra, entre na que contém o `package.json`.)

## 3. Abrir o terminal na pasta do projeto

- No Explorador de Arquivos, entre na pasta, clique na barra de endereços, digite `powershell` e pressione Enter; **ou**
- Abra o PowerShell e use `cd C:\anime-strikers`.

Os comandos abaixo são para o **PowerShell** (o terminal padrão do Windows 10/11). O Prompt de Comando (cmd) também serve; as diferenças estão indicadas.

## 4. Instalar as dependências

```powershell
npm install
```

- Leva alguns minutos. Avisos amarelos (`npm warn deprecated ...`) são normais.
- No final, o `npm install` roda sozinho o `prisma generate` (gera o cliente do banco). Isso precisa de internet.
- Se **falhar no `prisma generate`** (rede restrita, proxy, antivírus), use:

  ```powershell
  npm install --ignore-scripts
  ```

  Com isso o **modo em memória e o `npm run dev` funcionam** (verificado). Só `npm run build`, `npm run typecheck` e o uso do PostgreSQL exigem o cliente gerado; para gerá-lo depois, rode `npm run db:generate` quando a internet estiver liberada.

## 5. Criar o arquivo de configuração `.env`

PowerShell:

```powershell
Copy-Item .env.example .env
```

Prompt de Comando (cmd):

```bat
copy .env.example .env
```

O `.env` criado já funciona **em modo memória**: a linha `DATABASE_URL` vem comentada (com `#`). Não precisa editar nada para jogar localmente.

Opcional: troque o `SESSION_SECRET` por um texto aleatório de 32+ caracteres (ele assina os tokens de convidado). Para gerar um:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

> **Atenção:** se você descomentar `DATABASE_URL` e o PostgreSQL não estiver ligado, o servidor **não sobe** ("Can't reach database server"). Nesse caso, recoloque o `#` ou ligue o banco (passo 7).

## 6. Iniciar o jogo

```powershell
npm run dev
```

Você verá duas linhas de log: `[client] ... Local: http://localhost:5173/` e `[server] ... ANIME STRIKERS server em http://localhost:3001`, com o aviso `usando repositório em MEMÓRIA`.

**Abra no navegador: <http://localhost:5173>**

- Se o Firewall do Windows perguntar, permita o acesso do Node.js em **redes privadas**.
- Para parar: `Ctrl + C` no terminal.

### Jogar rápido
1. Digite um nome e escolha **Jogar contra bots** (ou **Criar sala**).
2. No lobby, **vote no tamanho da equipe** (5, 7 ou 11 jogadores) e clique em **Iniciar leilão**.
3. Dispute os personagens, monte a escalação, **confirme** e inicie o campeonato.

### Testar o multiplayer no mesmo computador
Abra <http://localhost:5173> em uma janela normal e em uma **janela anônima** (cada uma é um jogador diferente). Crie a sala em uma e entre pelo código na outra.

## 7. (Opcional) Usar PostgreSQL

Só é necessário se você quiser que as salas e partidas sobrevivam a reiniciar o servidor.

**Com Docker Desktop:**

```powershell
docker compose up -d
```

**Sem Docker:** instale o PostgreSQL 16+, crie o banco `anime_strikers` e um usuário, e ajuste a URL abaixo.

Depois, em qualquer um dos casos:

1. Abra o `.env` e **remova o `#`** da linha `DATABASE_URL=postgresql://strikers:strikers@localhost:5432/anime_strikers?schema=public` (ajuste usuário/senha se não usou o Docker).
2. Aplique as migrations (cria as tabelas):

   ```powershell
   npm run db:migrate
   ```
3. Inicie o jogo normalmente:

   ```powershell
   npm run dev
   ```

O log do servidor não mostrará mais o aviso de memória. O catálogo de personagens é carregado automaticamente na primeira subida (ou rode `npm run db:seed`).

> `npm run db:migrate` baixa um componente do Prisma e precisa de internet. Nesta entrega as 3 migrations foram aplicadas e testadas em PostgreSQL 17 (Linux), mas o `prisma migrate deploy` em si **não foi executado** (veja `docs/RELATORIO_VALIDACAO_2A-3.md`).

## 8. Conferir a qualidade (opcional)

```powershell
npm run lint        # estilo de código
npm run typecheck   # tipos TypeScript (precisa do cliente Prisma gerado)
npm test            # testes unitários e de integração (shared, servidor, cliente)
npm run build       # gera os builds de cliente e servidor
```

Notas:
- `npm test` roda sem banco; o arquivo de testes de PostgreSQL é pulado automaticamente se não houver `TEST_DATABASE_URL`.
- **Testes com PostgreSQL** (`npm run test:db`): o script usa `bash`, então precisa do **Git Bash** ou do **WSL**. Alternativa sem bash, com o Docker do passo 7 ligado e as migrations aplicadas:

  ```powershell
  $env:TEST_DATABASE_URL = "postgresql://strikers:strikers@localhost:5432/anime_strikers?schema=public"
  cd apps\server
  npx vitest run test/prisma-repository.test.ts
  cd ..\..
  ```

  Atenção: esses testes **apagam os dados** do banco indicado. Use um banco de teste.
- **Testes de ponta a ponta (E2E)**: `npm run build`, depois `cd apps\client`, `npx playwright install chromium` e `npm run test:e2e`. Eles não foram executados em Windows.

## 9. Atualizar ou limpar

- Parar o jogo: `Ctrl + C`.
- Reinstalar do zero: apague a pasta `node_modules` e rode `npm install` de novo.
- Os dados em memória somem ao parar o servidor. Com PostgreSQL, os dados ficam no banco.

---

## Problemas comuns

| Sintoma | O que fazer |
|---|---|
| `node` não é reconhecido | Feche e abra o terminal depois de instalar o Node, ou reinstale marcando "Add to PATH". |
| `engines`/versão do Node antiga | Instale o Node 20.12 ou superior (`node -v`). |
| `npm install` falha em `prisma generate` / `ENOTFOUND` / proxy | Use `npm install --ignore-scripts` (modo em memória funciona) e rode `npm run db:generate` quando tiver internet. |
| `Can't reach database server at localhost:5432` | O `DATABASE_URL` está ativo no `.env` e o PostgreSQL está desligado. Comente a linha com `#` ou ligue o banco. |
| `EADDRINUSE` / porta 3001 ou 5173 em uso | Feche o outro programa que usa a porta. Para trocar a porta do servidor (PowerShell): `$env:PORT="3002"; $env:VITE_SERVER_URL="http://localhost:3002"; npm run dev`. |
| A página abre mas mostra "Reconectando…" ou não cria sala | O servidor não subiu. Veja o terminal do `npm run dev` (linhas `[server]`) e o passo 5. |
| Erros `EPERM`, `ENOENT` ou caminho muito longo | Mova a pasta para algo como `C:\anime-strikers` e rode `npm install` de novo. |
| Antivírus bloqueia o `npm install` | Libere a pasta do projeto temporariamente. |
| `npm run test:db` diz que `bash` não existe | Instale o Git para Windows (Git Bash) ou use o WSL, ou a alternativa do passo 8. |

## Onde estão as regras e a documentação

- `README.md`: visão geral do projeto e das funções.
- `docs/REGRAS_DO_JOGO.md`: regras de leilão, tamanhos de equipe, formações, posições e simulação.
- `docs/ARQUITETURA.md`: como o código é organizado.
- `docs/PROJECT_STATUS.md`: o que está concluído, parcial e pendente.
- `docs/RELATORIO_VALIDACAO_2A-3.md`: o que foi testado e o que **não** pôde ser testado.
- `docs/IMAGENS.md`: como usar imagens próprias dos personagens.
