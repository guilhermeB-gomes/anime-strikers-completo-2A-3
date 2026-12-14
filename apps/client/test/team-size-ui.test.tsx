import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import {
  CHARACTERS,
  FORMATION_IDS,
  TEAM_FORMATIONS,
  TEAM_SIZE_PROFILES,
  autoLineupFor,
  computeLineupProfile,
  getCharacter,
  type Character,
  type FormationId,
  type ParticipantView,
  type RoomView,
  type TeamSize,
  type TeamView as TeamViewData,
} from '@strikers/shared';

const game = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock('../src/socket/GameProvider', () => ({ useGame: () => game.current }));

import { Pitch, slotCoords } from '../src/components/Pitch';
import { TeamSizeVote } from '../src/components/TeamSizeVote';
import { LobbyView } from '../src/pages/LobbyView';
import { TeamView } from '../src/pages/TeamView';
import { ToastProvider } from '../src/stores/toasts';

const ok = () => Promise.resolve({ ok: true as const, data: undefined });

const player = (id: string, over: Partial<ParticipantView> = {}): ParticipantView => ({
  id,
  name: id.toUpperCase(),
  isBot: false,
  botLevel: null,
  budget: 86,
  connected: true,
  isHost: false,
  roster: [],
  ready: false,
  muted: false,
  autopilot: false,
  lineupConfirmed: false,
  teamSizeVote: null,
  warning: null,
  ...over,
});

const makeRoom = (over: Partial<RoomView> = {}, participants?: ParticipantView[]): RoomView => ({
  code: 'ABCDE',
  name: 'Sala Teste',
  visibility: 'PUBLIC',
  gameMode: 'FUTEBOL',
  locked: false,
  serverNow: Date.now(),
  status: 'LOBBY',
  maxPlayers: 4,
  botSlots: 0,
  botLevel: 'NORMAL',
  hostId: 'lider',
  youId: 'lider',
  participants: participants ?? [player('lider', { isHost: true }), player('ana'), player('beto')],
  auctionIndex: 0,
  auctionTotal: 0,
  teamSize: 5,
  legacyRules: false,
  starters: 5,
  reserves: 1,
  rosterSize: 6,
  initialBudget: 86,
  availableTeamSizes: [5, 7, 11],
  teamSizeVotes: { 5: 0, 7: 0, 11: 0 },
  teamSizeTie: [],
  ...over,
});

describe('Pitch por formação', () => {
  it('cada uma das 9 formações desenha exatamente os seus slots, sem sobreposição', () => {
    for (const id of FORMATION_IDS) {
      const f = TEAM_FORMATIONS[id];
      const { unmount } = render(<Pitch formationId={id} lineup={Array(f.teamSize).fill(null)} onSlotClick={() => undefined} />);
      const group = screen.getByRole('group', { name: 'Escalação no campo' });
      expect(group).toHaveAttribute('data-formation', id);
      expect(within(group).getAllByRole('button')).toHaveLength(f.teamSize);
      const coords = slotCoords(id);
      expect(coords).toHaveLength(f.teamSize);
      expect(new Set(coords.map((c) => `${c.left}/${c.top}`)).size).toBe(f.teamSize); // nenhum slot em cima de outro
      for (const c of coords) {
        expect(parseFloat(c.left)).toBeGreaterThan(0);
        expect(parseFloat(c.left)).toBeLessThan(100);
      }
      unmount();
    }
  });

  it('ataque fica em cima e o goleiro embaixo; jogadores da mesma linha são espaçados igualmente', () => {
    const coords = slotCoords('4-3-3');
    const slots = TEAM_FORMATIONS['4-3-3'].slots;
    const topOf = (pos: string) => parseFloat(coords[slots.indexOf(pos as never)]?.top ?? '0');
    expect(topOf('ATA')).toBeLessThan(topOf('MEI'));
    expect(topOf('MEI')).toBeLessThan(topOf('ZAG'));
    expect(topOf('ZAG')).toBeLessThan(topOf('GOL'));
    const defenders = coords.filter((_, i) => slots[i] === 'ZAG').map((c) => parseFloat(c.left));
    expect(defenders).toEqual([20, 40, 60, 80]);
  });

  it('avisa posição vizinha e fora de posição no rótulo', () => {
    const find = (pos: string, skip = 0) => CHARACTERS.filter((c) => c.position === pos && c.secondaryPositions.length === 0)[skip] as Character;
    const lineup = [find('GOL').id, find('MEI').id, find('MEI', 1).id, find('MEI', 2).id, find('ZAG').id]; // MEI no slot ZAG (vizinha); ZAG no slot ATA (distante)
    render(<Pitch formationId="1-2-1" lineup={lineup} />);
    expect(screen.getByLabelText(/^Defesa: .*posição vizinha/)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Ataque: .*fora de posição/)).toBeInTheDocument();
  });
});

describe('votação do tamanho da equipe no lobby', () => {
  const setup = (room: RoomView) => {
    const voteTeamSize = vi.fn(ok);
    const chooseTeamSize = vi.fn(ok);
    game.current = { room, voteTeamSize, chooseTeamSize };
    render(<TeamSizeVote />);
    return { voteTeamSize, chooseTeamSize };
  };

  it('mostra os 3 tamanhos com elenco, orçamento, limite e formações', () => {
    setup(makeRoom());
    for (const size of [5, 7, 11] as const) {
      const p = TEAM_SIZE_PROFILES[size];
      const card = screen.getByTestId(`vote-${size}`);
      expect(card).toHaveTextContent(`${size} jogadores`);
      expect(card).toHaveTextContent(`${p.starters} titulares + ${p.reserves} reserva`);
      expect(card).toHaveTextContent(`Orçamento ${p.initialBudget} M`);
      expect(card).toHaveTextContent(`até ${p.maxParticipants} participantes`);
    }
    expect(screen.getByTestId('vote-11')).toHaveTextContent('4-4-2, 3-4-3, 4-3-3');
    expect(screen.getByTestId('team-size-current')).toHaveTextContent('Em vigor: 5 jogadores');
  });

  it('votar chama o servidor, e o voto do usuário aparece marcado com a contagem', async () => {
    const { voteTeamSize } = setup(makeRoom({ teamSize: 7, teamSizeVotes: { 5: 0, 7: 1, 11: 0 } }, [player('lider', { isHost: true, teamSizeVote: 7 }), player('ana')]));
    const mine = screen.getByRole('radio', { name: /^7 jogadores: 1 voto\(s\), seu voto/ });
    expect(mine).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(screen.getByTestId('vote-11'));
    expect(voteTeamSize).toHaveBeenCalledWith(11);
  });

  it('tamanho que não comporta os participantes fica desabilitado com explicação', () => {
    setup(makeRoom({ availableTeamSizes: [5, 7] }, [1, 2, 3, 4, 5].map((n) => player(`p${n}`, n === 1 ? { isHost: true } : {}))));
    expect(screen.getByTestId('vote-11')).toBeDisabled();
    expect(screen.getByTestId('vote-11')).toHaveTextContent('Não comporta 5 participantes');
    expect(screen.getByTestId('vote-7')).toBeEnabled();
  });

  it('empate: o anfitrião escolhe entre os empatados', async () => {
    const { chooseTeamSize } = setup(makeRoom({ teamSizeTie: [5, 7], teamSizeVotes: { 5: 1, 7: 1, 11: 0 } }));
    const box = screen.getByTestId('team-size-tie-host');
    expect(screen.getByTestId('team-size-current')).toHaveTextContent('(empate)');
    expect(within(box).queryByRole('button', { name: /11 jogadores/ })).toBeNull();
    await userEvent.click(within(box).getByRole('button', { name: 'Escolher 7 jogadores' }));
    expect(chooseTeamSize).toHaveBeenCalledWith(7);
  });

  it('empate: quem não é anfitrião só vê que o anfitrião vai decidir', () => {
    setup(makeRoom({ youId: 'ana', teamSizeTie: [5, 11], teamSizeVotes: { 5: 1, 7: 0, 11: 1 } }));
    expect(screen.getByTestId('team-size-tie-wait')).toHaveTextContent('anfitrião vai decidir');
    expect(screen.queryByTestId('team-size-tie-host')).toBeNull();
  });

  it('sala antiga: formato fixo 5+2 e 100 M, sem botões de voto', () => {
    setup(makeRoom({ legacyRules: true, starters: 5, reserves: 2, rosterSize: 7, initialBudget: 100 }));
    expect(screen.getByTestId('team-size-legacy')).toHaveTextContent('5 titulares + 2 reservas (7 personagens) e 100 M');
    expect(screen.queryByRole('radio')).toBeNull();
  });
});

describe('LobbyView', () => {
  const renderLobby = (room: RoomView) => {
    game.current = { room, leaveRoom: vi.fn(ok), startGame: vi.fn(ok), updateSettings: vi.fn(ok), setReady: vi.fn(ok), voteTeamSize: vi.fn(ok), chooseTeamSize: vi.fn(ok) };
    render(
      <MemoryRouter>
        <ToastProvider>
          <LobbyView />
        </ToastProvider>
      </MemoryRouter>,
    );
  };
  it('sala nova: votação visível e limite de 7 participantes', () => {
    renderLobby(makeRoom());
    expect(screen.getByTestId('team-size-vote')).toBeInTheDocument();
    expect(screen.getByLabelText(/Participantes \(2 a 7\)/)).toHaveAttribute('max', '7');
  });
  it('sala antiga: sem votação e limite de 8 participantes', () => {
    renderLobby(makeRoom({ legacyRules: true, maxPlayers: 8, starters: 5, reserves: 2, rosterSize: 7, initialBudget: 100 }));
    expect(screen.queryByTestId('team-size-vote')).toBeNull();
    expect(screen.getByTestId('team-size-legacy')).toBeInTheDocument();
    expect(screen.getByLabelText(/Participantes \(2 a 8\)/)).toHaveAttribute('max', '8');
  });
});

describe('TeamView por tamanho', () => {
  const rosterFor = (size: TeamSize, formation: FormationId, tweak?: (r: Character[]) => Character[], count: number = TEAM_SIZE_PROFILES[size].roster) => {
    const base = [...CHARACTERS].sort((a, b) => a.id.localeCompare(b.id));
    const keeper = base.filter((c) => c.position === 'GOL').slice(0, 1);
    const field = base.filter((c) => c.position !== 'GOL').slice(0, count - 1);
    const roster = tweak ? tweak([...keeper, ...field]) : [...keeper, ...field];
    const lineup = autoLineupFor(roster, formation);
    return { roster, lineup };
  };

  const mount = (size: TeamSize, formation: FormationId, opts: { legacy?: boolean; reservesOverride?: number; tweak?: (r: Character[]) => Character[]; lineup?: (string | null)[] } = {}) => {
    const prof = TEAM_SIZE_PROFILES[size];
    const reserves = opts.reservesOverride ?? prof.reserves;
    const { roster } = rosterFor(size, formation, opts.tweak, size + reserves);
    const fullRoster = roster.slice(0, size + reserves);
    const finalLineup = opts.lineup ?? autoLineupFor(fullRoster, formation);
    const team: TeamViewData = {
      participantId: 'lider',
      formation: TEAM_FORMATIONS[formation].style,
      formationId: formation,
      teamSize: size,
      lineup: finalLineup,
      roster: fullRoster.map((c) => ({ characterId: c.id, price: c.basePrice })),
      profile: computeLineupProfile(finalLineup.map((id) => (id ? getCharacter(id) : null)), formation),
    };
    const setLineup = vi.fn(ok);
    const confirmLineup = vi.fn(ok);
    const room = makeRoom(
      { status: 'TEAM_BUILDING', teamSize: size, starters: size, reserves, rosterSize: size + reserves, legacyRules: opts.legacy ?? false, initialBudget: opts.legacy ? 100 : prof.initialBudget },
      [player('lider', { isHost: true, roster: team.roster.map((r) => r.characterId), budget: 7 })],
    );
    game.current = { room, teams: [team], setLineup, startTournament: vi.fn(ok), confirmLineup };
    render(<TeamView />);
    return { setLineup, confirmLineup, team };
  };

  it.each([
    [5, '1-2-1', 1],
    [7, '2-2-2', 1],
    [11, '4-4-2', 2],
  ] as const)('%i jogadores: campo, 3 formações do tamanho, titulares e reservas', (size, formation, reserves) => {
    mount(size, formation as FormationId);
    expect(screen.getByRole('group', { name: 'Escalação no campo' })).toHaveAttribute('data-formation', formation);
    const radios = within(screen.getByRole('radiogroup', { name: 'Formação' })).getAllByRole('radio');
    expect(radios).toHaveLength(3);
    expect(radios.filter((r) => r.getAttribute('aria-checked') === 'true')).toHaveLength(1);
    expect(screen.getByTestId('starters-title')).toHaveTextContent(`Titulares (${size}/${size})`);
    expect(screen.getByTestId('reserves-title')).toHaveTextContent(`Reservas (${reserves}/${reserves})`);
    expect(screen.getByRole('heading', { name: new RegExp(`Seu elenco \\(${size + reserves}/${size + reserves}\\): ${size} titulares \\+ ${reserves} reserva`) })).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Titulares' }).querySelectorAll(':scope > li')).toHaveLength(size);
    expect(screen.getByRole('list', { name: 'Reservas' }).querySelectorAll(':scope > li')).toHaveLength(reserves);
    expect(screen.getByRole('button', { name: 'Confirmar escalação' })).toBeEnabled();
  });

  it('trocar a formação redesenha o campo e salva com o id da formação nova', async () => {
    const { setLineup, team } = mount(11, '4-4-2');
    await userEvent.click(within(screen.getByRole('radiogroup', { name: 'Formação' })).getByRole('radio', { name: /4-3-3/ }));
    expect(screen.getByRole('group', { name: 'Escalação no campo' })).toHaveAttribute('data-formation', '4-3-3');
    expect(screen.getByText('Alterações não salvas')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Salvar escalação/ }));
    expect(setLineup).toHaveBeenCalledTimes(1);
    const [formation, lineup] = setLineup.mock.calls[0] as unknown as [string, (string | null)[]];
    expect(formation).toBe('4-3-3');
    expect(lineup).toHaveLength(11);
    expect(new Set(lineup)).toEqual(new Set(team.lineup)); // mesmos titulares
  });

  it('jogador de linha no gol (com goleiro no elenco) mostra erro e bloqueia salvar e confirmar', async () => {
    const { roster } = rosterFor(5, '1-2-1');
    const keeper = roster[0] as Character;
    const bad = [roster[1], roster[2], roster[3], roster[4], keeper].map((c) => (c as Character).id); // goleiro na linha, linha no gol
    mount(5, '1-2-1', { lineup: bad });
    expect(screen.getByTestId('lineup-error')).toHaveTextContent(/goleiro/);
    expect(screen.getByRole('button', { name: 'Confirmar escalação' })).toBeDisabled();
  });

  it('posição vizinha avisa sem perda de sinergia; posição distante avisa penalidade', () => {
    const find = (pos: string, skip = 0) => CHARACTERS.filter((c) => c.position === pos && c.secondaryPositions.length === 0)[skip] as Character;
    const roster = [find('GOL'), find('MEI'), find('MEI', 1), find('MEI', 2), find('ZAG'), find('ATA')];
    mount(5, '1-2-1', { tweak: () => roster, lineup: [roster[0], roster[1], roster[2], roster[3], roster[4]].map((c) => (c as Character).id) });
    // MEI no slot ZAG = vizinha; ZAG no slot ATA = distante
    expect(document.querySelector('[data-warning="POSITION_NEIGHBOR"]')).toHaveTextContent('Sem perda de sinergia');
    expect(document.querySelector('[data-warning="POSITION_DISTANT"]')).toBeInTheDocument();
    expect(screen.getByText(/Cada posição distante tira 2 pontos de sinergia/)).toBeInTheDocument();
  });

  it('escalação incompleta pede os titulares do tamanho e bloqueia a confirmação', () => {
    const { roster } = rosterFor(7, '2-2-2');
    const partial = autoLineupFor(roster, '2-2-2').map((id, i) => (i === 3 ? null : id));
    mount(7, '2-2-2', { lineup: partial });
    expect(screen.getByRole('button', { name: 'Confirmar escalação' })).toBeDisabled();
    expect(screen.getByTestId('lineup-status')).toHaveTextContent('Preencha os 7 titulares para confirmar.');
  });

  it('sala antiga (5 titulares + 2 reservas) continua funcionando', () => {
    mount(5, '1-2-1', { legacy: true, reservesOverride: 2 });
    expect(screen.getByTestId('reserves-title')).toHaveTextContent('Reservas (2/2)');
    expect(screen.getByRole('heading', { name: /Seu elenco \(7\/7\): 5 titulares \+ 2 reservas/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirmar escalação' })).toBeEnabled();
  });
});
