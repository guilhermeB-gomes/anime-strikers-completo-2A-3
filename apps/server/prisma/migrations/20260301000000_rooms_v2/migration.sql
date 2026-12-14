-- Salas v2: nome, visibilidade, modo de jogo, trava e expulsos; estado de cada participante;
-- cache do vínculo com AniList/Jikan. Só ADICIONA colunas/tabelas (nenhum dado existente é alterado).

-- AlterTable
ALTER TABLE "Room" ADD COLUMN "name" TEXT NOT NULL DEFAULT 'Sala',
ADD COLUMN "visibility" TEXT NOT NULL DEFAULT 'PRIVATE',
ADD COLUMN "gameMode" TEXT NOT NULL DEFAULT 'FUTEBOL',
ADD COLUMN "locked" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "banned" TEXT[];

-- AlterTable
ALTER TABLE "RoomParticipant" ADD COLUMN "ready" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "muted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "autopilot" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "lineupConfirmed" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "CharacterExternalLink" (
    "characterId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "externalId" INTEGER,
    "externalName" TEXT,
    "imageUrl" TEXT,
    "status" TEXT NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CharacterExternalLink_pkey" PRIMARY KEY ("characterId")
);

-- CreateIndex (listagem de salas públicas)
CREATE INDEX "Room_visibility_status_idx" ON "Room"("visibility", "status");

-- AddForeignKey
ALTER TABLE "CharacterExternalLink" ADD CONSTRAINT "CharacterExternalLink_characterId_fkey" FOREIGN KEY ("characterId") REFERENCES "Character"("id") ON DELETE CASCADE ON UPDATE CASCADE;
