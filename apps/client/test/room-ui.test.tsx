import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatMessageView, ParticipantView, RoomView } from '@strikers/shared';

const game = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock('../src/socket/GameProvider', () => ({ useGame: () => game.current }));

import { AutopilotBanner } from '../src/components/AutopilotBanner';
import { ChatDock } from '../src/components/ChatDock';
import { LeaderPanel } from '../src/components/LeaderPanel';
import { PublicRooms } from '../src/components/PublicRooms';
import { WarningModal } from '../src/components/WarningModal';

const player = (id: string, over: Partial<ParticipantView> = {}): ParticipantView => ({
  id,
  name: id.toUpperCase(),
  isBot: false,
  botLevel: null,
  budget: 100,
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

const makeRoom = (over: Partial<RoomView> = {}, participants: ParticipantView[] = [player('lider', { isHost: true, ready: true }), player('ana'), player('beto')]): RoomView => ({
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
  participants,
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

const ok = () => Promise.resolve({ ok: true as const, data: undefined });
const actions = () => ({
  sendChat: vi.fn(ok),
  kick: vi.fn(ok),
  transferLeader: vi.fn(ok),
  setLocked: vi.fn(ok),
  setMuted: vi.fn(ok),
  resumeControl: vi.fn(ok),
  confirmActivity: vi.fn(ok),
  confirmLineup: vi.fn(ok),
  setReady: vi.fn(ok),
});

beforeEach(() => {
  game.current = { room: makeRoom(), chat: [], clockOffset: 0, ...actions() };
});

describe('ChatDock', () => {
  const msg = (id: string, text: string, participantId = 'ana'): ChatMessageView => ({ id, participantId, name: participantId.toUpperCase(), text, at: 1, masked: false });

  it('começa recolhido, mostra novas mensagens no botão e abre com histórico', async () => {
    game.current = { ...game.current, chat: [msg('1', 'oi time'), msg('2', 'bora')] };
    render(<ChatDock />);
    const toggle = screen.getByRole('button', { name: 'Abrir chat, 2 novas mensagens' });
    expect(screen.queryByRole('log')).toBeNull();
    await userEvent.click(toggle);
    const log = screen.getByRole('log', { name: 'Mensagens' });
    expect(log).toHaveTextContent('ANA: oi time');
    expect(log).toHaveTextContent('ANA: bora');
    expect(screen.getByRole('button', { name: 'Fechar chat' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('envia a mensagem, limpa o campo, limita a 120 e mostra o contador', async () => {
    render(<ChatDock />);
    await userEvent.click(screen.getByRole('button', { name: /Abrir chat/ }));
    const input = screen.getByLabelText('Mensagem');
    expect(input).toHaveAttribute('maxlength', '120');
    const send = screen.getByRole('button', { name: 'Enviar mensagem' });
    expect(send).toBeDisabled();
    await userEvent.type(input, 'boa sorte!');
    expect(screen.getByText(/10\/120/)).toBeInTheDocument();
    await userEvent.click(send);
    expect((game.current.sendChat as ReturnType<typeof vi.fn>).mock.calls[0]).toEqual(['boa sorte!']);
    await waitFor(() => expect(input).toHaveValue(''));
  });

  it('mantém o texto quando o servidor recusa e bloqueia o campo para silenciados', async () => {
    (game.current.sendChat as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ ok: false, error: { code: 'CHAT_BLOCKED', message: 'Links não são permitidos no chat.' } });
    const { rerender } = render(<ChatDock />);
    await userEvent.click(screen.getByRole('button', { name: /Abrir chat/ }));
    await userEvent.type(screen.getByLabelText('Mensagem'), 'x.com');
    await userEvent.click(screen.getByRole('button', { name: 'Enviar mensagem' }));
    expect(screen.getByLabelText('Mensagem')).toHaveValue('x.com');

    game.current = { ...game.current, room: makeRoom({}, [player('lider', { isHost: true }), player('ana', { muted: true })]), chat: [] };
    game.current = { ...game.current, room: makeRoom({ youId: 'ana' }, [player('lider', { isHost: true }), player('ana', { muted: true })]) };
    rerender(<ChatDock />);
    expect(screen.getByLabelText('Mensagem')).toBeDisabled();
    expect(screen.getByPlaceholderText('Você foi silenciado')).toBeInTheDocument();
  });
});

describe('LeaderPanel', () => {
  it('só aparece para o líder', () => {
    game.current = { ...game.current, room: makeRoom({ youId: 'ana' }) };
    const { container } = render(<LeaderPanel />);
    expect(container).toBeEmptyDOMElement();
  });

  it('o líder tranca a sala e age sobre cada jogador (bots ficam de fora)', async () => {
    const participants = [player('lider', { isHost: true }), player('ana'), player('beto', { muted: true }), player('bot1', { isBot: true })];
    game.current = { ...game.current, room: makeRoom({}, participants) };
    render(<LeaderPanel />);
    await userEvent.click(screen.getByText('Painel do líder'));
    expect(screen.queryByLabelText(/bot1/i)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Trancar sala' }));
    expect(game.current.setLocked).toHaveBeenCalledWith(true);
    await userEvent.click(screen.getByRole('button', { name: 'Transferir liderança para ANA' }));
    expect(game.current.transferLeader).toHaveBeenCalledWith('ana');
    await userEvent.click(screen.getByRole('button', { name: 'Silenciar ANA' }));
    expect(game.current.setMuted).toHaveBeenCalledWith('ana', true);
    await userEvent.click(screen.getByRole('button', { name: 'Dessilenciar BETO' }));
    expect(game.current.setMuted).toHaveBeenCalledWith('beto', false);
    await userEvent.click(screen.getByRole('button', { name: 'Expulsar ANA' }));
    expect(game.current.kick).toHaveBeenCalledWith('ana');
  });

  it('expulsar só existe no saguão; sala trancada mostra "Destrancar"', async () => {
    game.current = { ...game.current, room: makeRoom({ status: 'AUCTION', locked: true }) };
    render(<LeaderPanel />);
    await userEvent.click(screen.getByText('Painel do líder'));
    expect(screen.queryByRole('button', { name: /Expulsar/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Destrancar sala' })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('WarningModal', () => {
  afterEach(() => vi.useRealTimers());
  const withWarning = (kind: 'LOBBY_READY' | 'AUCTION_IDLE' | 'LINEUP', inMs = 10_000, offset = 0) => {
    const warning = { kind, deadline: Date.now() + offset + inMs };
    game.current = { ...game.current, clockOffset: offset, room: makeRoom({ youId: 'ana' }, [player('lider', { isHost: true }), player('ana', { warning })]) };
  };

  it('não aparece sem aviso', () => {
    const { container } = render(<WarningModal />);
    expect(container).toBeEmptyDOMElement();
  });

  it('mostra a contagem regressiva pelo relógio do servidor e atualiza a cada segundo', () => {
    vi.useFakeTimers({ now: 5_000_000 });
    withWarning('AUCTION_IDLE', 10_000, 3_000); // navegador 3 s atrasado em relação ao servidor
    render(<WarningModal />);
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(screen.getByTestId('warning-seconds')).toHaveTextContent('10');
    act(() => void vi.advanceTimersByTime(4_000));
    expect(screen.getByTestId('warning-seconds')).toHaveTextContent('6');
    expect(screen.getByText(/um bot assumirá o seu time/)).toBeInTheDocument();
  });

  it('cada tipo de aviso oferece a ação certa', async () => {
    withWarning('LOBBY_READY');
    const a = render(<WarningModal />);
    expect(screen.getByText(/será removido da sala/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Estou pronto' }));
    expect(game.current.setReady).toHaveBeenCalledWith(true);
    await userEvent.click(screen.getByRole('button', { name: 'Estou aqui' }));
    expect(game.current.confirmActivity).toHaveBeenCalled();
    a.unmount();

    withWarning('LINEUP');
    render(<WarningModal />);
    expect(screen.getByText(/confirmada automaticamente/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar escalação agora' }));
    expect(game.current.confirmLineup).toHaveBeenCalled();
  });
});

describe('AutopilotBanner', () => {
  it('só aparece com o bot no controle e permite retomar', async () => {
    const { container, rerender } = render(<AutopilotBanner />);
    expect(container).toBeEmptyDOMElement();
    game.current = { ...game.current, room: makeRoom({ youId: 'ana' }, [player('lider', { isHost: true }), player('ana', { autopilot: true })]) };
    rerender(<AutopilotBanner />);
    expect(screen.getByTestId('autopilot-banner')).toHaveTextContent('Um bot está controlando o seu time');
    await userEvent.click(screen.getByRole('button', { name: 'Retomar controle' }));
    expect(game.current.resumeControl).toHaveBeenCalled();
  });
});

describe('PublicRooms', () => {
  afterEach(() => vi.unstubAllGlobals());
  const rooms = [
    { code: 'AAAAA', name: 'Sala dos Brabos', gameMode: 'FUTEBOL', status: 'LOBBY', humans: 1, humanCapacity: 4, maxPlayers: 4, bots: 0, locked: false, joinable: true },
    { code: 'BBBBB', name: 'Trancada', gameMode: 'FUTEBOL', status: 'LOBBY', humans: 2, humanCapacity: 4, maxPlayers: 5, bots: 1, locked: true, joinable: false },
    { code: 'CCCCC', name: 'Rolando', gameMode: 'FUTEBOL', status: 'AUCTION', humans: 2, humanCapacity: 2, maxPlayers: 2, bots: 0, locked: false, joinable: false },
  ];

  it('lista as salas com vagas e só deixa entrar nas que estão abertas', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ rooms }) })));
    const onJoin = vi.fn();
    render(<PublicRooms onJoin={onJoin} disabled={false} />);
    const list = await screen.findByTestId('public-rooms');
    expect(list.querySelectorAll('li')).toHaveLength(3);
    expect(screen.getByLabelText('1 de 4 vagas de jogadores ocupadas')).toBeInTheDocument();
    expect(screen.getByText('+1 bots')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Entrar na sala Trancada' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Entrar na sala Rolando' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Entrar na sala Sala dos Brabos' }));
    expect(onJoin).toHaveBeenCalledWith('AAAAA');
  });

  it('mostra mensagem quando não há salas e quando a lista falha; respeita "disabled"', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ rooms: [] }) })));
    const a = render(<PublicRooms onJoin={() => undefined} disabled={false} />);
    expect(await screen.findByText(/Nenhuma sala pública aberta/)).toBeInTheDocument();
    a.unmount();

    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('offline'))));
    const b = render(<PublicRooms onJoin={() => undefined} disabled={false} />);
    expect(await screen.findByText(/Não foi possível carregar a lista/)).toBeInTheDocument();
    b.unmount();

    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ rooms }) })));
    render(<PublicRooms onJoin={() => undefined} disabled />);
    expect(await screen.findByRole('button', { name: 'Entrar na sala Sala dos Brabos' })).toBeDisabled();
  });
});
