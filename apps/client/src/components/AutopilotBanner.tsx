import { Bot } from 'lucide-react';
import { useGame } from '../socket/GameProvider';

export function AutopilotBanner() {
  const { room, resumeControl } = useGame();
  const me = room?.participants.find((p) => p.id === room.youId);
  if (!me?.autopilot) return null;
  return (
    <div className="mb-4 flex flex-col items-center justify-between gap-2 rounded-xl border border-violet/60 bg-violet/15 px-4 py-3 sm:flex-row" role="status" data-testid="autopilot-banner">
      <p className="flex items-center gap-2 text-sm font-semibold">
        <Bot className="h-5 w-5 text-violet-200" aria-hidden="true" /> Um bot está controlando o seu time. Ele respeita seu orçamento e suas vagas.
      </p>
      <button type="button" className="btn btn-primary !min-h-10" onClick={() => void resumeControl()}>
        Retomar controle
      </button>
    </div>
  );
}
