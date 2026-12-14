import { AlertTriangle } from 'lucide-react';
import type { WarningKind } from '@strikers/shared';
import { useCountdown } from '../hooks/useCountdown';
import { useGame } from '../socket/GameProvider';

const COPY: Record<WarningKind, { title: string; text: string; consequence: string }> = {
  LOBBY_READY: { title: 'Você ainda está aí?', text: 'Você está há um tempo sem clicar em "Pronto".', consequence: 'será removido da sala' },
  AUCTION_IDLE: { title: 'Você ainda está aí?', text: 'Você está inativo no leilão e ainda tem vagas para preencher.', consequence: 'um bot assumirá o seu time' },
  LINEUP: { title: 'Confirme sua escalação', text: 'O prazo para confirmar a escalação está acabando.', consequence: 'a escalação será confirmada automaticamente' },
};

/** Aviso de inatividade com contagem regressiva calculada pelo relógio do servidor. */
export function WarningModal() {
  const { room, clockOffset, confirmActivity, setReady, confirmLineup } = useGame();
  const me = room?.participants.find((p) => p.id === room.youId);
  const warning = me?.warning ?? null;
  const remaining = useCountdown(warning?.deadline ?? null, clockOffset, warning !== null);
  if (!warning) return null;
  const copy = COPY[warning.kind];
  const secs = Math.ceil(remaining / 1000);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" role="alertdialog" aria-modal="true" aria-labelledby="warn-title" aria-describedby="warn-text">
      <div className="panel pop-in w-full max-w-sm space-y-3 border-amber-400/70 p-5 text-center">
        <AlertTriangle className="mx-auto h-10 w-10 text-amber-300" aria-hidden="true" />
        <h2 id="warn-title" className="font-display text-xl font-black">
          {copy.title}
        </h2>
        <p id="warn-text" className="text-sm text-mist">
          {copy.text} Em <b className="text-lg text-amber-200" data-testid="warning-seconds">{secs}</b> s {copy.consequence}.
        </p>
        <div className="flex flex-col gap-2">
          {warning.kind === 'LOBBY_READY' && (
            <button type="button" className="btn btn-primary" onClick={() => void setReady(true)}>
              Estou pronto
            </button>
          )}
          {warning.kind === 'LINEUP' && (
            <button type="button" className="btn btn-primary" onClick={() => void confirmLineup()}>
              Confirmar escalação agora
            </button>
          )}
          <button type="button" className={`btn ${warning.kind === 'AUCTION_IDLE' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => void confirmActivity()}>
            Estou aqui
          </button>
        </div>
      </div>
    </div>
  );
}
