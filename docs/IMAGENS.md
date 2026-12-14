# Como usar imagens reais dos personagens

O jogo já aceita imagens. Cada carta procura uma imagem do personagem e, **se não achar, usa o avatar SVG original** como reserva. Você pode trocar só alguns personagens ou todos.

## Passo a passo

1. Prepare uma imagem por personagem (veja "Formato" abaixo).
2. **Nomeie o arquivo com o id do personagem** (lista completa no fim deste guia). Exemplo: `naruto-naruto-uzumaki.webp`.
3. Coloque os arquivos em `apps/client/public/characters/`.
4. Na raiz do projeto, rode:
   ```bash
   npm run images:manifest
   ```
   O comando mostra quantas imagens encontrou, quais arquivos têm nome que **não** corresponde a nenhum personagem (erro de digitação) e quais personagens ainda estão sem imagem.
5. Recarregue o navegador (`Ctrl+Shift+R`). Se o `npm run dev` estiver rodando, não precisa reiniciar. Em produção, rode `npm run build` de novo.

Se um arquivo existir em mais de um formato, vale a ordem `webp > avif > png > jpg > svg`. Se a imagem falhar ao carregar, a carta volta sozinha para o avatar SVG.

## Formato recomendado

- **Proporção 5:4** (a área da imagem na carta é 5 por 4), por exemplo 750×600 px.
- **Rosto na metade de cima:** a imagem é cortada preenchendo a área, ancorada no topo.
- **WebP com qualidade ~80**, de preferência abaixo de 100 KB cada (56 imagens x 100 KB = ~5,5 MB).
- Extensões aceitas: `webp`, `avif`, `png`, `jpg`, `jpeg`, `svg`.

## Direitos autorais: leia antes de escolher as imagens

As imagens de Naruto, Dragon Ball, One Piece e dos outros universos pertencem aos estúdios e editoras. O projeto foi feito para **não** embutir nenhuma delas, e eu não incluí nem baixei nenhuma. Isto não é aconselhamento jurídico, mas na prática:

- **Mais seguro:** arte própria, arte encomendada a um ilustrador com autorização por escrito, ou imagens com licença que permita o uso (CC0 ou CC-BY, com os créditos).
- **Uso pessoal, só na sua máquina:** colocar imagens oficiais para jogar com amigos em ambiente privado é a prática comum, mas continua sem licença. Nesse caso, **não publique** o jogo com elas e não faça commit das imagens em repositório público. Para isso, adicione ao `.gitignore`:
  ```
  apps/client/public/characters/*
  !apps/client/public/characters/manifest.json
  !apps/client/public/characters/.gitkeep
  ```
- **Publicar o jogo na internet com arte oficial** sem autorização pode levar a pedidos de remoção ou coisa pior. Se for publicar, use arte própria ou licenciada.

### Usando AniList ou Jikan (imagens por API)

A integração existe, desligada por padrão. Ela roda **no servidor**: consulta a API, casa os personagens pelo nome, guarda o vínculo no banco e baixa as imagens para um cache em disco. O navegador nunca fala com sites de terceiros.

1. No `.env`, escolha o provedor:
   ```
   CATALOG_PROVIDER=anilist        # ou jikan
   # JIKAN_BASE_URL=https://api.jikan.moe/v4   # ou o seu próprio jikan-rest
   # CATALOG_CACHE_DIR=./.cache/characters
   ```
2. Com internet, rode a sincronização (leva alguns minutos por causa dos limites de taxa das APIs):
   ```bash
   npm run catalog:sync -- --download
   ```
   O relatório mostra, por universo, quais personagens foram vinculados e quais não (para esses, ajuste o nome ou acrescente um alias em `apps/server/src/anime-catalog/sources.ts`).
3. Reinicie o servidor. As cartas passam a usar as imagens. Quem estiver sem imagem continua com o avatar SVG.

Ordem de prioridade por carta: **arquivo local** em `public/characters/` > **imagem da API** > **avatar SVG**.

Cuidados: as imagens continuam sendo de terceiros (veja a seção de direitos acima). O servidor só baixa de `s4.anilist.co`, `s3.anilist.co`, `cdn.myanimelist.net` e `img.anili.st`, por HTTPS, até 2 MB e só JPEG, PNG ou WebP. Falhas de rede ou de limite não apagam nada: o jogo segue com o SVG e tenta de novo depois.

> **Status de validação:** a integração foi testada com respostas simuladas no formato das duas APIs (busca, paginação, limite de taxa, casamento de nomes, cache, download e segurança). O ambiente onde foi desenvolvida **não tem acesso à internet das APIs**, então ela ainda **não foi executada contra AniList/Jikan reais**. Se algum campo da resposta real diferir, o ajuste é pequeno e fica em `anilist.ts` ou `jikan.ts`.

### Créditos

Se usar imagens licenciadas (CC-BY, por exemplo), registre autor, fonte e licença em um arquivo `apps/client/public/characters/CREDITS.md`. O comando `images:manifest` ignora arquivos `README*` e `manifest.json`, mas vai listar o `CREDITS.md` como "não corresponde a nenhum personagem". É só um aviso e pode ser ignorado.

## Lista de nomes de arquivo (id de cada personagem)

**Blue Lock**

| Personagem | Nome do arquivo (sem a extensão) |
|---|---|
| Yoichi Isagi | `blue-lock-yoichi-isagi` |
| Meguru Bachira | `blue-lock-meguru-bachira` |
| Seishiro Nagi | `blue-lock-seishiro-nagi` |
| Rin Itoshi | `blue-lock-rin-itoshi` |
| Sae Itoshi | `blue-lock-sae-itoshi` |
| Rensuke Kunigami | `blue-lock-rensuke-kunigami` |
| Ikki Niko | `blue-lock-ikki-niko` |
| Gagamaru | `blue-lock-gagamaru` |

**Naruto**

| Personagem | Nome do arquivo (sem a extensão) |
|---|---|
| Naruto Uzumaki | `naruto-naruto-uzumaki` |
| Sasuke Uchiha | `naruto-sasuke-uchiha` |
| Kakashi Hatake | `naruto-kakashi-hatake` |
| Shikamaru Nara | `naruto-shikamaru-nara` |
| Rock Lee | `naruto-rock-lee` |
| Gaara | `naruto-gaara` |
| Might Guy | `naruto-might-guy` |
| Choji Akimichi | `naruto-choji-akimichi` |

**Dragon Ball**

| Personagem | Nome do arquivo (sem a extensão) |
|---|---|
| Son Goku | `dragon-ball-son-goku` |
| Vegeta | `dragon-ball-vegeta` |
| Trunks | `dragon-ball-trunks` |
| Son Gohan | `dragon-ball-son-gohan` |
| Kuririn | `dragon-ball-kuririn` |
| Piccolo | `dragon-ball-piccolo` |
| Tenshinhan | `dragon-ball-tenshinhan` |
| Mr. Satan | `dragon-ball-mr-satan` |

**One Piece**

| Personagem | Nome do arquivo (sem a extensão) |
|---|---|
| Monkey D. Luffy | `one-piece-monkey-d-luffy` |
| Roronoa Zoro | `one-piece-roronoa-zoro` |
| Sanji | `one-piece-sanji` |
| Nami | `one-piece-nami` |
| Nico Robin | `one-piece-nico-robin` |
| Jinbe | `one-piece-jinbe` |
| Usopp | `one-piece-usopp` |
| Franky | `one-piece-franky` |

**Jujutsu Kaisen**

| Personagem | Nome do arquivo (sem a extensão) |
|---|---|
| Satoru Gojo | `jujutsu-kaisen-satoru-gojo` |
| Ryomen Sukuna | `jujutsu-kaisen-ryomen-sukuna` |
| Yuji Itadori | `jujutsu-kaisen-yuji-itadori` |
| Megumi Fushiguro | `jujutsu-kaisen-megumi-fushiguro` |
| Nobara Kugisaki | `jujutsu-kaisen-nobara-kugisaki` |
| Toge Inumaki | `jujutsu-kaisen-toge-inumaki` |
| Maki Zenin | `jujutsu-kaisen-maki-zenin` |
| Panda | `jujutsu-kaisen-panda` |

**Inazuma Eleven**

| Personagem | Nome do arquivo (sem a extensão) |
|---|---|
| Endou Mamoru | `inazuma-eleven-endou-mamoru` |
| Gouenji Shuuya | `inazuma-eleven-gouenji-shuuya` |
| Fubuki Shirou | `inazuma-eleven-fubuki-shirou` |
| Someoka Ryuugo | `inazuma-eleven-someoka-ryuugo` |
| Kidou Yuuto | `inazuma-eleven-kidou-yuuto` |
| Fudou Akio | `inazuma-eleven-fudou-akio` |
| Kazemaru Ichirouta | `inazuma-eleven-kazemaru-ichirouta` |
| Kabeyama Heigorou | `inazuma-eleven-kabeyama-heigorou` |

**Captain Tsubasa**

| Personagem | Nome do arquivo (sem a extensão) |
|---|---|
| Tsubasa Ozora | `captain-tsubasa-tsubasa-ozora` |
| Taro Misaki | `captain-tsubasa-taro-misaki` |
| Jun Misugi | `captain-tsubasa-jun-misugi` |
| Kojiro Hyuga | `captain-tsubasa-kojiro-hyuga` |
| Takeshi Kishida | `captain-tsubasa-takeshi-kishida` |
| Ryo Ishizaki | `captain-tsubasa-ryo-ishizaki` |
| Mamoru Izawa | `captain-tsubasa-mamoru-izawa` |
| Genzo Wakabayashi | `captain-tsubasa-genzo-wakabayashi` |
