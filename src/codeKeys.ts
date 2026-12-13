import type { KeyboardEvent } from 'react';

const PAIRS: Record<string, string> = { '{': '}', '[': ']', '"': '"' };
const UNIT = '  ';

function insert(area: HTMLTextAreaElement, from: number, to: number, text: string) {
  area.setSelectionRange(from, to);
  // insertText preserves native undo and fires the input event that React needs.
  document.execCommand('insertText', false, text);
}
const lineStartOf = (text: string, offset: number) => text.lastIndexOf('\n', offset - 1) + 1;
const inString = (text: string, offset: number) =>
  (text.slice(lineStartOf(text, offset), offset).replace(/\\./g, '').match(/"/g)?.length ?? 0) %
    2 ===
  1;

export function codeKey(
  event: KeyboardEvent<HTMLTextAreaElement>,
  area: HTMLTextAreaElement,
  state: { escaped: boolean },
) {
  const { selectionStart: start, selectionEnd: end, value: text } = area;
  if (event.key === 'Escape') {
    state.escaped = true;
    return false;
  }
  const escaped = state.escaped;
  state.escaped = false;
  if (event.ctrlKey || event.metaKey || event.altKey || event.nativeEvent.isComposing) return false;
  if (event.key === 'Tab') {
    if (escaped) return false;
    if (!event.shiftKey && start === end) {
      insert(area, start, end, UNIT);
      return true;
    }
    const first = lineStartOf(text, start);
    const last = end > start && text[end - 1] === '\n' ? end - 1 : end;
    const changed = text
      .slice(first, last)
      .split('\n')
      .map((line) => (event.shiftKey ? line.replace(/^( {1,2}|\t)/, '') : line && UNIT + line))
      .join('\n');
    if (changed === text.slice(first, last)) return true;
    insert(area, first, last, changed);
    area.setSelectionRange(first, first + changed.length);
    return true;
  }
  if (event.key === 'Enter' && !event.shiftKey) {
    const indent = /^[ \t]*/.exec(text.slice(lineStartOf(text, start)))![0];
    const before = text[start - 1];
    const after = text[end];
    if ((before === '{' && after === '}') || (before === '[' && after === ']')) {
      const inner = `\n${indent}${UNIT}`;
      insert(area, start, end, `${inner}\n${indent}`);
      area.setSelectionRange(start + inner.length, start + inner.length);
    } else insert(area, start, end, `\n${indent}${before === '{' || before === '[' ? UNIT : ''}`);
    return true;
  }
  const quoteOk = text[start - 1] !== '"' || inString(text, start);
  if (
    event.key === 'Backspace' &&
    start === end &&
    start > 0 &&
    quoteOk &&
    PAIRS[text[start - 1]] === text[start]
  ) {
    insert(area, start - 1, start + 1, '');
    return true;
  }
  const closing =
    event.key === '}' || event.key === ']' || (event.key === '"' && inString(text, start));
  if (start === end && closing && text[start] === event.key) {
    area.setSelectionRange(start + 1, start + 1);
    return true;
  }
  if (
    PAIRS[event.key] &&
    !inString(text, start) &&
    (start !== end || /^[\s,}\]:]?$/.test(text[end] ?? ''))
  ) {
    const inside = text.slice(start, end);
    insert(area, start, end, event.key + inside + PAIRS[event.key]);
    area.setSelectionRange(start + 1, start + 1 + inside.length);
    return true;
  }
  return false;
}
