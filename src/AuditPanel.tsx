import { HelpHint } from './MenuButton';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import {
  BadgeCheck,
  ChevronDown,
  ChevronRight,
  FileText,
  FolderOpen,
  GitBranch,
} from 'lucide-react';
import type { ExternalRoot, Issue, Model, Root, Signal } from './types';
import { writtenPath } from './tracePath';
import { externalLabel, withheldText } from './context';
import { scopeKinds, unresolvedReferenceCodes } from './types';
import type { CodeInfo, Tone } from './observations';
import {
  codeInfo,
  codeTitle,
  diagnose,
  inconclusive,
  inconclusiveNote,
  inProject,
  issueInfo,
  nodeIndex,
  projectOf,
  projectPath,
  relationsAt,
  shortText,
} from './observations';
import { Diagnosis } from './Diagnosis';
import {
  markOf,
  projectMarkOf,
  rememberedReason,
  signalCodes as signalCodeSet,
  splitExpected,
} from './expected';
import { ExpectedButton, ExpectedForm, ExpectedNote, ProjectMarkNote } from './ExpectedMark';
import { formatNumber, plural, rich, t, useI18n } from './i18n';

export type AuditLevel = Tone | 'all' | 'signals';
export type AuditView = { level: AuditLevel | ''; type: string };
export const defaultAuditView: AuditView = { level: '', type: '' };
export const unresolvedFilter = 'unresolved-targets';
export const allProjects = '';

const tones: Tone[] = ['problem', 'warning', 'info'];
function levelName(level: AuditLevel) {
  switch (level) {
    case 'problem':
      return t('Problems');
    case 'warning':
      return t('Warnings');
    case 'info':
      return t('Info', { context: 'tab' });
    case 'all':
      return t('All');
    case 'signals':
      return t('Patterns');
  }
}

const signalCodes = ['cycle', 'repeated-reference', 'high-fanout'];
const signalTitle = (code: string) => {
  switch (code) {
    case 'cycle':
      return t('Reference cycle');
    case 'repeated-reference':
      return t('Repeated reference');
    case 'high-fanout':
      return t('High fan-out');
    default:
      return undefined;
  }
};
const signalRank = new Map(signalCodes.map((code, index) => [code, index]));
const titleOf = (code: string) => signalTitle(code) ?? codeTitle(code) ?? codeInfo(code).title;
const absorbing = new Set(['runtimeWorkspace', 'localFiles']);
const FILES = 20;
const ROWS = 10;

export function observationEdge(model: Model, item: Issue | Signal) {
  if (!item.node || !item.line) return undefined;
  const onLine = relationsAt(model, item.node, item.line);
  if (
    (item.code === 'manifest-mismatch' && 'absent' in item && item.absent === 'link') ||
    item.code === 'manifest-unchecked'
  ) {
    const declared = onLine.filter((edge) => edge.kind === 'declared');
    const pair = 'from' in item && item.from && item.to;
    return pair
      ? declared.find((edge) => edge.source === item.from && edge.target === item.to)
      : declared.length === 1
        ? declared[0]
        : undefined;
  }
  const target = 'target' in item ? item.target : undefined;
  if (typeof target === 'string') return onLine.find((edge) => edge.raw === target);
  return onLine.length === 1 ? onLine[0] : undefined;
}

function ofType(type: string, code: string) {
  return (
    !type || code === type || (type === unresolvedFilter && unresolvedReferenceCodes.has(code))
  );
}

type FileGroup = {
  key: string;
  node: string | null;
  root?: Root;
  base?: ExternalRoot;
  items: (Issue | Signal)[];
};

function fileGroups(
  items: (Issue | Signal)[],
  signalView: boolean,
  roots: Root[],
  baseOf: (path: string | null) => ExternalRoot | undefined = () => undefined,
  bases: ExternalRoot[] = [],
) {
  const rank = new Map([
    ...roots.map((root, index) => [root.path, index] as const),
    ...bases.map((base, index) => [base.path, roots.length + index] as const),
  ]);
  const last = roots.length + bases.length;
  const groups = new Map<string, FileGroup>();
  for (const item of items) {
    const key = item.node ?? `\n${projectOf(roots, item.node)?.path ?? ''}`;
    const group = groups.get(key);
    if (group) group.items.push(item);
    else
      groups.set(key, {
        key,
        node: item.node,
        root: projectOf(roots, item.node),
        base: baseOf(item.node),
        items: [item],
      });
  }
  const place = (group: FileGroup) => group.root?.path ?? group.base?.path ?? '';
  const largest = (group: FileGroup) =>
    Math.max(...group.items.map((item) => (item as Signal).count ?? 0));
  for (const group of groups.values())
    group.items.sort((a, b) =>
      signalView
        ? (signalRank.get(a.code) ?? 99) - (signalRank.get(b.code) ?? 99) ||
          ((b as Signal).count ?? 0) - ((a as Signal).count ?? 0) ||
          (a.line ?? 0) - (b.line ?? 0)
        : (a.line ?? 0) - (b.line ?? 0) || a.code.localeCompare(b.code),
    );
  return [...groups.values()].sort(
    (a, b) =>
      (rank.get(place(a)) ?? last) - (rank.get(place(b)) ?? last) ||
      Number(!a.node) - Number(!b.node) ||
      (signalView ? largest(b) - largest(a) : b.items.length - a.items.length) ||
      (a.node ?? '').localeCompare(b.node ?? ''),
  );
}

export default function AuditPanel({
  model,
  view,
  setView,
  project,
  setProject,
  onOpen,
  onSelect,
  onExpected,
  chosenIn,
  reveal,
  onRevealed,
  close,
}: {
  model: Model;
  view: AuditView;
  setView: (value: AuditView) => void;
  project: string;
  setProject: (value: string) => void;
  onOpen: (item: Issue | Signal) => void;
  onSelect: (id: string) => void;
  onExpected: (root: string, key: string, expected: boolean, reason?: string) => Promise<void>;
  chosenIn?: Model;
  reveal?: string;
  onRevealed?: () => void;
  close?: ReactNode;
}) {
  const { language } = useI18n();
  const nodes = nodeIndex(model);
  const split = splitExpected(model);
  const several = model.roots.length > 1;
  const only = several ? model.roots.find((root) => root.path === project) : undefined;
  const baseOf = (path: string | null) => {
    const listRoot = path ? nodes.get(path)?.listRoot : undefined;
    return listRoot ? model.external?.find((base) => base.path === listRoot) : undefined;
  };
  const issuesHere = useMemo(
    () => split.issues.filter((item) => inProject(model, only, item.node)),
    [split.issues, only],
  );
  const signalsHere = useMemo(
    () => split.signals.filter((item) => inProject(model, only, item.node)),
    [split.signals, only],
  );
  const perTone = useMemo(() => {
    const counts: Record<Tone, number> = { problem: 0, warning: 0, info: 0 };
    const subjects = new Set<string>();
    for (const item of issuesHere) {
      const info = issueInfo(item);
      counts[info.tone]++;
      if (info.tone === 'info') subjects.add(info.title);
    }
    return { ...counts, infoSubjects: [...subjects].join(' · ') || undefined };
  }, [issuesHere]);
  const level: AuditLevel = view.level || tones.find((tone) => perTone[tone] > 0) || 'all';
  const seen = useRef({ model: chosenIn ?? model, project: only?.path });
  useEffect(() => {
    const before = seen.current;
    seen.current = { model, project: only?.path };
    if (before.model === model && before.project === only?.path) return;
    if (!view.level && !view.type) return;
    const pool: (Issue | Signal)[] =
      level === 'signals'
        ? signalsHere
        : issuesHere.filter((item) => level === 'all' || issueInfo(item).tone === level);
    if (!pool.some((item) => ofType(view.type, item.code))) setView(defaultAuditView);
  });
  const signalView = level === 'signals';
  const inLevel = (item: Issue) => level === 'all' || issueInfo(item).tone === level;
  const levelPool: (Issue | Signal)[] = useMemo(
    () => (signalView ? signalsHere : issuesHere.filter(inLevel)),
    [signalView, signalsHere, issuesHere, level],
  );
  const items = useMemo(
    () => levelPool.filter((item) => ofType(view.type, item.code)),
    [levelPool, view.type],
  );
  const types = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of levelPool) counts.set(item.code, (counts.get(item.code) ?? 0) + 1);
    const order = signalView
      ? [...counts.keys()].sort((a, b) => (signalRank.get(a) ?? 99) - (signalRank.get(b) ?? 99))
      : [...counts.keys()].sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0));
    const list: [string, string, number][] = order.map((code) => {
      const sample = levelPool.find((item) => item.code === code)!;
      const titles = signalView
        ? new Set<string>()
        : new Set(
            levelPool
              .filter((item) => item.code === code)
              .map((item) => issueInfo(item as Issue).title),
          );
      const title = signalView
        ? titleOf(code)
        : titles.size === 1
          ? issueInfo(sample as Issue).title
          : codeInfo(code).title;
      return [code, title, counts.get(code) ?? 0];
    });
    const references = levelPool.filter((item) => unresolvedReferenceCodes.has(item.code)).length;
    if (level === 'all' && (references || view.type === unresolvedFilter))
      list.push([unresolvedFilter, t('References with no target found'), references]);
    if (view.type && !list.some(([code]) => code === view.type))
      list.push([view.type, titleOf(view.type), 0]);
    return list;
  }, [levelPool, level, signalView, view.type, language]);
  const infos = signalView
    ? []
    : [...new Map(items.map((item) => [issueInfo(item as Issue).title, issueInfo(item as Issue)]))];
  const single: CodeInfo | undefined =
    infos.length === 1
      ? infos[0][1]
      : !signalView && view.type && view.type !== unresolvedFilter && !items.length
        ? codeInfo(view.type)
        : undefined;
  const meaning = single?.meaning;
  const groups = useMemo(
    () => fileGroups(items, signalView, model.roots, baseOf, model.external),
    [items, signalView, model.roots, model.external],
  );
  const viewKey = `${level}\n${view.type}\n${only?.path ?? ''}`;
  type Paging = { key: string; open: Set<string>; files: number; rows: Record<string, number> };
  const [paging, setPaging] = useState<Paging>({
    key: '',
    open: new Set(),
    files: FILES,
    rows: {},
  });
  const current: Paging =
    paging.key === viewKey
      ? paging
      : { key: viewKey, open: new Set(groups[0] ? [groups[0].key] : []), files: FILES, rows: {} };
  const update = (change: Partial<Paging>) => setPaging({ ...current, ...change });
  const [revealRow, setRevealRow] = useState('');
  useEffect(() => {
    if (!reveal) return;
    onRevealed?.();
    const index = groups.findIndex((group) => group.items.some((item) => item.id === reveal));
    if (index < 0) return;
    const group = groups[index];
    const position = group.items.findIndex((item) => item.id === reveal);
    update({
      open: new Set([...current.open, group.key]),
      files: Math.max(current.files, index + 1),
      rows: {
        ...current.rows,
        [group.key]: Math.max(current.rows[group.key] ?? ROWS, position + 1),
      },
    });
    setRevealRow(`[data-audit-id="${CSS.escape(reveal)}"]`);
  });
  useEffect(() => {
    if (!revealRow) return;
    const row = content.current?.querySelector<HTMLElement>(revealRow);
    if (!row) return;
    row.scrollIntoView({ block: 'nearest' });
    row.querySelector<HTMLElement>('.file-observation-open')?.focus({ preventScroll: true });
    setRevealRow('');
  });
  const toggleFile = (key: string) => {
    const open = new Set(current.open);
    if (open.has(key)) open.delete(key);
    else open.add(key);
    update({ open });
  };
  const [openId, setOpenId] = useState('');
  const [scopeFor, setScopeFor] = useState('');
  const [marking, setMarking] = useState('');
  const [status, setStatus] = useState<{ say: () => string }>();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  useEffect(() => setStatus(undefined), [model.issues, model.signals]);
  const [sections, setSections] = useState({ expected: false, orphans: false });
  const [scrollTo, setScrollTo] = useState('');
  const content = useRef<HTMLDivElement>(null);
  const [explained, setExplained] = useState<Set<string>>(() => new Set());
  const toggleExplained = (id: string) =>
    setExplained((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  useEffect(() => {
    if (!scrollTo) return;
    const target = content.current?.querySelector(scrollTo);
    if (!target) return;
    target.scrollIntoView({ block: 'start' });
    setScrollTo('');
  });
  const expectedItems = (signalView ? split.expectedSignals : split.expectedIssues).filter(
    (item) =>
      inProject(model, only, item.node) &&
      (signalView || inLevel(item as Issue)) &&
      ofType(view.type, item.code),
  );
  const orphans = split.orphans.filter(
    (orphan) =>
      signalCodeSet.has(orphan.mark.code) === signalView &&
      ofType(view.type, orphan.mark.code) &&
      (!only || orphan.root.path === only.path),
  );
  function showSection(section: 'expected' | 'orphans') {
    const hidden = section === 'expected' ? !expectedItems.length : !orphans.length;
    if (hidden) {
      const issues =
        section === 'expected'
          ? split.expectedIssues.length > 0
          : split.orphans.some((orphan) => !signalCodeSet.has(orphan.mark.code));
      setView({ level: issues ? 'all' : 'signals', type: '' });
      setProject(allProjects);
    }
    setSections((previous) => ({ ...previous, [section]: true }));
    setScrollTo(section === 'expected' ? '.audit-expected:not(.audit-orphans)' : '.audit-orphans');
  }
  const expectedTotal = split.expectedIssues.length + split.expectedSignals.length;
  const reach = model.stats.reachability;
  const { source, patterns, exclude } = model.scope;
  const roots = new Set([...patterns, ...exclude].map((pattern) => pattern.root).filter(Boolean));
  const absorbed = patterns.filter((pattern) => absorbing.has(pattern.kind));
  const starting = patterns.filter((pattern) => !absorbing.has(pattern.kind));
  const unused =
    patterns.filter((pattern) => !pattern.references && !pattern.files).length +
    exclude.filter((pattern) => !pattern.folders).length;
  const name = (id: string) => {
    const node = nodes.get(id);
    return node?.listRoot ? node.relative : projectPath(model.roots, id);
  };
  const unreachable = items.some((item) => item.code === 'unreachable');
  const unreferenced = issuesHere.filter(
    (item) => item.code === 'unreachable' && item.class === 'orphan' && item.node,
  );
  const examples = unreferenced.slice(0, 3);
  const observed = issuesHere.length;
  const levels: AuditLevel[] = [
    ...tones.filter((tone) => perTone[tone] > 0 || level === tone),
    'all',
  ];
  const levelCount = (value: AuditLevel) =>
    value === 'all' ? observed : value === 'signals' ? signalsHere.length : perTone[value as Tone];
  const choose = (value: AuditLevel) => {
    setView({ level: value, type: '' });
    setOpenId('');
    setStatus(undefined);
  };
  const shown = groups.slice(0, current.files);
  const focusLater = (...selectors: string[]) =>
    requestAnimationFrame(() => {
      for (const selector of selectors) {
        const target = content.current?.querySelector<HTMLElement>(selector);
        if (target) return target.focus();
      }
    });
  const tabs: AuditLevel[] = [
    ...(observed ? levels : []),
    ...(signalsHere.length ? (['signals'] as AuditLevel[]) : []),
  ];
  const tabStop = tabs.includes(level) ? level : tabs[0];
  function tabKey(event: KeyboardEvent) {
    const index = tabs.indexOf(tabStop);
    const next =
      event.key === 'ArrowRight'
        ? tabs[(index + 1) % tabs.length]
        : event.key === 'ArrowLeft'
          ? tabs[(index - 1 + tabs.length) % tabs.length]
          : event.key === 'Home'
            ? tabs[0]
            : event.key === 'End'
              ? tabs.at(-1)
              : undefined;
    if (!next) return;
    event.preventDefault();
    choose(next);
    focusLater(`.audit-levels [data-level="${next}"]`);
  }
  return (
    <div className="audit-content" ref={content}>
      <div className="audit-summary">
        <div
          className="audit-levels"
          role="tablist"
          aria-label={t('Observation level')}
          onKeyDown={tabKey}
        >
          {(observed ? levels : []).map((value) => (
            <button
              key={value}
              role="tab"
              data-level={value}
              title={value === 'info' ? perTone.infoSubjects : undefined}
              aria-description={value === 'info' ? perTone.infoSubjects : undefined}
              aria-selected={level === value}
              tabIndex={tabStop === value ? 0 : -1}
              className={`audit-level${level === value ? ' active' : ''}${value !== 'all' ? ` tone-${value}` : ''}`}
              onClick={() => choose(value)}
            >
              {levelName(value)}{' '}
              <span className="audit-level-count">{formatNumber(levelCount(value))}</span>
            </button>
          ))}
          {signalsHere.length > 0 && (
            <button
              role="tab"
              data-level="signals"
              aria-selected={signalView}
              tabIndex={tabStop === 'signals' ? 0 : -1}
              className={`audit-level signals${signalView ? ' active' : ''}`}
              onClick={() => choose('signals')}
            >
              <GitBranch size={13} aria-hidden="true" />
              {levelName('signals')}{' '}
              <span className="audit-level-count">{formatNumber(signalsHere.length)}</span>
            </button>
          )}
        </div>
        {(expectedTotal > 0 || split.orphans.length > 0) && (
          <span className="audit-marks">
            {expectedTotal > 0 && (
              <button
                className="audit-expected-total"
                title={t('Opens the Expected section')}
                onClick={() => showSection('expected')}
              >
                {plural(expectedTotal, '{count} expected', '{count} expected')}
              </button>
            )}
            {expectedTotal > 0 && split.orphans.length > 0 && ' · '}
            {split.orphans.length > 0 && (
              <button
                className="audit-expected-total"
                title={t(
                  'Marks whose observation is not in the last scan: opens the section, where they can be removed',
                )}
                onClick={() => showSection('orphans')}
              >
                {t('{count} without a matching observation', { count: split.orphans.length })}
              </button>
            )}
          </span>
        )}
        {close}
        {(observed > 0 || signalView || several) && (
          <div className="audit-choices">
            {!(observed > 0 || signalView) ? null : types.length > 1 || view.type ? (
              <select
                aria-label={signalView ? t('Pattern type') : t('Observation type')}
                value={view.type}
                onChange={(e) => {
                  setView({ level, type: e.target.value });
                  setOpenId('');
                  setStatus(undefined);
                }}
              >
                <option value="">{signalView ? t('All patterns') : t('All types')}</option>
                {types.map(([code, title, n]) => (
                  <option key={code} value={code}>
                    {title} ({formatNumber(n)})
                  </option>
                ))}
              </select>
            ) : (
              types[0] && <strong className="audit-type-name">{types[0][1]}</strong>
            )}
            {meaning && <HelpHint label={t('About this observation')}>{meaning}</HelpHint>}
            {several && (
              <select
                aria-label={t('Audit project')}
                value={only?.path ?? allProjects}
                onChange={(e) => {
                  setProject(e.target.value);
                  setStatus(undefined);
                }}
              >
                <option value={allProjects}>{t('All projects')}</option>
                {model.roots.map((root) => (
                  <option key={root.path} value={root.path} title={root.path}>
                    {t('Only {name}', { name: root.name })}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}
        {status && (
          <p className="audit-expected-status" role="status">
            {status.say()}
          </p>
        )}
      </div>
      {!observed && !signalView ? (
        <p className="empty-small audit-empty">
          {only
            ? t('No observations in {name}.', { name: only.name })
            : t('No observations in this scan.')}
          {expectedItems.length ? ` ${stayBelow(expectedItems.length)}` : ''}
        </p>
      ) : (
        !items.length && (
          <p className="empty-small audit-empty">
            {signalView ? t('No patterns in this selection.') : t('No observations of this type.')}
            {expectedItems.length ? ` ${stayBelow(expectedItems.length)}` : ''}
          </p>
        )
      )}
      <div className="audit-observations">
        {shown.map((group, index) => {
          const root = group.root ?? (group.node ? undefined : only);
          const place = (item: (typeof shown)[number]) => item.root?.path ?? item.base?.path;
          const newProject =
            (several || !!group.base) && (index === 0 || place(group) !== place(shown[index - 1]));
          const open = current.open.has(group.key);
          const limit = current.rows[group.key] ?? ROWS;
          return (
            <div key={group.key} className="audit-file">
              {newProject && (
                <div
                  className="audit-project"
                  data-in-selector={
                    (!!only && root?.path === only.path && !group.base) || undefined
                  }
                  title={
                    root
                      ? t('Project: {path}', { path: root.path })
                      : group.base
                        ? group.base.path
                        : undefined
                  }
                >
                  <FolderOpen size={13} aria-hidden="true" />
                  <strong>
                    {root
                      ? root.name
                      : group.base
                        ? externalLabel(group.base)
                        : group.node
                          ? t('Outside open projects', { context: 'audit' })
                          : t('All projects')}
                  </strong>
                </div>
              )}
              <div className="observation-group audit-file-group" data-audit-file={group.key}>
                <button
                  className="observation-group-head"
                  aria-expanded={open}
                  title={group.node ?? undefined}
                  onClick={() => toggleFile(group.key)}
                >
                  {open ? (
                    <ChevronDown size={14} aria-hidden="true" />
                  ) : (
                    <ChevronRight size={14} aria-hidden="true" />
                  )}
                  <FileText size={13} aria-hidden="true" />
                  <strong>{group.node ? name(group.node) : t('No source file')}</strong>
                  {group.items.length > 1 && (
                    <span className="observation-group-count">
                      · {formatNumber(group.items.length)}
                    </span>
                  )}
                </button>
                {open && (
                  <>
                    <ol>
                      {group.items.slice(0, limit).map((item) => {
                        const info = signalView ? undefined : issueInfo(item as Issue);
                        const detail = openId === item.id;
                        const where = item.node
                          ? `${name(item.node)}${item.line ? `:${item.line}` : ''}`
                          : '';
                        const subject = describe(item, where);
                        const formKey = root && item.key ? `${root.path}\n${item.key}` : '';
                        const text = shortText(item, model);
                        const unsure = inconclusive(item);
                        const type = info ? info.title : titleOf(item.code);
                        const row = `[data-audit-id="${CSS.escape(item.id)}"]`;
                        const form = formKey && marking === formKey && (
                          <ExpectedForm
                            subject={subject}
                            initial={drafts[formKey] ?? rememberedReason(root!.path, item.key!)}
                            onDraft={(reason) => setDrafts({ ...drafts, [formKey]: reason })}
                            onCancel={() => {
                              setDrafts(({ [formKey]: _dropped, ...rest }) => rest);
                              setMarking('');
                              focusLater(`${row} .expected-button`);
                            }}
                            onSubmit={async (reason) => {
                              await onExpected(root!.path, item.key!, true, reason);
                              setMarking('');
                              setOpenId('');
                              setStatus({
                                say: () =>
                                  t('Marked as expected: {subject}.', {
                                    subject: describe(item, where),
                                  }),
                              });
                              const next = group.items[group.items.indexOf(item) + 1];
                              focusLater(
                                ...(next
                                  ? [
                                      `[data-audit-id="${CSS.escape(next.id)}"] .file-observation-open`,
                                    ]
                                  : []),
                                `[data-audit-file="${CSS.escape(group.key)}"] .observation-group-head`,
                                '.audit-levels [tabindex="0"]',
                                '.audit-summary select',
                              );
                            }}
                          />
                        );
                        return (
                          <li
                            key={item.id}
                            className={`file-observation audit-row-item${detail ? ' open' : ''}`}
                            data-audit-id={item.id}
                          >
                            <div
                              className={`file-observation-row audit-line${info ? ` tone-${info.tone}` : ' signal'}`}
                            >
                              {item.node ? (
                                <button
                                  className="file-observation-line"
                                  title={
                                    item.line
                                      ? t('Open {path} at line {line}', {
                                          path: item.node,
                                          line: String(item.line),
                                        })
                                      : t('Open {path}', { path: item.node })
                                  }
                                  aria-label={
                                    item.line
                                      ? t('Go to line {line} of {name}', {
                                          line: String(item.line),
                                          name: name(item.node),
                                        })
                                      : t('Open {name}', { name: name(item.node) })
                                  }
                                  onClick={() => onOpen(item)}
                                >
                                  {item.line ? `L${item.line}` : <FileText size={12} />}
                                </button>
                              ) : (
                                <span className="file-observation-line" aria-hidden="true">
                                  —
                                </span>
                              )}
                              <button
                                className="file-observation-open"
                                aria-expanded={detail}
                                aria-label={
                                  detail
                                    ? t('Close detail: {subject}', {
                                        subject: withNote(subject, unsure),
                                      })
                                    : t('View detail: {subject}', {
                                        subject: withNote(subject, unsure),
                                      })
                                }
                                title={text || type}
                                onClick={() => {
                                  setOpenId(detail ? '' : item.id);
                                  setMarking('');
                                }}
                              >
                                {text ? (
                                  <span
                                    className={
                                      'target' in item && item.target !== undefined
                                        ? 'file-observation-target'
                                        : 'file-observation-text'
                                    }
                                  >
                                    {text}
                                  </span>
                                ) : null}
                                {unsure && (
                                  <small className="file-observation-type inconclusive">
                                    {inconclusiveNote()}
                                  </small>
                                )}
                                {(!single || !text) && (
                                  <small
                                    className="file-observation-type"
                                    title={issueInfo(item as Issue).meaning}
                                  >
                                    {type}
                                  </small>
                                )}
                                {detail ? (
                                  <ChevronDown size={13} aria-hidden="true" />
                                ) : (
                                  <ChevronRight size={13} aria-hidden="true" />
                                )}
                              </button>
                            </div>
                            {detail && (
                              <div className="occurrence-detail">
                                {item.node && item.line && item.line > 0 ? (
                                  <button
                                    className="text-button audit-jump"
                                    title={item.node}
                                    onClick={() => onOpen(item)}
                                  >
                                    {t('Open {name} at line {line}', {
                                      name: name(item.node),
                                      line: item.line,
                                    })}
                                  </button>
                                ) : null}
                                {signalView ? (
                                  <>
                                    {formKey && (
                                      <div className="diagnosis-actions">
                                        <ExpectedButton
                                          subject={subject}
                                          open={marking === formKey}
                                          onClick={() =>
                                            setMarking(marking === formKey ? '' : formKey)
                                          }
                                        />
                                      </div>
                                    )}
                                    {form}
                                  </>
                                ) : (
                                  <Diagnosis
                                    diagnosis={diagnose(
                                      model,
                                      item as Issue,
                                      observationEdge(model, item),
                                    )}
                                    source={
                                      item.node && !withheldText(nodes.get(item.node))
                                        ? item.node
                                        : undefined
                                    }
                                    version={item.node ? nodes.get(item.node)?.sha256 : undefined}
                                    onSelect={onSelect}
                                    meaning={!single}
                                    scope={{
                                      open: scopeFor === item.id,
                                      onToggle: () => {
                                        setScopeFor(scopeFor === item.id ? '' : item.id);
                                        setMarking('');
                                      },
                                    }}
                                    actions={
                                      formKey && (
                                        <ExpectedButton
                                          subject={subject}
                                          open={marking === formKey}
                                          onClick={() => {
                                            setMarking(marking === formKey ? '' : formKey);
                                            setScopeFor('');
                                          }}
                                        />
                                      )
                                    }
                                  >
                                    {form}
                                  </Diagnosis>
                                )}
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ol>
                    {group.items.length > limit && (
                      <button
                        className="observation-more"
                        onClick={() => {
                          update({ rows: { ...current.rows, [group.key]: limit + ROWS } });
                          if (limit + ROWS >= group.items.length)
                            focusLater(
                              `[data-audit-id="${CSS.escape(group.items[limit].id)}"] .file-observation-open`,
                            );
                        }}
                      >
                        {rich('Show {count} more<span> · {left} left</span>', {
                          count: Math.min(ROWS, group.items.length - limit),
                          left: group.items.length - limit,
                          span: (chunks) => <span>{chunks}</span>,
                        })}
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          );
        })}
        {groups.length > current.files && (
          <button
            className="observation-more audit-more-files"
            onClick={() => {
              update({ files: current.files + FILES });
              if (current.files + FILES >= groups.length)
                focusLater(
                  `[data-audit-file="${CSS.escape(groups[current.files].key)}"] .observation-group-head`,
                );
            }}
          >
            {rich('Show {count} more files<span> · {left} left</span>', {
              count: Math.min(FILES, groups.length - current.files),
              left: groups.length - current.files,
              span: (chunks) => <span>{chunks}</span>,
            })}
          </button>
        )}
      </div>
      {unreachable && (!only || examples.length > 0) && (
        <p className="audit-counting">
          {only
            ? plural(
                unreferenced.length,
                'No other file links to {count} file in {project}.',
                'No other file links to {count} files in {project}.',
                { project: only.name },
              )
            : reach && reach.orphans && !reach.islands && !reach.exempt
              ? plural(
                  reach.orphans,
                  'No other file links to {count} file.',
                  'No other file links to {count} files.',
                )
              : reach
                ? plural(
                    reach.starts.length,
                    'Following links from {count} starting file leaves some files out. {causes}.',
                    'Following links from {count} starting files leaves some files out. {causes}.',
                    {
                      causes: [
                        reach.orphans &&
                          plural(
                            reach.orphans,
                            '{count} file with no incoming links',
                            '{count} files with no incoming links',
                          ),
                        reach.islands &&
                          plural(
                            reach.islands,
                            '{count} file referenced only by files without a path',
                            '{count} files referenced only by files without a path',
                          ),
                        reach.exempt &&
                          plural(
                            reach.exempt,
                            '{count} exempt by the declared scope',
                            '{count} exempt by the declared scope',
                          ),
                      ]
                        .filter(Boolean)
                        .join(', '),
                    },
                  )
                : t('No entry point: reachability was not computed.')}
          {examples.map((issue) => (
            <button key={issue.id} title={issue.node!} onClick={() => onSelect(issue.node!)}>
              {several ? writtenPath(model, issue.node!) : name(issue.node!)}
            </button>
          ))}
        </p>
      )}
      {source && (
        <details className="audit-scope">
          <summary>
            {[
              source === 'flag'
                ? t('Declared scope by --scope')
                : roots.size > 1
                  ? t('Declared scope in {count} manifests', { count: roots.size })
                  : t('Declared scope in agent-architecture.json'),
              plural(patterns.length + exclude.length, '{count} pattern', '{count} patterns'),
              absorbed.length
                ? t('absorbs {references} and {files}', {
                    references: plural(
                      absorbed.reduce((sum, pattern) => sum + pattern.references, 0),
                      '{count} reference',
                      '{count} references',
                    ),
                    files: plural(
                      absorbed.reduce((sum, pattern) => sum + pattern.files, 0),
                      '{count} file',
                      '{count} files',
                    ),
                  })
                : '',
              starting.length
                ? plural(
                    starting.reduce((sum, pattern) => sum + pattern.files, 0),
                    '{count} file declared as a starting point (entry or implicit load)',
                    '{count} files declared as starting points (entries or implicit loads)',
                  )
                : '',
              unused ? t('{count} with no effect', { count: unused }) : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </summary>
          <ul>
            {patterns.map((pattern, index) => (
              <li
                key={index}
                className={!pattern.references && !pattern.files ? 'unused' : undefined}
              >
                <span className="audit-tag">{scopeKinds[pattern.kind]}</span>
                <code>{pattern.pattern}</code>
                <span>
                  {absorbing.has(pattern.kind)
                    ? t('{references} · {files}', {
                        references: plural(
                          pattern.references,
                          '{count} reference absorbed',
                          '{count} references absorbed',
                        ),
                        files: plural(pattern.files, '{count} file', '{count} files'),
                      })
                    : plural(
                        pattern.files,
                        '{count} file as a starting point',
                        '{count} files as starting points',
                      )}
                  {!pattern.references && !pattern.files ? ` · ${t('no effect')}` : ''}
                </span>
                {roots.size > 1 && pattern.root && (
                  <small title={pattern.root}>{pattern.root.split('/').at(-1)}</small>
                )}
              </li>
            ))}
            {exclude.map((pattern, index) => (
              <li key={`exclude-${index}`} className={!pattern.folders ? 'unused' : undefined}>
                <span className="audit-tag">{t('Excluded folder')}</span>
                <code>{pattern.pattern}</code>
                <span>
                  {plural(pattern.folders, '{count} folder', '{count} folders')}
                  {!pattern.folders ? ` · ${t('no effect')}` : ''}
                </span>
                {roots.size > 1 && pattern.root && (
                  <small title={pattern.root}>{pattern.root.split('/').at(-1)}</small>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
      {expectedItems.length > 0 && (
        <details
          className="audit-expected"
          open={sections.expected}
          onToggle={(event) => {
            const open = (event.currentTarget as HTMLDetailsElement).open;
            if (open !== sections.expected)
              setSections((previous) => ({ ...previous, expected: open }));
          }}
        >
          <summary>
            <BadgeCheck size={13} aria-hidden="true" />
            {t('Expected ({count})', { count: expectedItems.length })}
          </summary>
          {expectedItems.map((item) => {
            const root = projectOf(model.roots, item.node)!;
            const where = `${several ? `${root.name}/` : ''}${projectPath(model.roots, item.node!)}${item.line ? `:${item.line}` : ''}`;
            const subject = describe(item, where);
            const text = shortText(item, model);
            const explainId = `expected:${item.id}`;
            const open = !signalCodeSet.has(item.code) && explained.has(explainId);
            return (
              <div className="audit-expected-item" key={item.id} data-audit-id={explainId}>
                <button
                  className="audit-row expected"
                  title={t('Source file: {path}', {
                    path: `${item.node}${item.line ? `:${item.line}` : ''}`,
                  })}
                  onClick={() => onOpen(item)}
                >
                  <span>
                    <b>
                      {signalCodeSet.has(item.code) ? titleOf(item.code) : issueInfo(item).title}
                    </b>
                    {text ? ` · ${text}` : ''}
                    <small>{where}</small>
                  </span>
                  <ChevronRight size={14} />
                </button>
                <div className="audit-expected-actions">
                  {markOf(model, item) ? (
                    <ExpectedNote
                      mark={markOf(model, item)!}
                      subject={subject}
                      onUndo={async () => {
                        await onExpected(root.path, item.key!, false);
                        setStatus({
                          say: () => t('Unmarked: {subject}.', { subject: describe(item, where) }),
                        });
                        focusLater('.audit-expected summary', '.audit-levels [tabindex="0"]');
                      }}
                    />
                  ) : (
                    <ProjectMarkNote reason={projectMarkOf(item)!.reason} />
                  )}
                  {!signalCodeSet.has(item.code) && (
                    <button
                      className="audit-explain"
                      aria-expanded={open}
                      aria-label={
                        open
                          ? t('Hide detail: {subject}', { subject })
                          : t('View detail: {subject}', { subject })
                      }
                      onClick={() => toggleExplained(explainId)}
                    >
                      {open ? t('Hide') : t('View detail')}
                    </button>
                  )}
                </div>
                {open && (
                  <div className="audit-diagnosis">
                    <Diagnosis
                      diagnosis={diagnose(model, item as Issue, observationEdge(model, item))}
                      source={
                        item.node && !withheldText(nodes.get(item.node)) ? item.node : undefined
                      }
                      version={item.node ? nodes.get(item.node)?.sha256 : undefined}
                      onSelect={onSelect}
                      meaning
                      scope={{
                        open: scopeFor === explainId,
                        onToggle: () => setScopeFor(scopeFor === explainId ? '' : explainId),
                      }}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </details>
      )}
      {orphans.length > 0 && (
        <details
          className="audit-expected audit-orphans"
          open={sections.orphans}
          onToggle={(event) => {
            const open = (event.currentTarget as HTMLDetailsElement).open;
            if (open !== sections.orphans)
              setSections((previous) => ({ ...previous, orphans: open }));
          }}
        >
          <summary>
            <BadgeCheck size={13} aria-hidden="true" />
            {t('Marks without an observation ({count})', { count: orphans.length })}
          </summary>
          {orphans.map(({ root, key, mark }) => {
            const subject = describeIn(
              titleOf(mark.code),
              mark.target,
              `${several ? `${root.name}/` : ''}${mark.path ?? root.name}`,
            );
            return (
              <div className="audit-expected-item orphan" key={`${root.path}\n${key}`}>
                <p className="audit-orphan">
                  <b>{titleOf(mark.code)}</b>
                  <small title={t('Project: {path}', { path: root.path })}>
                    {several ? `${root.name}/` : ''}
                    {mark.path ?? root.name}
                    {mark.target ? (
                      <>
                        {' '}
                        → <code>{mark.target}</code>
                      </>
                    ) : null}
                  </small>
                </p>
                <ExpectedNote
                  mark={mark}
                  subject={subject}
                  undo={t('Remove mark')}
                  onUndo={async () => {
                    await onExpected(root.path, key, false);
                    setStatus({
                      say: () =>
                        t('Mark removed: {subject}.', {
                          subject: describeIn(
                            titleOf(mark.code),
                            mark.target,
                            `${several ? `${root.name}/` : ''}${mark.path ?? root.name}`,
                          ),
                        }),
                    });
                  }}
                />
              </div>
            );
          })}
        </details>
      )}
    </div>
  );
}

function describeIn(title: string, target: string | null | undefined, where: string) {
  const what = target ? t('{title} ({target})', { title, target }) : title;
  return where ? t('{what} in {where}', { what, where }) : what;
}

function describe(item: Issue | Signal, where: string) {
  const title = 'form' in item && item.form ? issueInfo(item).title : titleOf(item.code);
  return describeIn(title, 'target' in item ? item.target : undefined, where);
}

function stayBelow(count: number) {
  return plural(
    count,
    '{count} marked as expected stays below.',
    '{count} marked as expected stay below.',
  );
}

function withNote(subject: string, unsure: boolean) {
  return unsure ? t('{subject}, {note}', { subject, note: inconclusiveNote() }) : subject;
}
