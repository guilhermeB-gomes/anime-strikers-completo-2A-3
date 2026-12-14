import { LEGACY_ROOM_PROFILE, TEAM_SIZE_PROFILES, type Position, type TeamSizeProfile, TEAM_FORMATIONS, defaultFormationId } from '@strikers/shared';
import type { RoomState } from '../types/state';

/** Perfil de elenco e orçamento da sala. Salas do Marco 1 mantêm 5 titulares, 2 reservas e o orçamento já salvo. */
export function roomProfile(room: Pick<RoomState, 'rules' | 'teamSize'>): TeamSizeProfile {
  return room.rules === 'LEGACY' ? LEGACY_ROOM_PROFILE : TEAM_SIZE_PROFILES[room.teamSize];
}

/** Quantos jogadores cada posição pede nos titulares, pela formação equilibrada do tamanho (referência dos bots). */
export function positionNeeds(room: Pick<RoomState, 'teamSize'>): Record<Position, number> {
  const slots = TEAM_FORMATIONS[defaultFormationId(room.teamSize)].slots;
  const count = (pos: Position) => slots.filter((s) => s === pos).length;
  return { GOL: count('GOL'), ZAG: count('ZAG'), MEI: count('MEI'), ATA: count('ATA') };
}
