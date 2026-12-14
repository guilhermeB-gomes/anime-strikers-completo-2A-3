import { TEAM_FORMATIONS, effectiveOvr, getCharacter, positionFit, type FormationId, type Position, type PositionFit } from '@strikers/shared';
import { CharacterAvatar } from './CharacterAvatar';

export const SLOT_LABEL: Record<Position, string> = { GOL: 'Goleiro', ZAG: 'Defesa', MEI: 'Meio-campo', ATA: 'Ataque' };

/** Altura de cada linha no campo (percentual): ataque em cima, goleiro embaixo. */
const ROW_TOP: Record<Position, number> = { ATA: 13, MEI: 38, ZAG: 63, GOL: 87 };

/** Posição de cada slot da formação: os jogadores de uma linha ficam igualmente espaçados. */
export function slotCoords(formationId: FormationId): { left: string; top: string }[] {
  const { slots } = TEAM_FORMATIONS[formationId];
  return slots.map((slot, index) => {
    const sameLine = slots.map((s, i) => (s === slot ? i : -1)).filter((i) => i >= 0);
    const place = sameLine.indexOf(index) + 1;
    return { left: `${(place / (sameLine.length + 1)) * 100}%`, top: `${ROW_TOP[slot]}%` };
  });
}

const FIT_TEXT: Record<PositionFit, string> = { NATURAL: '', NEIGHBOR: ', posição vizinha', DISTANT: ', fora de posição' };
const FIT_BORDER: Record<PositionFit, string> = { NATURAL: 'border-white/70', NEIGHBOR: 'border-amber-300', DISTANT: 'border-rose-400' };
const FIT_BADGE: Record<PositionFit, string> = { NATURAL: 'bg-neon text-ink-950', NEIGHBOR: 'bg-amber-300 text-black', DISTANT: 'bg-rose-400 text-black' };

interface Props {
  formationId: FormationId;
  lineup: (string | null)[];
  selectedSlot?: number | null;
  onSlotClick?: (index: number) => void;
}

/** Time visto em um campo de futebol, com os slots da formação (5, 7 ou 11 jogadores). Cada slot é um botão quando `onSlotClick` é informado. */
export function Pitch({ formationId, lineup, selectedSlot, onSlotClick }: Props) {
  const formation = TEAM_FORMATIONS[formationId];
  const coords = slotCoords(formationId);
  const size = formation.teamSize;
  const avatar = size === 11 ? 'h-10 w-10 sm:h-12 sm:w-12' : size === 7 ? 'h-12 w-12 sm:h-14 sm:w-14' : 'h-14 w-14 sm:h-16 sm:w-16';
  const name = size === 11 ? 'max-w-[4.2rem] text-[9px]' : size === 7 ? 'max-w-[4.8rem] text-[10px]' : 'max-w-[5.5rem] text-[10px]';
  return (
    <div className="pitch mx-auto aspect-[4/5] w-full max-w-md" role="group" aria-label="Escalação no campo" data-formation={formationId}>
      <div className="circle" aria-hidden="true" />
      {formation.slots.map((slot, index) => {
        const id = lineup[index] ?? null;
        const c = id ? getCharacter(id) : null;
        const fit: PositionFit = c ? positionFit(c, slot) : 'NATURAL';
        const ovr = c ? effectiveOvr(c, slot) : 0;
        const content = (
          <span className="flex flex-col items-center gap-0.5">
            <span className={`relative block overflow-hidden rounded-full border-2 bg-ink-800 ${avatar} ${selectedSlot === index ? 'border-neon shadow-[0_0_0_4px_rgb(34_211_238/0.35)]' : FIT_BORDER[fit]}`}>
              {c ? <CharacterAvatar character={c} className="h-full w-full" /> : <span className="flex h-full items-center justify-center text-2xl text-white/50">+</span>}
            </span>
            <span className={`truncate rounded bg-black/65 px-1.5 py-0.5 font-bold text-white ${name}`}>{c ? c.name : SLOT_LABEL[slot]}</span>
            {c && (
              <span className={`rounded px-1.5 text-[10px] font-black ${FIT_BADGE[fit]}`}>
                {slot} {ovr}
              </span>
            )}
          </span>
        );
        const style = { left: coords[index]?.left, top: coords[index]?.top, transform: 'translate(-50%, -50%)' };
        const label = `${SLOT_LABEL[slot]}: ${c ? `${c.name}, OVR ${ovr}${FIT_TEXT[fit]}` : 'vazio'}`;
        return onSlotClick ? (
          <button key={index} type="button" className="absolute" style={style} onClick={() => onSlotClick(index)} aria-label={label} aria-pressed={selectedSlot === index}>
            {content}
          </button>
        ) : (
          <div key={index} className="absolute" style={style} aria-label={label}>
            {content}
          </div>
        );
      })}
    </div>
  );
}
