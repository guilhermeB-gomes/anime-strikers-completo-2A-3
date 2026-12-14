import { z } from 'zod';
import { FORMATION_IDS } from './formations';
import { CHAT_MAX_LENGTH, MAX_PARTICIPANTS, MIN_PARTICIPANTS, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, ROOM_NAME_MAX, ROOM_NAME_MIN, STARTERS } from './constants';

export const botLevelSchema = z.enum(['FACIL', 'NORMAL', 'DIFICIL']);
export const formationSchema = z.enum(['equilibrada', 'defensiva', 'ofensiva']);

export const guestNameSchema = z
  .string()
  .trim()
  .min(2, 'O nome precisa ter pelo menos 2 caracteres.')
  .max(20, 'O nome pode ter no máximo 20 caracteres.')
  .regex(/^[\p{L}\p{N} _.-]+$/u, 'Use apenas letras, números, espaço, ponto, hífen ou sublinhado.');

export const guestCreateSchema = z.object({ name: guestNameSchema });

export const roomCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .length(ROOM_CODE_LENGTH, 'Código inválido.')
  .refine((code) => [...code].every((ch) => ROOM_CODE_ALPHABET.includes(ch)), 'Código inválido.');

const roomSettingsFields = {
  maxPlayers: z.number().int().min(MIN_PARTICIPANTS).max(MAX_PARTICIPANTS),
  botSlots: z.number().int().min(0).max(MAX_PARTICIPANTS - 1),
  botLevel: botLevelSchema,
};

const botSlotsFit = (v: { maxPlayers: number; botSlots: number }) => v.botSlots <= v.maxPlayers - 1;

export const roomSettingsSchema = z.object(roomSettingsFields).refine(botSlotsFit, {
  message: 'Os bots precisam deixar pelo menos uma vaga para humanos.',
  path: ['botSlots'],
});

export const roomNameSchema = z
  .string()
  .trim()
  .min(ROOM_NAME_MIN, `O nome da sala precisa ter pelo menos ${ROOM_NAME_MIN} caracteres.`)
  .max(ROOM_NAME_MAX, `O nome da sala pode ter no máximo ${ROOM_NAME_MAX} caracteres.`)
  .regex(/^[\p{L}\p{N} _.,!?&'-]+$/u, 'O nome da sala tem caracteres não permitidos.');

export const roomCreateSchema = z
  .object({
    mode: z.enum(['solo', 'multi']),
    /** Opcionais para manter compatibilidade: padrão = futebol, privada, "Sala de <anfitrião>". */
    name: roomNameSchema.optional(),
    visibility: z.enum(['PUBLIC', 'PRIVATE']).optional(),
    gameMode: z.enum(['FUTEBOL', 'COMBATE']).optional(),
    ...roomSettingsFields,
  })
  .refine(botSlotsFit, { message: 'Os bots precisam deixar pelo menos uma vaga para humanos.', path: ['botSlots'] });

export const roomJoinSchema = z.object({ code: roomCodeSchema });

export const emptyPayloadSchema = z.object({}).strict().or(z.undefined()).or(z.null());

export const playRoundSchema = z.object({ all: z.boolean().optional() }).optional();

export const readySchema = z.object({ ready: z.boolean() });
export const targetSchema = z.object({ participantId: z.string().min(1).max(64) });
export const lockSchema = z.object({ locked: z.boolean() });
export const muteSchema = z.object({ participantId: z.string().min(1).max(64), muted: z.boolean() });
/** Texto cru: o limite e as regras de conteúdo são aplicados por `moderateChat` no servidor. */
export const chatSendSchema = z.object({ text: z.string().max(CHAT_MAX_LENGTH * 4) });

export const bidSchema = z.object({
  auctionId: z.string().min(1).max(64),
  amount: z.number().int().min(1).max(1000),
});

/** Aceita ids do Marco 1 (equilibrada...) e as formações novas (ex.: "4-3-3"). O tamanho exato é checado no servidor. */
export const lineupSchema = z.object({
  formation: z.union([formationSchema, z.enum(FORMATION_IDS)]),
  lineup: z.array(z.string().min(1).max(100).nullable()).min(STARTERS).max(11),
});

export const teamSizeSchema = z.union([z.literal(5), z.literal(7), z.literal(11)]);
export const teamSizeVoteSchema = z.object({ size: teamSizeSchema });

export type RoomCreateInput = z.input<typeof roomCreateSchema>;
export type RoomSettingsInput = z.infer<typeof roomSettingsSchema>;
export type BidInput = z.infer<typeof bidSchema>;
export type LineupInput = z.infer<typeof lineupSchema>;
