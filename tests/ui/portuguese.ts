import { ptBR } from '../../src/i18n/pt-BR';

export const plainWord = (word: string) =>
  word
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

export const wordsOf = (text: string) =>
  text
    .replace(/\{\w+\}|<\/?\w+>/g, ' ')
    .split(/[^\p{L}]+/u)
    .filter(Boolean)
    .map(plainWord);

const phraseOf = (key: string) => key.replace(/^\[[^\]]*\] /, '');

const english = new Set(Object.keys(ptBR).flatMap((key) => wordsOf(phraseOf(key))));
const ALSO_ENGLISH = new Set(
  'a e o final par ex la le lo los si ha ir set via real total local normal global data vale'.split(
    ' ',
  ),
);
export const PORTUGUESE_WORDS = new Set(
  Object.values(ptBR)
    .flatMap(wordsOf)
    .filter((word) => word.length > 1 && !english.has(word) && !ALSO_ENGLISH.has(word)),
);
const ACCENTED = /[áàâãéêíóôõúüçÁÀÂÃÉÊÍÓÔÕÚÜÇ]/;

export function portugueseIn(text: string): string | null {
  const accent = text.match(ACCENTED);
  if (accent) return `accent “${accent[0]}”`;
  const word = wordsOf(text).find((item) => PORTUGUESE_WORDS.has(item));
  return word ? `word “${word}”` : null;
}
export const isPortuguese = (text: string) => portugueseIn(text) !== null;

export function packForms() {
  return Object.entries(ptBR).flatMap(([key, value]) => {
    const englishForms = phraseOf(key).split(' | ');
    return value
      .split(' | ')
      .filter((form, index) => form !== englishForms[index])
      .map((form) => form.replace(/<\/?\w+>/g, '').replace(/\{\w+\}/g, '3'));
  });
}

export const englishForms = () =>
  Object.keys(ptBR).flatMap((key) =>
    phraseOf(key)
      .split(' | ')
      .map((form) => form.replace(/<\/?\w+>/g, '').replace(/\{\w+\}/g, '3')),
  );
