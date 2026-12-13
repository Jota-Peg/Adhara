import { getLanguage } from './i18n';
import { ptBR, ptBRServer } from './i18n/pt-BR';
import { formatNumber, formatText } from './i18n/translate';
import type { Language, Pack } from './i18n/translate';

export type ServerParam = string | number | boolean | null | ServerPhrase | { number: number };

export type ServerPhrase = {
  phrase: string;
  params?: Record<string, ServerParam>;
  earlier?: string;
};

export type ServerPacks = readonly Pack[];
const packs: Record<Language, ServerPacks | undefined> = { en: undefined, pt: [ptBRServer, ptBR] };
const EARLIER: Language = 'pt';

function own(found: ServerPacks | undefined, key: string) {
  for (const pack of found ?? [])
    if (Object.hasOwn(pack, key) && typeof pack[key] === 'string') return pack[key];
  return undefined;
}

const isPhrase = (value: unknown): value is ServerPhrase =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as { phrase?: unknown }).phrase === 'string';

const isNumber = (value: unknown): value is { number: number } =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as { number?: unknown }).number === 'number';

const PLACEHOLDER = /\{([A-Za-z]\w*)\}/g;
const MAX_DEPTH = 8;

const paramsOf = (phrase: ServerPhrase): Record<string, ServerParam> =>
  typeof phrase.params === 'object' && phrase.params !== null && !Array.isArray(phrase.params)
    ? phrase.params
    : {};

function wellFormed(phrase: ServerPhrase, depth = 0): boolean {
  if (depth > MAX_DEPTH) return false;
  const params = paramsOf(phrase);
  for (const [, name] of phrase.phrase.matchAll(PLACEHOLDER)) {
    const value = Object.hasOwn(params, name) ? params[name] : undefined;
    if (
      !(
        typeof value === 'string' ||
        typeof value === 'boolean' ||
        (typeof value === 'number' && Number.isFinite(value)) ||
        (isNumber(value) && Number.isFinite(value.number)) ||
        (isPhrase(value) && wellFormed(value, depth + 1))
      )
    )
      return false;
  }
  return true;
}

export function wordPhrase(
  language: Language,
  pack: ServerPacks | undefined,
  phrase: ServerPhrase,
  depth = 0,
): string {
  if (language === EARLIER && typeof phrase.earlier === 'string') return phrase.earlier;
  const values: Record<string, string> = {};
  for (const [name, value] of Object.entries(paramsOf(phrase)))
    values[name] = isNumber(value)
      ? formatNumber(language, value.number)
      : isPhrase(value)
        ? depth < MAX_DEPTH
          ? wordPhrase(language, pack, value, depth + 1)
          : value.phrase
        : String(value);
  return formatText(language, own(pack, phrase.phrase) ?? phrase.phrase, values);
}

export function serverText(sentence: string, phrase?: ServerPhrase | null): string {
  const language = getLanguage();
  const pack = packs[language];
  if (!pack) return sentence;
  if (isPhrase(phrase)) return wellFormed(phrase) ? wordPhrase(language, pack, phrase) : sentence;
  return own(pack, sentence) ?? sentence;
}

export type WithMessage = {
  message: string;
  messagePhrase?: ServerPhrase | null;
  earlier?: boolean;
};

export const earlierHere = (item: { earlier?: boolean }) =>
  item.earlier === true && getLanguage() === EARLIER;
export const messageText = (item: WithMessage) =>
  item.earlier === true
    ? earlierHere(item)
      ? String(item.message)
      : ''
    : serverText(item.message, item.messagePhrase);

export function serverFact(item: { messagePhrase?: ServerPhrase | null }, name: string) {
  const params = isPhrase(item.messagePhrase) ? item.messagePhrase.params : undefined;
  const value =
    params && typeof params === 'object' && Object.hasOwn(params, name) ? params[name] : undefined;
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? value
    : undefined;
}
