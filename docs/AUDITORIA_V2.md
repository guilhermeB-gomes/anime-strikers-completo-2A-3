# Auditoria e plano: prompt mestre v2

Este documento compara o prompt mestre v2 (dois modos, salas, líder, inatividade, chat, partidas animadas, Combate, personagem personalizado, campeonatos) com o projeto **real**. A legenda é:

- ✅ **pronto e testado** (há teste automatizado que passa);
- 🟡 **parcial** (existe parte do que foi pedido, ou existe sem validação completa);
- ⬜ **não iniciado**.

O escopo é de várias semanas de trabalho. Por isso a entrega é feita em **marcos testados**, na ordem das fases do prompt. Este documento diz com exatidão em que ponto estamos.

> As imagens de referência citadas no prompt (tela da partida de futebol e o jogo "Build An Anime Character", da Roblox) **não chegaram à conversa**. Para as Fases 5 e 7, envie-as: elas definem o layout da partida e das cartas comparativas.

## O que existia antes (v1) e foi mantido

Salas com código, leilão em tempo real (servidor como autoridade, cronômetro por relógio do servidor), bots em 3 níveis, escalação em campo, simulação de partida narrada, campeonato de pontos corridos (turno único), PostgreSQL com migrations, reconexão, E2E em desktop/tablet/celular. Tudo continua funcionando (regressão: testes antigos passam).

## Marco 1 (esta entrega): salas, líder, inatividade, chat e imagens por API

| Seção do prompt | Estado | Detalhe |
|---|---|---|
| 3. Criar sala: nome, pública/privada, modo | ✅ | Campos no formulário e no servidor (Zod). Padrão: privada, futebol, "Sala de <líder>". |
| 3. Lista de salas públicas | ✅ | `GET /api/rooms/public` (nome, modo, vagas, status, trancada, "entrável"). Atualiza a cada 5 s. Privadas **nunca** aparecem. |
| 3. Sala privada exige código | ✅ | Validado no servidor; o código só é divulgado ao líder. |
| 3. Opção de modo Combate na sala | 🟡 | A opção existe, mas está **desabilitada ("em breve")** e o servidor responde `MODE_UNAVAILABLE`. Não criamos sala que não dá para jogar. |
| 3. Tamanhos de equipe (futebol 5/7/11; combate 3 a 11) | ⬜ | Hoje o futebol usa 5 titulares fixos. |
| 4. Líder com identificação | ✅ | Selo de coroa no saguão. |
| 4. Trancar/destrancar, iniciar leilão/campeonato, config e bots | ✅ | Todas verificadas **no servidor** (testes tentam como não-líder: `NOT_HOST`). |
| 4. Silenciar no chat | ✅ | Painel do líder; o silenciado não consegue enviar (`CHAT_MUTED`). |
| 4. Expulsar antes do início | ✅ | Só no saguão; expulso não volta (`BANNED`); a vaga é liberada na hora. |
| 4. Transferir liderança a qualquer momento | ✅ | Manual (qualquer fase). |
| 4. Transferência automática | ✅ | Líder que sai, ou fica desconectado 60 s, passa o comando (prefere conectados). |
| 5.1 Saguão: aviso aos 3 min sem "Pronto", +10 s e remoção | ✅ | Líder isento; removido por inatividade **não** é banido. |
| 5.2 Leilão: aviso aos 3 min, +10 s e bot assume | ✅ | Só para quem ainda tem vagas. O bot respeita orçamento e vagas (mesma validação). O jogador retoma ao agir, reconectar ou clicar em "Retomar controle". |
| 5.3 Escalação: aviso aos 30 s, +10 s confirma sozinho | ✅ | Só confirma escalação **válida** (completa, sem repetição, do elenco). Se não for possível, avisa e não confirma. |
| 5.4 Desconexão: bot assume, volta e recupera | 🟡 | No leilão e na montagem: bot assume após 15 s e o jogador recupera ao voltar. Durante o **campeonato** as partidas são simuladas pelo servidor com a escalação já confirmada; não há decisões táticas para o bot tomar ainda (depende do sistema tático, Marco 3). |
| 6. Chat (120 caracteres, links, telefones, ofensas, spam) | ✅ | Links e telefones são **bloqueados**; ofensas/ódio/crime são **mascaradas**; 5 mensagens a cada 10 s; histórico das últimas 50. Limites: lista de palavras curta (extensível) e histórico só em memória. |
| 7. Imagens por AniList/Jikan, via backend, com cache e fallback | 🟡 | Implementado e testado com respostas **simuladas** no formato das APIs. **Não foi validado contra as APIs reais**: o ambiente de desenvolvimento não tem acesso a elas. Veja "Imagens" abaixo. |
| 21. Banco: migração segura, sem apagar dados | ✅ | `0002_rooms_v2` só **adiciona** colunas/tabela/índice; aplicada em PostgreSQL real sobre a 0001; teste de restauração após reinício. |
| 20. Segurança: permissões no servidor, rate limit, spam | ✅ | Para tudo que existe hoje. |

### Imagens (AniList/Jikan)

- **Como funciona:** `CATALOG_PROVIDER=anilist|jikan` liga a integração. O servidor busca os personagens **por universo** (poucas requisições, respeitando os limites de taxa), casa os nomes com o catálogo do jogo (ordem, acentos, romanização, aliases), guarda o vínculo no banco, baixa a imagem para um cache em disco e a entrega por `/api/characters/:id/image`. O navegador só fala com o próprio servidor.
- **Segurança:** só baixa de hosts permitidos (`s4.anilist.co`, `s3.anilist.co`, `cdn.myanimelist.net`, `img.anili.st`), só HTTPS, não segue redirecionamentos, valida o tipo (`jpeg/png/webp`) e limita a 2 MB. O `:id` é validado contra o catálogo (sem caminhos livres).
- **Resiliência:** falha de rede ou limite **não** grava "não encontrado". O jogo continua com o avatar SVG. Vínculos "não encontrados" são refeitos após 7 dias; os encontrados, após 30.
- **Prioridade:** arquivo local em `public/characters/` > imagem da API > avatar SVG.
- **Jikan:** use a instância pública ou o seu próprio `jikan-rest` (`JIKAN_BASE_URL`).
- **Direitos:** as imagens vêm de terceiros e continuam com os detentores dos direitos. O uso fica por conta e risco de quem publicar o jogo (veja `docs/IMAGENS.md`).

## Decisões técnicas tomadas (e por quê)

1. **`mode` (solo/multi) e `gameMode` (futebol/combate)** são campos separados para não quebrar a v1; `gameMode` é o "modo de jogo" do prompt.
2. **Inatividade por verificador no servidor** (um `tick` a cada 1 s, relógio injetável): simples, funciona após reiniciar o servidor e é testável sem esperar minutos reais.
3. **Piloto automático** é uma marca no participante (`autopilot`); reaproveita o motor dos bots (nível Normal), então herda as mesmas regras e limites.
4. **Escalação precisa ser confirmada** para iniciar o campeonato. Isso dá sentido ao prazo de 30 s e à confirmação automática do prompt.
5. **Combate fica bloqueado** no servidor até existir de verdade, em vez de aceitar salas que não jogam.
6. **Chat:** links/telefones bloqueados (rejeitar é mais seguro que "consertar" a mensagem), ofensas mascaradas, como pedido.
7. **AniList como padrão** (um GraphQL, ~90 req/min) e **Jikan como alternativa**; ambos atrás da mesma interface (`CharacterProvider`).

## Roteiro dos próximos marcos

| Marco | Conteúdo | Observação |
|---|---|---|
| 2. Futebol conforme o prompt (**parte 2A concluída**: tamanhos 5/7/11, votação, formações, posição vizinha/distante, orçamento por tamanho, fila e agentes livres com goleiro; **pendentes 2B e 2C**) | Lotes por técnico (6/8/13), 10 s com +3 s mínimos, botões +1/+5/+10/Tudo/Outro e atalhos, regra "Passou, passou", excedentes gratuitos, escudos (3 categorias), overall oculto até o fim, mercado, posição vizinha 90% / distante 50%, tamanhos 5/7/11 | Mexe no motor de leilão e na escalação; exige novos testes e migração |
| 3. Táticas e partida animada | Posturas e estilos que alteram probabilidades e movimentação, eventos com posição/duração/sequência, snapshot de reconciliação, campo 2D com sprites, velocidades 1x/1.5x/2x | Precisa das imagens de referência |
| 4. Combate (base) | Classes, 10 atributos, habilidades (custo, recarga, alvo), leilão de combate, equipes | Novo motor, separado do futebol |
| 5. Build Your Character | 5 atributos com 2 opções cada, reroll/reveal/see best/shuffle, raridades configuráveis, ficha, 1 por equipe, bots | Precisa da referência da Roblox |
| 6. Batalha híbrida | Rodadas coletivas + duelos + apoio, eliminação, desempate determinístico, animações | |
| 7. Campeonatos e estatísticas | 2 a 16 técnicos, grupos, mata-mata, misto, rodadas simultâneas, chaveamento de combate, estatísticas completas | Hoje: 2 a 8 técnicos, pontos corridos em turno único |

Também pendentes e fora de qualquer marco acima: franquias novas no catálogo (Bleach, Hunter x Hunter, My Hero Academia, Kuroko no Basket), nível de bot "Especialista".
