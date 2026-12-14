import { Crown, Users } from 'lucide-react';
import { TEAM_SIZES, TEAM_SIZE_PROFILES, formationsFor, type TeamSize } from '@strikers/shared';
import { useGame } from '../socket/GameProvider';

/** Votação do tamanho da equipe no lobby (5, 7 ou 11 jogadores). Salas do Marco 1 mostram só o formato fixo. */
export function TeamSizeVote() {
  const { room, voteTeamSize, chooseTeamSize } = useGame();
  if (!room) return null;

  if (room.legacyRules) {
    return (
      <section className="panel space-y-2 p-5" aria-labelledby="size-title" data-testid="team-size-legacy">
        <h2 id="size-title" className="font-display text-lg font-black">
          Tamanho da equipe
        </h2>
        <p className="text-sm text-mist">
          Sala no formato antigo: {room.starters} titulares + {room.reserves} reservas ({room.rosterSize} personagens) e {room.initialBudget} M para cada técnico. Não há votação.
        </p>
      </section>
    );
  }

  const isHost = room.hostId === room.youId;
  const me = room.participants.find((p) => p.id === room.youId);
  const tie = room.teamSizeTie;
  const humans = room.participants.filter((p) => !p.isBot).length;
  const bots = room.participants.length - humans;
  const sizeLabel = (s: TeamSize) => `${s} jogadores`;

  return (
    <section className="panel space-y-3 p-5" aria-labelledby="size-title" data-testid="team-size-vote">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="size-title" className="flex items-center gap-2 font-display text-lg font-black">
          <Users className="h-5 w-5 text-neon" aria-hidden="true" /> Tamanho da equipe
        </h2>
        <span className="rounded-full bg-neon/15 px-3 py-1 text-xs font-black text-neon" data-testid="team-size-current">
          Em vigor: {sizeLabel(room.teamSize)}
          {tie.length > 0 ? ' (empate)' : ''}
        </span>
      </div>
      <p className="text-xs text-mist">
        Cada participante vota uma vez; vence a maioria e, em empate, o anfitrião decide. Sem votos vale {sizeLabel(5)}. Entrar ou sair reinicia a votação, e o resultado fica fixo ao iniciar o leilão.
        {bots > 0 && ' Os bots acompanham a preferência dos humanos e não desempatam.'}
      </p>
      <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Voto no tamanho da equipe">
        {TEAM_SIZES.map((size) => {
          const p = TEAM_SIZE_PROFILES[size];
          const available = room.availableTeamSizes.includes(size);
          const mine = me?.teamSizeVote === size;
          const leading = room.teamSize === size && tie.length === 0;
          return (
            <button
              key={size}
              type="button"
              role="radio"
              aria-checked={mine}
              disabled={!available}
              aria-label={`${sizeLabel(size)}: ${room.teamSizeVotes[size]} voto(s)${mine ? ', seu voto' : ''}${available ? '' : ', indisponível'}`}
              onClick={() => void voteTeamSize(size)}
              className={`rounded-xl border p-3 text-left transition ${mine ? 'border-neon bg-neon/15' : 'border-line/70 bg-ink-800/60 hover:border-neon/60'} ${leading ? 'ring-1 ring-gold/70' : ''} disabled:cursor-not-allowed disabled:opacity-50`}
              data-testid={`vote-${size}`}
            >
              <span className="flex items-center justify-between font-display text-lg font-black">
                {sizeLabel(size)}
                <span className="rounded bg-black/40 px-2 text-sm tabular-nums text-gold">{room.teamSizeVotes[size]}</span>
              </span>
              <span className="block text-xs text-mist">
                {p.starters} titulares + {p.reserves} reserva{p.reserves > 1 ? 's' : ''} · elenco {p.roster}
              </span>
              <span className="block text-xs text-mist">Orçamento {p.initialBudget} M · até {p.maxParticipants} participantes</span>
              <span className="mt-1 block text-[11px] text-mist">Formações: {formationsFor(size).map((f) => f.label).join(', ')}</span>
              {!available && <span className="mt-1 block text-[11px] font-bold text-amber-200">Não comporta {room.participants.length} participantes</span>}
              {mine && <span className="mt-1 block text-[11px] font-bold text-neon">Seu voto</span>}
            </button>
          );
        })}
      </div>
      {tie.length > 0 &&
        (isHost ? (
          <div className="space-y-2 rounded-xl border border-amber-400/50 bg-amber-500/10 p-3" role="alert" data-testid="team-size-tie-host">
            <p className="flex items-center gap-2 text-sm font-bold text-amber-100">
              <Crown className="h-4 w-4" aria-hidden="true" /> Empate na votação: escolha o tamanho para continuar.
            </p>
            <div className="flex flex-wrap gap-2">
              {tie.map((size) => (
                <button key={size} type="button" className="btn btn-gold" onClick={() => void chooseTeamSize(size)}>
                  Escolher {sizeLabel(size)}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <p className="rounded-xl border border-amber-400/50 bg-amber-500/10 p-3 text-sm font-bold text-amber-100" role="status" data-testid="team-size-tie-wait">
            Empate na votação ({tie.map(sizeLabel).join(' ou ')}): o anfitrião vai decidir.
          </p>
        ))}
    </section>
  );
}
