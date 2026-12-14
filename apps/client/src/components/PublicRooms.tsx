import { useCallback, useEffect, useState } from 'react';
import { Globe2, Lock, RefreshCw, Users } from 'lucide-react';
import { api, type PublicRoom } from '../services/api';

const STATUS_LABEL: Record<string, string> = { LOBBY: 'No saguão', AUCTION: 'Em leilão', TEAM_BUILDING: 'Montando times', TOURNAMENT: 'Campeonato' };

/** Lista de salas públicas (as privadas nunca aparecem). Atualiza sozinha a cada 5 s. */
export function PublicRooms({ onJoin, disabled }: { onJoin: (code: string) => void; disabled: boolean }) {
  const [rooms, setRooms] = useState<PublicRoom[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    api
      .publicRooms()
      .then((r) => {
        setRooms(r);
        setFailed(false);
      })
      .catch(() => setFailed(true));
  }, []);

  useEffect(() => {
    load();
    const id = window.setInterval(load, 5000);
    return () => window.clearInterval(id);
  }, [load]);

  return (
    <section className="panel p-5" aria-labelledby="public-title">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 id="public-title" className="flex items-center gap-2 font-display text-lg font-black">
          <Globe2 className="h-5 w-5 text-neon" aria-hidden="true" /> Salas públicas
        </h2>
        <button type="button" className="btn btn-ghost !min-h-9 !px-3 text-xs" onClick={load} aria-label="Atualizar lista de salas">
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Atualizar
        </button>
      </div>
      {failed && <p className="text-sm text-amber-200">Não foi possível carregar a lista agora.</p>}
      {rooms === null && !failed && <p className="text-sm text-mist">Carregando salas…</p>}
      {rooms?.length === 0 && <p className="text-sm text-mist">Nenhuma sala pública aberta. Crie uma e escolha "Pública"!</p>}
      {rooms && rooms.length > 0 && (
        <ul className="space-y-2" data-testid="public-rooms">
          {rooms.map((r) => (
            <li key={r.code} className="flex flex-wrap items-center gap-3 rounded-xl border border-line/70 bg-ink-800/60 px-3 py-2.5">
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 font-bold">
                  <span className="truncate">{r.name}</span>
                  {r.locked && <Lock className="h-3.5 w-3.5 shrink-0 text-amber-300" aria-label="Trancada" />}
                </span>
                <span className="text-xs text-mist">
                  {r.gameMode === 'FUTEBOL' ? 'Futebol' : 'Combate'} · {STATUS_LABEL[r.status] ?? r.status}
                </span>
              </span>
              <span className="flex items-center gap-1 text-sm font-bold tabular-nums" aria-label={`${r.humans} de ${r.humanCapacity} vagas de jogadores ocupadas`}>
                <Users className="h-4 w-4 text-neon" aria-hidden="true" />
                {r.humans}/{r.humanCapacity}
                {r.bots > 0 && <span className="ml-1 text-xs font-semibold text-violet-200">+{r.bots} bots</span>}
              </span>
              <button type="button" className="btn btn-primary !min-h-9 !px-4 text-sm" disabled={!r.joinable || disabled} onClick={() => onJoin(r.code)} aria-label={`Entrar na sala ${r.name}`}>
                {r.joinable ? 'Entrar' : r.locked ? 'Trancada' : r.humans >= r.humanCapacity ? 'Cheia' : 'Em andamento'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
