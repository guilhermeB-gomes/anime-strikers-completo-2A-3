import { CHAT_MAX_LENGTH } from './constants';

export type ChatRejection = 'EMPTY' | 'TOO_LONG' | 'LINK' | 'PHONE';

export type ChatCheck = { ok: true; text: string; masked: boolean } | { ok: false; reason: ChatRejection; message: string };

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', $: 's', '!': 'i' };

/** minúsculas, sem acento, leetspeak → letras. */
function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[013457@$!]/g, (c) => LEET[c] ?? c);
}

const collapse = (s: string) => s.replace(/(.)\1+/g, '$1');

/**
 * Lista inicial de moderação (palavrões, discurso de ódio e crimes). É deliberadamente curta e extensível:
 * `EXACT` casa a palavra inteira; `ROOTS` casa o radical em qualquer parte da palavra.
 * Nenhuma lista cobre tudo; revise e amplie conforme o uso real.
 */
export const BLOCKLIST = {
  exact: ['fdp', 'pqp', 'vsf', 'tnc', 'puta', 'puto', 'bosta', 'merda', 'porra', 'cuzao', 'cu', 'nazi', 'kkk', 'nigger', 'fuck', 'shit', 'bitch'],
  roots: ['caralho', 'buceta', 'arrombad', 'foder', 'fodid', 'fodase', 'viado', 'retardad', 'nazist', 'estupr', 'pedofil', 'assassin', 'sequestr', 'terroris', 'cocaina', 'latrocin', 'homicid', 'genocid', 'fucker', 'motherfuck'],
};
const EXACT = new Set(BLOCKLIST.exact.map((w) => collapse(normalize(w))));
const ROOTS = BLOCKLIST.roots.map((w) => collapse(normalize(w)));

const LINK_PATTERNS = [
  /https?\s*:\s*\/\s*\//i,
  /\bwww\s*\./i,
  /\b[a-z0-9-]{2,}\s*\.\s*(com|net|org|br|gg|io|me|xyz|tv|ly|co|app|dev|info|link|gl|be|to|cc|ru)\b/i,
  /\b(ponto|dot)\s*(com|net|org|br|gg)\b/i,
  /\b(discord|t)\s*\.\s*(gg|me)\b/i,
];

function hasPhoneNumber(text: string): boolean {
  // sequência de dígitos que pode ter espaços, pontos, hífens ou parênteses no meio
  for (const run of text.match(/\+?\d[\d\s().-]{6,}\d/g) ?? []) {
    if (run.replace(/\D/g, '').length >= 8) return true;
  }
  return false;
}

function isOffensiveToken(token: string): boolean {
  const norm = collapse(normalize(token).replace(/[^a-z]/g, ''));
  if (norm.length === 0) return false;
  return EXACT.has(norm) || ROOTS.some((root) => norm.includes(root));
}

/** Valida e higieniza uma mensagem. Links e telefones são BLOQUEADOS; ofensas são MASCARADAS com asteriscos. */
export function moderateChat(raw: string): ChatCheck {
  const text = raw.replace(/\s+/g, ' ').trim();
  if (text.length === 0) return { ok: false, reason: 'EMPTY', message: 'Digite uma mensagem.' };
  if (text.length > CHAT_MAX_LENGTH) return { ok: false, reason: 'TOO_LONG', message: `Máximo de ${CHAT_MAX_LENGTH} caracteres.` };
  const compact = text.toLowerCase();
  if (LINK_PATTERNS.some((p) => p.test(compact))) return { ok: false, reason: 'LINK', message: 'Links não são permitidos no chat.' };
  if (hasPhoneNumber(text)) return { ok: false, reason: 'PHONE', message: 'Não compartilhe números de telefone.' };

  let masked = false;
  const out = text
    .split(' ')
    .map((token) => {
      if (!isOffensiveToken(token)) return token;
      masked = true;
      return '*'.repeat(Math.max(3, token.length));
    })
    .join(' ');
  return { ok: true, text: out, masked };
}
