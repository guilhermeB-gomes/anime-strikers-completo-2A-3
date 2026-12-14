import { FORMATIONS } from './lineup';
import type { TeamSize } from './team-size';
import type { Formation, Position } from './types';

/**
 * Formações por tamanho de equipe. A numeração conta só jogadores de linha (defesa-meio-ataque), sem o goleiro,
 * e define os slots reais: GOL, depois os ZAG, os MEI e os ATA (nessa ordem). Não existe slot LIVRE.
 */
export const FORMATION_IDS = ['1-2-1', '2-1-1', '1-1-2', '2-2-2', '3-2-1', '2-3-1', '4-4-2', '3-4-3', '4-3-3'] as const;
export type FormationId = (typeof FORMATION_IDS)[number];

export interface TeamFormation {
  id: FormationId;
  /** Texto exibido, igual ao id (ex.: "4-3-3"). */
  label: string;
  teamSize: TeamSize;
  /** Orientação tática; define os multiplicadores (preservados do Marco 1). */
  style: Formation;
  name: string;
  defenders: number;
  midfielders: number;
  attackers: number;
  attack: number;
  mid: number;
  defense: number;
  /** Posição de cada slot da escalação, na ordem do array de ids. */
  slots: readonly Position[];
}

function make(id: FormationId, teamSize: TeamSize, style: Formation): TeamFormation {
  const [defenders, midfielders, attackers] = id.split('-').map(Number) as [number, number, number];
  const base = FORMATIONS[style];
  const slots: Position[] = [
    'GOL',
    ...Array<Position>(defenders).fill('ZAG'),
    ...Array<Position>(midfielders).fill('MEI'),
    ...Array<Position>(attackers).fill('ATA'),
  ];
  return { id, label: id, teamSize, style, name: base.name, defenders, midfielders, attackers, attack: base.attack, mid: base.mid, defense: base.defense, slots };
}

export const TEAM_FORMATIONS: Record<FormationId, TeamFormation> = {
  '1-2-1': make('1-2-1', 5, 'equilibrada'),
  '2-1-1': make('2-1-1', 5, 'defensiva'),
  '1-1-2': make('1-1-2', 5, 'ofensiva'),
  '2-2-2': make('2-2-2', 7, 'equilibrada'),
  '3-2-1': make('3-2-1', 7, 'defensiva'),
  '2-3-1': make('2-3-1', 7, 'ofensiva'),
  '4-4-2': make('4-4-2', 11, 'equilibrada'),
  '3-4-3': make('3-4-3', 11, 'defensiva'),
  '4-3-3': make('4-3-3', 11, 'ofensiva'),
};

const STYLE_ORDER: readonly Formation[] = ['equilibrada', 'defensiva', 'ofensiva'];

/** As três formações de um tamanho, na ordem equilibrada, defensiva, ofensiva. */
export function formationsFor(size: TeamSize): TeamFormation[] {
  return STYLE_ORDER.map((style) => formationForStyle(style, size));
}

export function formationForStyle(style: Formation, size: TeamSize): TeamFormation {
  const found = FORMATION_IDS.map((id) => TEAM_FORMATIONS[id]).find((f) => f.teamSize === size && f.style === style);
  if (!found) throw new Error(`Sem formação ${style} para ${size} jogadores`);
  return found;
}

export function defaultFormationId(size: TeamSize): FormationId {
  return formationForStyle('equilibrada', size).id;
}

export function isFormationId(value: unknown): value is FormationId {
  return typeof value === 'string' && (FORMATION_IDS as readonly string[]).includes(value);
}

/**
 * Converte o valor salvo/enviado em uma formação válida para o tamanho.
 * Aceita os ids do Marco 1 (`equilibrada`, `defensiva`, `ofensiva`), que viram a formação equivalente do tamanho.
 * Retorna null para valor desconhecido ou formação de outro tamanho.
 */
export function resolveFormationId(raw: unknown, size: TeamSize): FormationId | null {
  if (isFormationId(raw)) return TEAM_FORMATIONS[raw].teamSize === size ? raw : null;
  if (raw === 'equilibrada' || raw === 'defensiva' || raw === 'ofensiva') return formationForStyle(raw, size).id;
  return null;
}
