import { describe, expect, it } from 'vitest';
import { CHAT_MAX_LENGTH, chatSendSchema, moderateChat, roomCreateSchema } from '../src';

const reason = (t: string) => {
  const r = moderateChat(t);
  return r.ok ? 'ok' : r.reason;
};

describe('moderateChat', () => {
  it('aceita mensagem normal, tira espaços extras e respeita o limite de 120 caracteres', () => {
    expect(moderateChat('  boa   sorte  pessoal! ')).toEqual({ ok: true, text: 'boa sorte pessoal!', masked: false });
    expect(moderateChat('a'.repeat(CHAT_MAX_LENGTH)).ok).toBe(true);
    expect(reason('a'.repeat(CHAT_MAX_LENGTH + 1))).toBe('TOO_LONG');
    expect(reason('   ')).toBe('EMPTY');
  });

  it('bloqueia links em várias formas', () => {
    for (const t of ['entra em https://x.com/abc', 'www.site.com', 'olha meusite.com.br', 'discord.gg/abc', 'meu site ponto com', 'http : // oi', 'site . net']) {
      expect(reason(t), t).toBe('LINK');
    }
    expect(reason('vamos jogar, a bola.')).toBe('ok');
    expect(reason('lance de 12 M agora')).toBe('ok');
  });

  it('bloqueia telefones, mesmo com separadores, mas deixa números pequenos de jogo', () => {
    for (const t of ['me liga 11999998888', 'zap (11) 99999-8888', '+55 11 99999 8888', '1 1 9 9 9 9 9 8 8 8 8'.replace(/ /g, '-')]) {
      expect(reason(t), t).toBe('PHONE');
    }
    expect(reason('dei 15 e depois 20')).toBe('ok');
    expect(reason('placar 3 x 2, rodada 12')).toBe('ok');
  });

  it('mascara ofensas, discurso de ódio e termos de crime, inclusive com leetspeak e letras repetidas', () => {
    const r = moderateChat('que merda de lance');
    expect(r).toEqual({ ok: true, text: 'que ***** de lance', masked: true });
    expect(moderateChat('p0rr4 mano')).toMatchObject({ ok: true, masked: true, text: '***** mano' });
    expect(moderateChat('meeerdaaa')).toMatchObject({ masked: true });
    expect(moderateChat('vou estuprar')).toMatchObject({ masked: true });
    expect(moderateChat('nazista')).toMatchObject({ masked: true });
    const clean = moderateChat('o cuidado com o curso e a cultura');
    expect(clean).toMatchObject({ masked: false });
  });
});

describe('schemas de sala v2', () => {
  it('nome, visibilidade e modo são opcionais e validados', () => {
    const base = { mode: 'multi', maxPlayers: 4, botSlots: 0, botLevel: 'NORMAL' } as const;
    expect(roomCreateSchema.safeParse(base).success).toBe(true);
    expect(roomCreateSchema.safeParse({ ...base, name: 'Sala dos Brabos', visibility: 'PUBLIC', gameMode: 'FUTEBOL' }).success).toBe(true);
    expect(roomCreateSchema.safeParse({ ...base, name: 'a' }).success).toBe(false);
    expect(roomCreateSchema.safeParse({ ...base, name: 'x'.repeat(31) }).success).toBe(false);
    expect(roomCreateSchema.safeParse({ ...base, name: '<script>' }).success).toBe(false);
    expect(roomCreateSchema.safeParse({ ...base, visibility: 'SECRETA' }).success).toBe(false);
    expect(roomCreateSchema.safeParse({ ...base, gameMode: 'RPG' }).success).toBe(false);
  });
  it('chat:send aceita texto cru e rejeita payload gigante', () => {
    expect(chatSendSchema.safeParse({ text: 'oi' }).success).toBe(true);
    expect(chatSendSchema.safeParse({ text: 'x'.repeat(5000) }).success).toBe(false);
    expect(chatSendSchema.safeParse({ text: 5 }).success).toBe(false);
  });
});
