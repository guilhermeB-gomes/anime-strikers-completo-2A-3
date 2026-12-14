import { Crown, Lock, LockOpen, MicOff, Mic, UserX } from 'lucide-react';
import { useGame } from '../socket/GameProvider';

/** Controles do líder. O servidor valida cada ação: este painel é só conveniência, não segurança. */
export function LeaderPanel() {
  const { room, kick, transferLeader, setLocked, setMuted } = useGame();
  if (!room || room.hostId !== room.youId) return null;
  const others = room.participants.filter((p) => !p.isBot && p.id !== room.youId);
  const inLobby = room.status === 'LOBBY';

  return (
    <details className="panel mb-4 p-3" data-testid="leader-panel">
      <summary className="flex cursor-pointer items-center gap-2 font-display text-base font-black">
        <Crown className="h-4 w-4 text-gold" aria-hidden="true" /> Painel do líder
      </summary>
      <div className="mt-3 space-y-3">
        <button type="button" className="btn btn-ghost" aria-pressed={room.locked} onClick={() => void setLocked(!room.locked)}>
          {room.locked ? <LockOpen className="h-4 w-4" aria-hidden="true" /> : <Lock className="h-4 w-4" aria-hidden="true" />}
          {room.locked ? 'Destrancar sala' : 'Trancar sala'}
        </button>
        {others.length === 0 ? (
          <p className="text-sm text-mist">Nenhum outro jogador na sala.</p>
        ) : (
          <ul className="space-y-2">
            {others.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-black/25 px-3 py-2">
                <span className="min-w-0 flex-1 truncate font-bold">{p.name}</span>
                <button type="button" className="btn btn-ghost !min-h-9 !px-3 text-xs" onClick={() => void transferLeader(p.id)} aria-label={`Transferir liderança para ${p.name}`}>
                  <Crown className="h-3.5 w-3.5" aria-hidden="true" /> Transferir
                </button>
                <button type="button" className="btn btn-ghost !min-h-9 !px-3 text-xs" aria-pressed={p.muted} onClick={() => void setMuted(p.id, !p.muted)} aria-label={`${p.muted ? 'Dessilenciar' : 'Silenciar'} ${p.name}`}>
                  {p.muted ? <Mic className="h-3.5 w-3.5" aria-hidden="true" /> : <MicOff className="h-3.5 w-3.5" aria-hidden="true" />}
                  {p.muted ? 'Dessilenciar' : 'Silenciar'}
                </button>
                {inLobby && (
                  <button type="button" className="btn btn-danger !min-h-9 !px-3 text-xs" onClick={() => void kick(p.id)} aria-label={`Expulsar ${p.name}`}>
                    <UserX className="h-3.5 w-3.5" aria-hidden="true" /> Expulsar
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}
