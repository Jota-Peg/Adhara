import type { ReactNode } from 'react';
import type { SyntaxSpan } from './syntax';

export type CodeLanguage = 'json' | 'toml';
export type Token = { from: number; to: number; kind: 'quiet' | 'header' };

export function codeLanguage(name: string): CodeLanguage | undefined {
  const lower = name.toLowerCase();
  return lower.endsWith('.json') ? 'json' : lower.endsWith('.toml') ? 'toml' : undefined;
}

function stringEnd(line: string, at: number, quote: string, escapes: boolean) {
  let end = at + 1;
  while (end < line.length && line[end] !== quote) end += escapes && line[end] === '\\' ? 2 : 1;
  return Math.min(line.length, end + 1);
}

export function tomlLines(text: string): Token[][] {
  let open: string | undefined;
  return text.split('\n').map((line) => {
    const tokens: Token[] = [];
    let at = 0;
    if (open) {
      const end = line.indexOf(open);
      if (end < 0) return tokens;
      tokens.push({ from: end, to: end + 3, kind: 'quiet' });
      at = end + 3;
      open = undefined;
    }
    const first = line.slice(at).search(/\S/);
    if (first >= 0 && line[at + first] === '[' && at === 0) {
      const start = at + first;
      const double = line.startsWith('[[', start);
      const close = line.indexOf(double ? ']]' : ']', start + 1);
      const end = close < 0 ? line.length : close;
      const width = double ? 2 : 1;
      tokens.push({ from: start, to: start + width, kind: 'quiet' });
      tokens.push({ from: start + width, to: end, kind: 'header' });
      if (close >= 0) tokens.push({ from: close, to: close + width, kind: 'quiet' });
      const comment = line.indexOf('#', close < 0 ? line.length : close + width);
      if (comment >= 0) tokens.push({ from: comment, to: line.length, kind: 'quiet' });
      return tokens;
    }
    while (at < line.length) {
      const char = line[at];
      if (char === '#') {
        tokens.push({ from: at, to: line.length, kind: 'quiet' });
        break;
      }
      if (char === '"' || char === "'") {
        const triple = char.repeat(3);
        if (line.startsWith(triple, at)) {
          const end = line.indexOf(triple, at + 3);
          tokens.push({ from: at, to: at + 3, kind: 'quiet' });
          if (end < 0) {
            open = triple;
            break;
          }
          tokens.push({ from: end, to: end + 3, kind: 'quiet' });
          at = end + 3;
          continue;
        }
        const end = stringEnd(line, at, char, char === '"');
        tokens.push({ from: at, to: at + 1, kind: 'quiet' });
        if (end - 1 > at && line[end - 1] === char)
          tokens.push({ from: end - 1, to: end, kind: 'quiet' });
        at = end;
        continue;
      }
      if ('=[]{},'.includes(char)) tokens.push({ from: at, to: at + 1, kind: 'quiet' });
      at++;
    }
    return tokens;
  });
}

export type JsonError = { line: number; column: number };
const NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][-+]?\d+)?/y;
class Stop {
  constructor(readonly at: number) {}
}

export function jsonError(text: string): JsonError | null {
  let at = 0;
  const fail = (where = at): never => {
    throw new Stop(where);
  };
  const space = () => {
    while (at < text.length && ' \t\n\r'.includes(text[at])) at++;
  };
  const string = () => {
    const start = at++;
    for (;;) {
      if (at >= text.length) fail(start);
      const char = text[at];
      if (char === '"') return void at++;
      if (text.charCodeAt(at) < 0x20) fail();
      if (char !== '\\') {
        at++;
        continue;
      }
      const escape = text[at + 1];
      if (escape === 'u') {
        if (!/^[0-9a-fA-F]{4}$/.test(text.slice(at + 2, at + 6))) fail(at + 1);
        at += 6;
      } else if (escape !== undefined && '"\\/bfnrt'.includes(escape)) at += 2;
      else if (escape === undefined) fail(start);
      else fail();
    }
  };
  const value = (): void => {
    space();
    const char = text[at];
    if (char === '{' || char === '[') {
      const close = char === '{' ? '}' : ']';
      at++;
      space();
      if (text[at] === close) return void at++;
      for (;;) {
        if (close === '}') {
          space();
          if (text[at] !== '"') fail();
          string();
          space();
          if (text[at] !== ':') fail();
          at++;
        }
        value();
        space();
        if (text[at] === close) return void at++;
        if (text[at] !== ',') fail();
        const comma = at++;
        space();
        if (text[at] === close) fail(comma);
      }
    }
    if (char === '"') return string();
    for (const word of ['true', 'false', 'null'])
      if (text.startsWith(word, at)) return void (at += word.length);
    NUMBER.lastIndex = at;
    const number = NUMBER.exec(text);
    if (!number) fail();
    at += number![0].length;
  };
  try {
    value();
    space();
    if (at < text.length) fail();
    return null;
  } catch (stop) {
    const where = stop instanceof Stop ? stop.at : 0;
    const start = text.lastIndexOf('\n', where - 1) + 1;
    let line = 1;
    for (
      let index = text.indexOf('\n');
      index >= 0 && index < where;
      index = text.indexOf('\n', index + 1)
    )
      line++;
    return { line, column: where - start + 1 };
  }
}

export function codeSpans(line: string, tokens: Token[]): ReactNode[] {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const token of tokens) {
    const from = Math.max(at, token.from);
    if (token.to <= from) continue;
    if (from > at) parts.push(line.slice(at, from));
    parts.push(
      <span key={from} className={`code-${token.kind}`}>
        {line.slice(from, token.to)}
      </span>,
    );
    at = token.to;
  }
  if (at < line.length) parts.push(line.slice(at));
  return parts;
}

export type LineMark = readonly [number, number];

export function syntaxNodes(
  line: string,
  spans: readonly SyntaxSpan[],
  options: {
    marks?: readonly LineMark[];
    error?: number;
    missing?: { ranges: readonly LineMark[]; title: string };
  } = {},
): ReactNode[] {
  const { marks = [], error, missing } = options;
  const ranges = missing ? [...marks, ...missing.ranges] : marks;
  const size = line.length;
  const clamp = (at: number) => Math.min(size, Math.max(0, at));
  const cuts = new Set([0, size]);
  for (const span of spans) {
    cuts.add(clamp(span.from));
    cuts.add(clamp(span.to));
  }
  for (const [from, to] of ranges) {
    cuts.add(clamp(from));
    cuts.add(clamp(to));
  }
  if (error !== undefined) {
    cuts.add(clamp(error));
    cuts.add(clamp(error + 1));
  }
  const points = [...cuts].sort((a, b) => a - b);
  const pieces: { node: ReactNode; mark: number; from: number }[] = [];
  let next = 0;
  for (let index = 0; index + 1 < points.length; index++) {
    const [from, to] = [points[index], points[index + 1]];
    while (next < spans.length && spans[next].to <= from) next++;
    const span = spans[next];
    const roles = span && span.from <= from && to <= span.to ? span.roles : '';
    let node: ReactNode = line.slice(from, to);
    if (roles)
      node = (
        <span
          key={from}
          className={roles
            .split(' ')
            .map((role) => `syn-${role}`)
            .join(' ')}
        >
          {node}
        </span>
      );
    if (error !== undefined && from === error && from < size)
      node = (
        <u key={`e${from}`} className="code-error">
          {node}
        </u>
      );
    const mark = ranges.findIndex(([start, end]) => start <= from && to <= end);
    pieces.push({ node, mark, from });
  }
  const out: ReactNode[] = [];
  for (let index = 0; index < pieces.length; ) {
    const { mark, from } = pieces[index];
    let end = index + 1;
    while (end < pieces.length && mark >= 0 && pieces[end].mark === mark) end++;
    if (mark < 0) out.push(pieces[index].node);
    else {
      const contents = pieces.slice(index, end).map((piece) => piece.node);
      const broken = missing?.ranges.some(([a, b]) => a === from && b === ranges[mark][1]);
      out.push(
        mark < marks.length ? (
          <mark
            className={broken ? 'line-target broken-target' : 'line-target'}
            key={from}
            title={broken ? missing?.title : undefined}
          >
            {contents}
          </mark>
        ) : (
          <u className="broken-target" key={from} title={missing?.title}>
            {contents}
          </u>
        ),
      );
    }
    index = end;
  }
  if (error !== undefined && error >= size)
    out.push(
      <u key="end" className="code-error">
        {' '}
      </u>,
    );
  return out;
}
