import { useEffect, useRef, useState, type FormEvent } from 'react';
import { MessageCircle, Send, X } from 'lucide-react';
import { CHAT_MAX_LENGTH } from '@strikers/shared';
import { useGame } from '../socket/GameProvider';

/** Chat da sala. Fica recolhido num botão flutuante (com contador de novas mensagens) para não ocupar a tela de jogo. */
export function ChatDock() {
  const { room, chat, sendChat } = useGame();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [seen, setSeen] = useState(0);
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    if (open) setSeen(chat.length);
  }, [open, chat.length]);
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chat.length, open]);

  if (!room) return null;
  const me = room.participants.find((p) => p.id === room.youId);
  const muted = me?.muted === true;
  const unread = Math.max(0, chat.length - seen);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const value = text.trim();
    if (!value || muted) return;
    const res = await sendChat(value);
    if (res.ok) setText('');
  };

  return (
    <div className="fixed bottom-3 right-3 z-30 flex flex-col items-end gap-2">
      {open && (
        <section className="panel pop-in flex h-[min(26rem,60vh)] w-[min(22rem,calc(100vw-1.5rem))] flex-col p-3" aria-label="Chat da sala">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="font-display text-base font-black">Chat</h2>
            <button type="button" className="rounded p-1 text-mist hover:text-white" aria-label="Minimizar chat" onClick={() => setOpen(false)}>
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <ol ref={listRef} className="flex-1 space-y-1 overflow-y-auto pr-1 text-sm" role="log" aria-live="polite" aria-label="Mensagens">
            {chat.length === 0 && <li className="text-mist">Nenhuma mensagem ainda. Diga oi!</li>}
            {chat.map((m) => (
              <li key={m.id} className={`rounded px-2 py-1 ${m.participantId === room.youId ? 'bg-neon/15' : 'bg-black/25'}`}>
                <span className="font-bold text-neon">{m.name}</span>
                <span className="text-mist">: </span>
                <span className="break-words">{m.text}</span>
              </li>
            ))}
          </ol>
          <form className="mt-2 space-y-1" onSubmit={(e) => void submit(e)}>
            <div className="flex gap-2">
              <label className="sr-only" htmlFor="chat-input">
                Mensagem
              </label>
              <input id="chat-input" className="input !min-h-10" value={text} maxLength={CHAT_MAX_LENGTH} disabled={muted} autoComplete="off" placeholder={muted ? 'Você foi silenciado' : 'Escreva uma mensagem'} onChange={(e) => setText(e.target.value)} />
              <button type="submit" className="btn btn-primary !min-h-10 !px-3" disabled={muted || text.trim().length === 0} aria-label="Enviar mensagem">
                <Send className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <p className="text-right text-[11px] text-mist">
              {text.length}/{CHAT_MAX_LENGTH} · sem links nem telefones
            </p>
          </form>
        </section>
      )}
      <button type="button" className="btn btn-ghost relative !min-h-12 !min-w-12 !rounded-full !p-0 shadow-lg" aria-label={open ? 'Fechar chat' : `Abrir chat${unread > 0 ? `, ${unread} novas mensagens` : ''}`} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <MessageCircle className="h-5 w-5" aria-hidden="true" />
        {unread > 0 && !open && <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-magenta px-1 text-[11px] font-black text-white">{unread > 9 ? '9+' : unread}</span>}
      </button>
    </div>
  );
}
