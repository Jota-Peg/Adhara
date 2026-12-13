import { createElement, Fragment } from 'react';
import type { ReactNode } from 'react';

export type Language = 'en' | 'pt';

export const LANGUAGES = {
  en: { name: 'English', tag: 'en', plural: 'en' },
  pt: { name: 'Português', tag: 'pt-BR', plural: 'pt-PT' },
} as const satisfies Record<Language, { name: string; tag: string; plural: string }>;

export type Pack = Readonly<Record<string, string>>;
export const PLURAL_SEPARATOR = ' | ';
export const packKey = (phrase: string, context?: string) =>
  context ? `[${context}] ${phrase}` : phrase;

type Placeholders<S> = S extends `${string}{${infer P}}${infer R}` ? P | Placeholders<R> : never;
type Tags<S> = S extends `${string}<${infer T}>${infer R}`
  ? T extends `/${string}`
    ? Tags<R>
    : T | Tags<R>
  : never;

export type Context = { readonly context?: string };
type Value<P, V> = P extends 'context' ? never : V;

export type Params<S extends string> = { [P in Placeholders<S>]: Value<P, string | number> };
export type Args<S extends string> = [Placeholders<S>] extends [never]
  ? [options?: Context]
  : [params: Params<S> & Context];

type PluralName<S extends string> = Exclude<Placeholders<S>, 'count'>;
export type PluralArgs<S extends string> = [PluralName<S>] extends [never]
  ? [options?: Context]
  : [params: { [P in PluralName<S>]: Value<P, string | number> } & Context];

export type RichParams<S extends string> = { [P in Placeholders<S>]: Value<P, ReactNode> } & {
  [T in Tags<S>]: (chunks: ReactNode) => ReactNode;
};
export type RichArgs<S extends string> = [Placeholders<S> | Tags<S>] extends [never]
  ? [options?: Context]
  : [params: RichParams<S> & Context];

export type Translator = {
  t<const S extends string>(phrase: S, ...args: Args<S>): string;
  plural<const O extends string, const X extends string>(
    count: number,
    one: O,
    other: X,
    ...args: PluralArgs<O | X>
  ): string;
  rich<const S extends string>(phrase: S, ...args: RichArgs<S>): ReactNode;
  formatNumber(value: number): string;
  formatDate(value: string | number | Date, style: DateStyle): string;
};

export type DateStyle = 'date' | 'day-time' | 'time';

type Values = Readonly<Record<string, unknown>>;

const numberFormats = new Map<Language, Intl.NumberFormat>();
export function formatNumber(language: Language, value: number) {
  let format = numberFormats.get(language);
  if (!format)
    numberFormats.set(language, (format = new Intl.NumberFormat(LANGUAGES[language].tag)));
  return format.format(value);
}

const DATE_PARTS = {
  date: { day: '2-digit', month: '2-digit', year: 'numeric' },
  day: { day: '2-digit', month: '2-digit' },
  time: { timeStyle: 'short' },
} as const satisfies Record<string, Intl.DateTimeFormatOptions>;
const dateFormats = new Map<string, Intl.DateTimeFormat>();
function datePart(language: Language, part: keyof typeof DATE_PARTS, date: Date) {
  const key = `${language} ${part}`;
  let format = dateFormats.get(key);
  if (!format)
    dateFormats.set(
      key,
      (format = new Intl.DateTimeFormat(LANGUAGES[language].tag, DATE_PARTS[part])),
    );
  return format.format(date);
}

export function formatDate(language: Language, value: string | number | Date, style: DateStyle) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return style === 'day-time'
    ? `${datePart(language, 'day', date)} ${datePart(language, 'time', date)}`
    : datePart(language, style, date);
}

const pluralRules = new Map<Language, Intl.PluralRules>();

export function pluralForm(language: Language, count: number): 'one' | 'other' {
  let rules = pluralRules.get(language);
  if (!rules) pluralRules.set(language, (rules = new Intl.PluralRules(LANGUAGES[language].plural)));
  return rules.select(count) === 'one' ? 'one' : 'other';
}

function entry(pack: Pack | undefined, key: string) {
  const value = pack && Object.hasOwn(pack, key) ? pack[key] : undefined;
  return typeof value === 'string' ? value : undefined;
}

const contextOf = (values: Values | undefined) =>
  typeof values?.context === 'string' ? values.context : undefined;

function pluralText(
  language: Language,
  pack: Pack | undefined,
  count: number,
  one: string,
  other: string,
  context: string | undefined,
) {
  const key = packKey(one + PLURAL_SEPARATOR + other, context);
  const forms = entry(pack, key)?.split(PLURAL_SEPARATOR);
  if (forms?.length === 2) return forms[pluralForm(language, count) === 'one' ? 0 : 1];
  return pluralForm('en', count) === 'one' ? one : other;
}

const TOKEN = /<([A-Za-z]\w*)>([\s\S]*?)<\/\1>|\{([A-Za-z]\w*)\}/g;

function pieces(
  language: Language,
  source: string,
  values: Values,
  wrap: (tag: string, content: ReactNode[]) => ReactNode,
): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const match of source.matchAll(TOKEN)) {
    const [whole, tag, content, name] = match;
    if (match.index > last) out.push(source.slice(last, match.index));
    if (tag !== undefined) out.push(wrap(tag, pieces(language, content, values, wrap)));
    else {
      const value = name === 'context' ? undefined : values[name];
      out.push(
        value === undefined || value === null
          ? whole
          : typeof value === 'number'
            ? formatNumber(language, value)
            : (value as ReactNode),
      );
    }
    last = match.index + whole.length;
  }
  if (last < source.length) out.push(source.slice(last));
  return out;
}

export function formatText(language: Language, text: string, values: Values = {}): string {
  return pieces(language, text, values, (_, content) => content.join(''))
    .map(String)
    .join('');
}

const fragment = (nodes: ReactNode[]) => createElement(Fragment, null, ...nodes);

export function formatRich(language: Language, text: string, values: Values = {}): ReactNode {
  return fragment(
    pieces(language, text, values, (tag, content) => {
      const render = values[tag];
      return typeof render === 'function'
        ? (render as (chunks: ReactNode) => ReactNode)(fragment(content))
        : fragment(content);
    }),
  );
}

export function translator(language: Language, pack?: Pack): Translator {
  const phrase = (english: string, values: Values | undefined) =>
    entry(pack, packKey(english, contextOf(values))) ?? english;
  return {
    t: (english, ...args) => formatText(language, phrase(english, args[0]), args[0]),
    plural: (count, one, other, ...args) =>
      formatText(language, pluralText(language, pack, count, one, other, contextOf(args[0])), {
        ...args[0],
        count,
      }),
    rich: (english, ...args) => formatRich(language, phrase(english, args[0]), args[0]),
    formatNumber: (value) => formatNumber(language, value),
    formatDate: (value, style) => formatDate(language, value, style),
  };
}
