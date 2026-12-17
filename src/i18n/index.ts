import { useSyncExternalStore } from 'react';
import { ptBR } from './pt-BR';
import { LANGUAGES, translator } from './translate';
import type { DateStyle, Language, Translator } from './translate';

export { LANGUAGES };
export type { DateStyle, Language, Translator };

const STORAGE_KEY = 'aae-lang';

export function readLanguage(): Language {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'pt') return saved;
  } catch {
    // With no accessible preference, start in the browser's language.
  }
  return typeof navigator !== 'undefined' && /^pt(?:-|$)/i.test(navigator.language) ? 'pt' : 'en';
}

const translators: Record<Language, Translator> = {
  en: translator('en'),
  pt: translator('pt', ptBR),
};

// Write the switch in its destination language so it is recognizable on first use.
export function languageAction(destination: Language) {
  const { t } = translators[destination];
  return destination === 'pt' ? t('Switch to Portuguese') : t('Switch to English');
}

let current = readLanguage();
const listeners = new Set<() => void>();

function reflect(language: Language) {
  if (typeof document !== 'undefined') document.documentElement.lang = LANGUAGES[language].tag;
}

export const getLanguage = () => current;

export function setLanguage(language: Language) {
  if (language !== current) {
    current = language;
    reflect(language);
    for (const listener of listeners) listener();
  }
  try {
    localStorage.setItem(STORAGE_KEY, language);
  } catch {
    // The language change still applies for this session.
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const t: Translator['t'] = (phrase, ...args) => translators[current].t(phrase, ...args);
export const plural: Translator['plural'] = (count, one, other, ...args) =>
  translators[current].plural(count, one, other, ...args);
export const rich: Translator['rich'] = (phrase, ...args) =>
  translators[current].rich(phrase, ...args);
export const formatNumber = (value: number) => translators[current].formatNumber(value);
export const formatDate = (value: string | number | Date, style: DateStyle) =>
  translators[current].formatDate(value, style);

export function useI18n() {
  const language = useSyncExternalStore(subscribe, getLanguage, getLanguage);
  return { language, setLanguage, ...translators[language] };
}

reflect(current);
