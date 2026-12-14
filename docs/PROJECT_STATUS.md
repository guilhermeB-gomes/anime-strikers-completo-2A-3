# ANIME STRIKERS — Estado do projeto

Atualizado: **Pacote completo 2A-3 montado e verificado** (Marco 1 + 2A-1 + 2A-2 + 2A-3), com guia para Windows. Próximo: aguardando decisão do usuário (Marco 2B/Combate não iniciados). Veja `RELATORIO_VALIDACAO_2A-3.md` para o que foi e o que NÃO foi testado.

## Concluído e testado
- Marco 1 (salas v2, líder, inatividade, chat, imagens por API): ver `AUDITORIA_V2.md`.
- **2A-1 (`shared`)**: tamanhos 5/7/11, formações com slots reais, encaixe 100/90/50, sinergia, goleiro improvisado, escalação automática ótima.
- **2A-2 (servidor)**: `teamSize` por sala e votação, limites de participantes (7/7/4; criação máx. 7), orçamento 86/114/186, fila com goleiros, agentes livres + fallback que garante titulares, bots por tamanho, salas antigas (`LEGACY`: 5+2, 100 M), migration `20260401000000_team_size`.
- **2A-3 (cliente)**: votação no lobby (`TeamSizeVote`: contagem, voto próprio, tamanhos indisponíveis, empate decidido pelo líder, sala antiga sem votação); campo (`Pitch`) para qualquer formação de 5, 7 e 11 jogadores; `TeamView` com formações do tamanho, titulares e reservas separados, OVR e encaixe por posição, avisos (vizinha informativa, distante com penalidade de sinergia, erro de goleiro), troca de formação que reencaixa os titulares; leilão com elenco e reserva por sala; limites 2–7 participantes (2–8 em sala antiga) e 1–6 bots; texto de "Como jogar" atualizado; correção de 2 px de rolagem horizontal no lobby do celular (problema já existente do Marco 1).
- **API legada do `shared` removida** (SLOTS/LIVRE, `slotOvr`, `computeTeamProfile`, `autoLineup`, `validateLineupIds`, ×0,85): há uma única implementação das regras de posição.

## Parcial
- Prisma/PostgreSQL: cliente Prisma real gerado, `tsc` do servidor limpo e 8 testes de integração em PostgreSQL 17 real (migrations 0001–0003) passando. **Ainda não executados:** `prisma migrate deploy`, PostgreSQL 16/`docker compose` e tudo em Windows real.
- Revisão visual feita em Chromium (desktop 1280 e celular 390) com 7 e 11 jogadores; tablet e Firefox/WebKit só pelos testes de rolagem existentes.

## Pendente
- **2B (leilão)**: cronômetro de 10 s, botões de lance, "Passou, passou", excedentes gratuitos; **2C**: escudos, mercado, overall oculto; **Marco 3**: táticas e partida animada (reservas ainda não jogam); Combate.
- Validar na máquina do dono (Windows): `npm install`, `npm run dev`, `npm run db:migrate` e o teste manual de persistência (ver relatório).

## Problemas conhecidos e limitações
- Se nenhum personagem livre couber no orçamento de um time incompleto, o fallback não contrata e o servidor registra erro (não ocorreu nos testes).
- Ao trocar de formação, os titulares são reencaixados automaticamente na melhor distribuição (a ordem manual dentro do campo não é preservada).
- Escassez de posições no catálogo (20 ATA, 15 MEI, 14 ZAG, 8 que listam GOL).
- AniList/Jikan não validados contra as APIs reais.
- O toast de "agentes livres" aparece sobre o campo em telas pequenas (comportamento existente dos avisos).

## Testes (pacote completo, executado a partir do ZIP extraído, Linux/Node 22)
- `shared` 53/53 · cliente 56/56 · servidor 147 passando + 8 pulados (PostgreSQL) · **PostgreSQL 17 real (`npm run test:db`) 8/8**.
- E2E Playwright em Chromium real: **7/7** (Fluxo A, Fluxos B+C, responsivo em desktop/tablet/celular, 2 de tamanho de equipe), contra o servidor em memória.
- `npm run lint`, `npm run typecheck` (3 pacotes, com Prisma real), `npm run build` e `npm run demo:multiplayer`: OK. `npm run dev` só com o `.env.example`: OK (modo em memória).
- **Não executados:** Windows real, `prisma migrate deploy`, `docker compose`/PostgreSQL 16, produção com PostgreSQL, Firefox/WebKit. Detalhes em `docs/RELATORIO_VALIDACAO_2A-3.md`.
- Evidências visuais: `docs/evidencias/screenshots/`.

## Próxima tarefa
Validar o pacote no Windows do usuário; depois, decidir entre leilão (2B) e Combate (ver planejamento).
