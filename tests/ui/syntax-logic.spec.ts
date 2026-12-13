import { expect, test } from '@playwright/test';
import type { ReactNode } from 'react';
import { syntaxNodes } from '../../src/codeText';
import {
  Highlighter,
  MAX_LINE,
  MAX_TEXT,
  SLOW_PARSE,
  SYNTAX_ROLES,
  syntaxLanguage,
  type SyntaxLanguage,
  type SyntaxSpan,
} from '../../src/syntax';

function pieces(text: string, language: SyntaxLanguage = 'markdown') {
  const lines = text.split('\n');
  return new Highlighter(language)
    .lines(text)
    .map((spans, index) =>
      spans.map((span) => [lines[index].slice(span.from, span.to), span.roles] as const),
    );
}

function withRole(text: string, role: string, language: SyntaxLanguage = 'markdown') {
  return pieces(text, language)
    .flat()
    .filter(([, roles]) => roles.split(' ').includes(role))
    .map(([piece]) => piece);
}
function check(text: string, language: SyntaxLanguage, lines: SyntaxSpan[][]) {
  const parts = text.split('\n');
  expect(lines).toHaveLength(parts.length);
  lines.forEach((spans, index) => {
    let end = 0;
    for (const span of spans) {
      expect(span.from).toBeGreaterThanOrEqual(end);
      expect(span.to).toBeGreaterThan(span.from);
      expect(span.to).toBeLessThanOrEqual(parts[index].length);
      for (const role of span.roles.split(' '))
        expect(SYNTAX_ROLES as readonly string[]).toContain(role);
      end = span.to;
    }
  });
}

test('syntax logic: the language of a file comes from its name', () => {
  expect(syntaxLanguage('AGENTS.md')).toBe('markdown');
  expect(syntaxLanguage('rule.MDC')).toBe('markdown');
  expect(syntaxLanguage('notes.markdown')).toBe('markdown');
  expect(syntaxLanguage('settings.json')).toBe('json');
  expect(syntaxLanguage('config.toml')).toBeUndefined();
  expect(syntaxLanguage('README')).toBeUndefined();
});

test('syntax logic: Markdown gives each construct its role, and nested ones carry both', () => {
  const text = [
    '# A **bold** title',
    '',
    'Some *em* and _em_, ~~gone~~ and `code` here.',
    '',
    '> a quote',
    '- item',
    '- [x] done',
    '1. first',
    '',
    '[the link](http://x.example "title") and <http://auto.example>',
    '',
    '---',
    '',
    '| a | b |',
    '|---|---|',
    '| 1 | 2 |',
    '',
    '<!-- a comment -->',
    '<div>html</div>',
    '',
    '```ts title',
    'const a = 1;',
    '```',
    '',
    '```unknown',
    'plain',
    '```',
  ].join('\n');
  const rows = pieces(text);
  const has = (line: number, piece: string, role: string) =>
    expect(rows[line].some(([p, r]) => p === piece && r.split(' ').includes(role))).toBe(true);
  has(0, '#', 'mark');
  has(0, ' A ', 'heading');
  has(0, 'bold', 'heading');
  has(0, 'bold', 'strong');
  has(0, '**', 'mark');
  has(2, 'em', 'emphasis');
  has(2, 'gone', 'strike');
  has(2, 'code', 'code');
  has(2, '`', 'mark');
  has(4, '>', 'mark');
  has(4, 'a quote', 'quote');
  has(5, '-', 'mark');
  has(6, '[x]', 'task');
  has(7, '1.', 'mark');
  has(9, 'the link', 'link');
  has(9, 'http://x.example', 'url');
  has(9, '[', 'mark');
  has(9, '(', 'mark');
  has(9, 'http://auto.example', 'url');
  has(11, '---', 'mark');
  has(13, '|', 'mark');
  has(14, '|---|---|', 'mark');
  has(17, '<!-- a comment -->', 'comment');
  has(18, '<div>html</div>', 'html');
  has(20, '```', 'mark');
  has(20, 'ts title', 'fence');
  has(21, 'const', 'keyword');
  has(21, '1', 'number');
  has(24, 'unknown', 'fence');
  has(25, 'plain', 'block');
  expect(rows[25]).toEqual([['plain', 'block']]);
  check(text, 'markdown', new Highlighter('markdown').lines(text));
});

test('syntax logic: JSON has keys, strings, numbers and literals', () => {
  const text =
    '{\n  "name": "adhara",\n  "n": -1.5e3,\n  "ok": true,\n  "none": null,\n  "list": [1, "x"]\n}';
  const rows = pieces(text, 'json');
  expect(rows[1]).toEqual([
    ['"name"', 'key'],
    [':', 'punct'],
    ['"adhara"', 'string'],
    [',', 'punct'],
  ]);
  expect(rows[2].find(([p]) => p === '-1.5e3')?.[1]).toBe('number');
  expect(rows[3].find(([p]) => p === 'true')?.[1]).toBe('literal');
  expect(rows[4].find(([p]) => p === 'null')?.[1]).toBe('literal');
  expect(rows[0]).toEqual([['{', 'punct']]);
  const broken = '{"a": [1, , "b" "c"]';
  check(broken, 'json', new Highlighter('json').lines(broken));
  expect(withRole(broken, 'key', 'json')).toEqual(['"a"']);
});

test('syntax logic: the front matter is YAML only on the first line and when it closes', () => {
  const closed = '---\nname: x\ntags: [a, 2, true]\n# note\n---\n# Heading\n';
  const rows = pieces(closed);
  expect(rows[0]).toEqual([['---', 'mark']]);
  expect(rows[1]).toEqual([
    ['name', 'key'],
    [':', 'punct'],
    ['x', 'string'],
  ]);
  expect(rows[2].find(([p]) => p === '2')?.[1]).toBe('number');
  expect(rows[2].find(([p]) => p === 'true')?.[1]).toBe('literal');
  expect(rows[3]).toEqual([['# note', 'comment']]);
  expect(rows[4]).toEqual([['---', 'mark']]);
  expect(withRole(closed, 'heading')).toContain(' Heading');
  expect(pieces('---\na: 1\n...\ntext')[2]).toEqual([['...', 'mark']]);
  const open = '---\ntitle: x\nmore text\n';
  expect(pieces(open)[0]).toEqual([['---', 'mark']]);
  expect(withRole(open, 'key')).toEqual([]);
  expect(withRole(open, 'heading')).toEqual([]);
  const middle = 'intro\n\n---\n\nkey: value\n---\n';
  expect(withRole(middle, 'key')).toEqual([]);
  expect(pieces(middle)[2]).toEqual([['---', 'mark']]);
  expect(withRole('\n---\na: 1\n---\n', 'key')).toEqual([]);
  expect(pieces('---\ndescription: "a: b"\n---\n')[1].find(([p]) => p === '"a: b"')?.[1]).toBe(
    'string',
  );
  expect(withRole('﻿---\na: 1\n---\n', 'key')).toEqual(['a']);
  expect(withRole('---\na: "@docs/x.md"\n---\n', 'import')).toEqual([]);
});

test('syntax logic: an @path is an import at the start of a line or after a space, outside code and comments', () => {
  const imports = (text: string) => withRole(text, 'import');
  expect(imports('@docs/guide.md')).toEqual(['@docs/guide.md']);
  expect(imports('See @docs/guide.md for more')).toEqual(['@docs/guide.md']);
  expect(imports('- @~/notes/style.md')).toEqual(['@~/notes/style.md']);
  expect(imports('read @README.md now')).toEqual(['@README.md']);
  expect(imports('# Title @a/b.md')).toEqual(['@a/b.md']);
  expect(imports('a\n\t@x/y.md')).toEqual(['@x/y.md']);
  expect(imports('as in @docs/x.md.')).toEqual(['@docs/x.md']);
  expect(imports('(see @docs/x.md), ok')).toEqual(['@docs/x.md']);
  expect(imports('is it @docs/x.md?')).toEqual(['@docs/x.md']);
  expect(imports('hi @user')).toEqual([]);
  expect(imports('write to a@b.com')).toEqual([]);
  expect(imports('x@docs/y.md')).toEqual([]);
  expect(imports('(@docs/y.md)')).toEqual([]);
  expect(imports('use `@docs/x.md` here')).toEqual([]);
  expect(imports('```\n@docs/x.md\n```')).toEqual([]);
  expect(imports('```md\n@docs/x.md\n```')).toEqual([]);
  expect(imports('text\n\n    @docs/x.md\n')).toEqual([]);
  expect(imports('<!-- @docs/x.md -->')).toEqual([]);
  expect(imports('[t](@docs/x.md)')).toEqual([]);
  expect(pieces('# T @a/b.md')[0].find(([p]) => p === '@a/b.md')?.[1]).toBe('heading import');
});

test('syntax logic: fenced blocks are read in their language, and an unknown or missing one is a plain block', () => {
  const block = (language: string, body: string) => pieces(`\`\`\`${language}\n${body}\n\`\`\``)[1];
  expect(block('json', '{"a": 1}')).toEqual([
    ['{', 'punct'],
    ['"a"', 'key'],
    [':', 'punct'],
    ['1', 'number'],
    ['}', 'punct'],
  ]);
  for (const language of ['js', 'javascript', 'jsx', 'ts', 'typescript', 'tsx']) {
    const row = block(language, 'const a = f("x"); // c');
    expect(row.find(([p]) => p === 'const')?.[1]).toBe('keyword');
    expect(row.find(([p]) => p === 'f')?.[1]).toBe('function');
    expect(row.find(([p]) => p === '"x"')?.[1]).toBe('string');
    expect(row.find(([p]) => p === '// c')?.[1]).toBe('comment');
  }
  expect(block('tsx', 'const a = <b c="d" />;').length).toBeGreaterThan(3);
  for (const language of ['yaml', 'yml'])
    expect(block(language, 'a: 1')).toEqual([
      ['a', 'key'],
      [':', 'punct'],
      ['1', 'number'],
    ]);
  for (const language of ['py', 'python']) {
    const row = block(language, 'def f(x): return "s"  # c');
    expect(row.find(([p]) => p === 'def')?.[1]).toBe('keyword');
    expect(row.find(([p]) => p === '"s"')?.[1]).toBe('string');
    expect(row.find(([p]) => p === '# c')?.[1]).toBe('comment');
  }
  for (const language of ['bash', 'sh', 'shell', 'zsh']) {
    const row = block(language, 'npm run build --silent -x "a $B ${C}" \'q\' # c');
    expect(row.find(([p]) => p === 'npm')?.[1]).toBe('function');
    expect(row.find(([p]) => p === '--silent')?.[1]).toBe('option');
    expect(row.find(([p]) => p === '-x')?.[1]).toBe('option');
    expect(row.find(([p]) => p === '$B')?.[1]).toBe('variable');
    expect(row.find(([p]) => p === '${C}')?.[1]).toBe('variable');
    expect(row.find(([p]) => p === "'q'")?.[1]).toBe('string');
    expect(row.find(([p]) => p === '# c')?.[1]).toBe('comment');
  }
  const piped = block('bash', 'A=1 git log | grep x && echo "$A"');
  expect(piped.filter(([, r]) => r === 'function').map(([p]) => p)).toEqual([
    'git',
    'grep',
    'echo',
  ]);
  expect(piped.find(([p]) => p === 'A')?.[1]).toBe('variable');
  const continued = pieces('```sh\nnpm run \\\n  --flag\n```');
  expect(continued[2]).toEqual([['--flag', 'option']]);
  const consoleRows = pieces('```console\n$ ls -l\ntotal 3\n```');
  expect(consoleRows[1]).toEqual([
    ['$', 'punct'],
    ['ls', 'function'],
    ['-l', 'option'],
  ]);
  expect(consoleRows[2]).toEqual([]);
  expect(block('rust', 'fn main() {}')).toEqual([['fn main() {}', 'block']]);
  expect(block('', 'plain text')).toEqual([['plain text', 'block']]);
  expect(block('~~~', 'x').length).toBeGreaterThan(0);
  expect(pieces('~~~json title="x"\n{"a": 1}\n~~~')[1][1]).toEqual(['"a"', 'key']);
  expect(withRole('> ```json\n> {"a": 1}\n> ```', 'key')).toEqual(['"a"']);
  expect(withRole('```json\n{"a": 1}', 'key')).toEqual(['"a"']);
  const multi = '```js\nconst s = `a\nb`;\n```';
  check(multi, 'markdown', new Highlighter('markdown').lines(multi));
  expect(pieces(multi)[2][0]).toEqual(['b`', 'string']);
});

function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const SNIPPETS = [
  '```',
  '```json\n',
  '~~~\n',
  '---\n',
  '---',
  '...\n',
  '\n',
  '\n\n',
  '**',
  '_',
  '`',
  '# ',
  '> ',
  '- ',
  '- [ ] ',
  '1. ',
  '@docs/a.md ',
  '@x',
  '<!--',
  '-->',
  '[a](b)',
  '![',
  '](',
  '| a | b |\n|---|---|\n',
  'key: value\n',
  '{"k": [1, null]}\n',
  'text ',
  'é世界🙂',
  '\t',
  '\r\n',
  '    ',
  '~~',
  '<div>',
];
const SEED_MARKDOWN = [
  '---\nname: x\n---\n# Title\n',
  'Some *text* with `code` and @docs/a.md.\n',
  '```json\n{"a": [1, 2]}\n```\n',
  '> quote\n- item\n- [x] done\n',
  '| a | b |\n|---|---|\n| 1 | 2 |\n',
  '<!-- note -->\nEnd.\n',
].join('\n');

function sameLines(a: SyntaxSpan[][], b: SyntaxSpan[][], step: number, text: string) {
  if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Error(
      `step ${step}: the incremental result differs from a fresh one for ${JSON.stringify(text)}`,
    );
}

test('syntax logic: a random sequence of edits gives, each time, what a fresh highlighter gives', () => {
  for (const [language, seed, initial] of [
    ['markdown', 1, SEED_MARKDOWN],
    ['markdown', 7, ''],
    ['json', 3, '{\n  "a": [1, 2, {"b": null}],\n  "c": "d"\n}\n'],
  ] as const) {
    const next = random(seed);
    const incremental = new Highlighter(language);
    let text: string = initial;
    sameLines(incremental.lines(text), new Highlighter(language).lines(text), 0, text);
    for (let step = 1; step <= 400; step++) {
      const at = Math.floor(next() * (text.length + 1));
      const roll = next();
      if (roll < 0.5)
        text = text.slice(0, at) + SNIPPETS[Math.floor(next() * SNIPPETS.length)] + text.slice(at);
      else if (roll < 0.85) text = text.slice(0, at) + text.slice(at + 1 + Math.floor(next() * 6));
      else if (roll < 0.95) text = text.slice(0, at) + text.slice(Math.min(text.length, at + 40));
      else text = text.slice(0, at) + text.slice(0, at).slice(-30) + text.slice(at);
      const lines = incremental.lines(text);
      sameLines(lines, new Highlighter(language).lines(text), step, text);
      if (step % 50 === 0) check(text, language, lines);
    }
  }
});

test('syntax logic: typing and erasing a fence or a front matter delimiter changes the rest of the file and back', () => {
  const body = 'a *b*\n\n```json\n{"k": 1}\n```\n\nafter @a/b.md\n';
  for (const mark of ['```', '---', '~~~', '<!--']) {
    const incremental = new Highlighter('markdown');
    let text = body;
    incremental.lines(text);
    for (const next of [
      ...Array.from({ length: mark.length }, (_, index) => mark.slice(0, index + 1) + '\n' + body),
      ...Array.from(
        { length: mark.length },
        (_, index) => mark.slice(0, mark.length - 1 - index) + '\n' + body,
      ),
      body,
    ]) {
      text = next;
      sameLines(incremental.lines(text), new Highlighter('markdown').lines(text), 0, text);
    }
  }
  const open = new Highlighter('markdown');
  open.lines(body);
  const lines = '```\n' + body;
  const opened = open.lines(lines);
  expect(opened[5].map((span) => span.roles)).toEqual(['mark']);
  expect(open.lines(body)[6].map((span) => span.roles)).toContain('import');
});

test('syntax logic: the lines come out as the caller splits the text, with CRLF, BOM, tabs, emoji and CJK', () => {
  const cases: [string, string, string][] = [
    ['# Title **b**\r\ntext `c`\r\n', 'b', 'strong'],
    ['﻿# Title\n', ' Title', 'heading'],
    ['a\t**tab**\n', 'tab', 'strong'],
    ['🙂 **emoji** 🧑‍💻 `code`\n', 'emoji', 'strong'],
    ['世界 *漢字* 日本語 `コード`\n', '漢字', 'emphasis'],
    ['👍🏽 # not a heading\n# 🙂 real\n', ' 🙂 real', 'heading'],
  ];
  for (const [text, expected, role] of cases) {
    const lines = text.split('\n');
    const rows = new Highlighter('markdown')
      .lines(text)
      .map((spans, index) =>
        spans.map((span) => [lines[index].slice(span.from, span.to), span.roles] as const),
      );
    expect(
      rows.flat().some(([piece, roles]) => piece === expected && roles.split(' ').includes(role)),
    ).toBe(true);
    check(text, 'markdown', new Highlighter('markdown').lines(text));
  }
  const crlf = pieces('# T\r\n**b**\r\n');
  expect(crlf[0].some(([piece]) => piece.includes('\r'))).toBe(false);
  expect(crlf[1].map(([piece]) => piece).join('')).toBe('**b**');
  const json = pieces('{"a":\t"é世界🙂",\r\n"b": 1}', 'json');
  expect(json[0].find(([p]) => p === '"é世界🙂"')?.[1]).toBe('string');
  expect(json[1].find(([p]) => p === '"b"')?.[1]).toBe('key');
});

test('syntax logic: a text or a line over the ceiling is left plain and does not freeze', () => {
  const big = '# Title\n' + 'word '.repeat(MAX_TEXT / 5) + '\n';
  const started = performance.now();
  const lines = new Highlighter('markdown').lines(big);
  expect(performance.now() - started).toBeLessThan(500);
  expect(lines).toHaveLength(3);
  expect(lines.every((spans) => spans.length === 0)).toBe(true);
  const long = '# Title\n' + '*a* '.repeat(MAX_LINE / 4 + 10) + '\n**b**\n';
  const time = performance.now();
  const rows = new Highlighter('markdown').lines(long);
  expect(performance.now() - time).toBeLessThan(1500);
  expect(rows[0].length).toBeGreaterThan(0);
  expect(rows[1]).toEqual([]);
  expect(rows[2].length).toBeGreaterThan(0);
  const minified = '{"a":[' + '1,'.repeat(MAX_LINE) + '2]}';
  expect(new Highlighter('json').lines(minified)).toEqual([[]]);
  expect(() => new Highlighter('markdown').lines('> '.repeat(5000) + 'x')).not.toThrow();
  expect(() => new Highlighter('json').lines('['.repeat(20000))).not.toThrow();
  const again = new Highlighter('markdown');
  again.lines(big);
  expect(again.lines('# T')[0].length).toBeGreaterThan(0);
});

test('syntax logic: a parse that throws or keeps being slow leaves the text plain, and the text comes back when it shrinks', () => {
  const deep = '# Notes\n\n```yaml\n' + '['.repeat(99000) + '\n```\n';
  let lines: SyntaxSpan[][] = [];
  expect(() => (lines = new Highlighter('markdown').lines(deep))).not.toThrow();
  expect(lines).toHaveLength(deep.split('\n').length);
  const clock = performance.now;
  let now = 0;
  performance.now = () => (now += SLOW_PARSE + 10);
  try {
    const highlighter = new Highlighter('markdown');
    const text = '# Title\n' + '[a](b) '.repeat(200) + '\n';
    expect(highlighter.lines(text)[0].length).toBeGreaterThan(0);
    expect(highlighter.lines(text + 'x')[0].length).toBeGreaterThan(0);
    expect(highlighter.lines(text + 'xy').every((spans) => spans.length === 0)).toBe(true);
    expect(highlighter.lines(text.slice(0, 1000)).every((spans) => spans.length === 0)).toBe(true);
    performance.now = clock;
    expect(highlighter.lines('# Title\n')[0].length).toBeGreaterThan(0);
  } finally {
    performance.now = clock;
  }
});

test('syntax logic: deleting the indent of the first line gives what a new highlighter gives', () => {
  for (const [before, after] of [
    ['\tcode\nmore\n', 'code\nmore\n'],
    ['    code\nmore\n', '   code\nmore\n'],
    ['    ----\t-\n>', '   ----\t-\n>'],
  ]) {
    const highlighter = new Highlighter('markdown');
    highlighter.lines(before);
    expect(highlighter.lines(after)).toEqual(new Highlighter('markdown').lines(after));
  }
});

function elementProps(node: unknown): { children?: ReactNode; className?: string } | undefined {
  return typeof node === 'object' && node !== null && 'props' in node
    ? (node.props as { children?: ReactNode; className?: string })
    : undefined;
}

function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  return textOf(elementProps(node)?.children);
}
function depthOf(node: ReactNode): string[] {
  if (Array.isArray(node)) return node.flatMap(depthOf);
  const props = elementProps(node);
  if (props) {
    const inner = depthOf(props.children);
    return [
      `${String((node as { type: unknown }).type)}.${props.className ?? ''}[${inner.join(',')}]`,
    ];
  }
  return [typeof node === 'string' ? 'text' : ''];
}

test('syntax logic: the rendering keeps every character, with marks and the error over any role', () => {
  const line = 'Some **bold *both*** and `code` with @docs/a.md ok 世界🙂';
  const spans = new Highlighter('markdown').lines(line)[0];
  expect(spans.length).toBeGreaterThan(4);
  expect(textOf(syntaxNodes(line, spans))).toBe(line);
  expect(textOf(syntaxNodes(line, []))).toBe(line);
  expect(textOf(syntaxNodes('', []))).toBe('');
  for (let from = 0; from <= line.length; from++)
    for (const length of [0, 1, 2, 7, 80]) {
      const to = Math.min(line.length, from + length);
      expect(textOf(syntaxNodes(line, spans, { marks: [[from, to]] }))).toBe(line);
      expect(textOf(syntaxNodes(line, spans, { error: from, marks: [[from, to]] }))).toBe(
        from >= line.length ? `${line} ` : line,
      );
    }
  expect(
    textOf(
      syntaxNodes(line, spans, {
        marks: [
          [2, 9],
          [12, 30],
        ],
      }),
    ),
  ).toBe(line);
  const nodes = syntaxNodes('a **b** c', new Highlighter('markdown').lines('a **b** c')[0], {
    marks: [[2, 7]],
  });
  const shape = depthOf(nodes).join('|');
  expect(shape).toContain('mark.line-target[');
  expect(shape).toContain('span.syn-strong syn-mark');
  expect(shape).toContain('span.syn-strong');
  expect(shape.match(/mark\.line-target/g)).toHaveLength(1);
  expect(
    depthOf(
      syntaxNodes('{"a": x}', new Highlighter('json').lines('{"a": x}')[0], { error: 6 }),
    ).join('|'),
  ).toContain('u.code-error');
  expect(
    depthOf(syntaxNodes('# t', new Highlighter('markdown').lines('# t')[0])).join('|'),
  ).toContain('syn-heading syn-mark');
});

test('syntax logic: the budget for 5,000 lines and for one keystroke', () => {
  const unit = [
    '## Section title with `code` and **bold**',
    '',
    'A paragraph with *emphasis*, a [link](https://example.com/path) and an import @docs/guide.md in it.',
    '',
    '- item one',
    '- [x] item two',
    '',
    '```json',
    '{"key": [1, 2, true], "other": "value"}',
    '```',
    '',
    '> quote',
    '| a | b |',
    '|---|---|',
    '| 1 | 2 |',
    '',
    '<!-- note -->',
    'Plain sentence number one. Another plain sentence number two follows here.',
    '',
    '1. first',
    '2. second',
  ];
  const lines: string[] = ['---', 'name: demo', '---'];
  while (lines.length < 5000) lines.push(...unit);
  const text = lines.slice(0, 5000).join('\n');
  const median = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];

  const full: number[] = [];
  for (let round = 0; round < 9; round++) {
    const started = performance.now();
    new Highlighter('markdown').lines(text);
    full.push(performance.now() - started);
  }
  const incremental = new Highlighter('markdown');
  incremental.lines(text);
  const middle = text.indexOf('\n', text.length >> 1);
  const edits: number[] = [];
  let current = text;
  for (let round = 0; round < 21; round++) {
    current =
      round % 2
        ? current.slice(0, middle) + current.slice(middle + 1)
        : current.slice(0, middle) + 'x' + current.slice(middle);
    const started = performance.now();
    incremental.lines(current);
    edits.push(performance.now() - started);
  }
  const json = JSON.stringify(
    Array.from({ length: 1200 }, (_, index) => ({
      id: index,
      name: `n${index}`,
      ok: true,
      tags: ['a', 'b'],
    })),
    null,
    1,
  )
    .split('\n')
    .slice(0, 5000)
    .join('\n');
  const jsonFull: number[] = [];
  for (let round = 0; round < 9; round++) {
    const started = performance.now();
    new Highlighter('json').lines(json);
    jsonFull.push(performance.now() - started);
  }
  const fullMs = median(full);
  const editMs = median(edits);
  const jsonMs = median(jsonFull);
  console.log(
    `syntax budget: Markdown 5,000 lines ${fullMs.toFixed(1)} ms, edit ${editMs.toFixed(2)} ms, JSON ${jsonMs.toFixed(1)} ms`,
  );
  expect(fullMs).toBeLessThan(240);
  expect(jsonMs).toBeLessThan(240);
  expect(editMs).toBeLessThan(20);
});
