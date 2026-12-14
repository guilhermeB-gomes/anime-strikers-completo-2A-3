-- Marco 2A: tamanho de equipe (5, 7 ou 11) e votação. Só ADICIONA colunas; nenhum dado existente é alterado.
--
-- Compatibilidade: salas existentes recebem rulesVersion = 1 (regras do Marco 1: 5 titulares, 2 reservas, orçamento salvo,
-- sem votação) e teamSize = 5. Salas novas gravam rulesVersion = 2. A formação e a escalação de times antigos
-- (colunas Team.formation e Team.lineup, sem alteração de esquema) são convertidas pelo servidor ao restaurar a sala.

-- AlterTable
ALTER TABLE "Room" ADD COLUMN "rulesVersion" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN "teamSize" INTEGER NOT NULL DEFAULT 5,
ADD COLUMN "teamSizeChoice" INTEGER;

-- AlterTable
ALTER TABLE "RoomParticipant" ADD COLUMN "teamSizeVote" INTEGER;

-- Restrições de domínio (valores permitidos)
ALTER TABLE "Room" ADD CONSTRAINT "Room_teamSize_check" CHECK ("teamSize" IN (5, 7, 11)),
ADD CONSTRAINT "Room_teamSizeChoice_check" CHECK ("teamSizeChoice" IS NULL OR "teamSizeChoice" IN (5, 7, 11)),
ADD CONSTRAINT "Room_rulesVersion_check" CHECK ("rulesVersion" IN (1, 2));
ALTER TABLE "RoomParticipant" ADD CONSTRAINT "RoomParticipant_teamSizeVote_check" CHECK ("teamSizeVote" IS NULL OR "teamSizeVote" IN (5, 7, 11));
