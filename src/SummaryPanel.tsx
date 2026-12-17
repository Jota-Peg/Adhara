import { useEffect, useId, useRef, useState } from 'react';
import type { CSSProperties, FocusEvent, KeyboardEvent, ReactNode, RefObject } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useI18n } from './i18n';
import type { Translator } from './i18n';
import { settledDestinations } from './expected';
import { inboundWord, outsideWord } from './FolderMap';
import { nodeIndex, projectOf } from './observations';
import type { PartialCause } from './partialReading';
import { within } from './scopeNavigation';
import {
  everyProject,
  folderFacts,
  inventoryCut,
  placeOf,
  referenceFacts,
  scanFacts,
  selectable,
} from './summary';
import type { Model, Relation } from './types';
import { analyzedExtensions, relations } from './types';
import './summary.css';

export type SummaryTab = 'scan' | 'references';
const TABS: SummaryTab[] = ['scan', 'references'];
const PAGE = 30;
const EXTENSIONS_SHOWN = 6;

export function sizeText(bytes: number, t: Translator['t']) {
  if (bytes < 1024) return t('{size} B', { size: bytes });
  if (bytes < 1024 * 1024) return t('{size} KB', { size: Math.round(bytes / 102.4) / 10 });
  return t('{size} MB', { size: Math.round(bytes / 104857.6) / 10 });
}

export function summaryTitle(model: Model, project: string, t: Translator['t']) {
  const root = model.roots.find((item) => item.path === project);
  return root ? t('Summary · {project}', { project: root.name }) : t('Summary · all projects');
}

type Row = {
  key: string;
  name: ReactNode;
  detail?: ReactNode;
  detailTitle?: string;
  number?: ReactNode;
  tone?: 'warning' | 'problem';
  onSelect?: () => void;
  title?: string;
  expanded?: boolean;
  onToggle?: () => void;
  nested?: boolean;
};

function Line({ row }: { row: Row }) {
  const toggle = row.onToggle && (
    <button
      className="summary-name summary-toggle"
      aria-expanded={row.expanded}
      title={row.title}
      onClick={row.onToggle}
    >
      {row.expanded ? (
        <ChevronDown size={13} aria-hidden="true" />
      ) : (
        <ChevronRight size={13} aria-hidden="true" />
      )}
      <span>{row.name}</span>
    </button>
  );
  return (
    <li className={`summary-row${row.nested ? ' is-nested' : ''}`} data-row={row.key}>
      {toggle ??
        (row.onSelect ? (
          <button className="summary-name summary-link" title={row.title} onClick={row.onSelect}>
            {row.name}
          </button>
        ) : (
          <span className="summary-name" title={row.title}>
            {row.name}
          </span>
        ))}
      <span
        className="summary-detail"
        title={row.detailTitle ?? (typeof row.detail === 'string' ? row.detail : undefined)}
      >
        {row.detail}
      </span>
      <span className={`summary-number${row.tone ? ` tone-${row.tone}` : ''}`}>{row.number}</span>
    </li>
  );
}

function Block({
  id,
  title,
  detail,
  number,
  tone,
  numberTitle,
  rows,
}: {
  id: string;
  title?: ReactNode;
  detail?: ReactNode;
  number?: ReactNode;
  tone?: 'warning';
  numberTitle?: string;
  rows: Row[];
}) {
  const heading = useId();
  return (
    <section
      className="summary-block"
      aria-labelledby={title ? heading : undefined}
      data-block={id}
    >
      {title && (
        <h3 className="summary-heading">
          <span id={heading}>{title}</span>
          <span className="summary-detail">{detail}</span>
          <span
            className={`summary-number${tone ? ` tone-${tone}` : ''}`}
            title={numberTitle}
            data-number=""
          >
            {number}
          </span>
        </h3>
      )}
      {rows.length > 0 && (
        <ul>
          {rows.map((row) => (
            <Line key={row.key} row={row} />
          ))}
        </ul>
      )}
    </section>
  );
}

export function SummaryContent({
  model,
  project,
  setProject,
  folder,
  tab,
  setTab,
  onSelect,
  onEdge,
  onLimits,
  onUnresolved,
  focusTab = false,
  onFocused,
}: {
  model: Model;
  project: string;
  setProject: (value: string) => void;
  folder: string;
  tab: SummaryTab;
  setTab: (value: SummaryTab) => void;
  onSelect: (id: string) => void;
  onEdge: (id: string) => void;
  onLimits: (cause: PartialCause) => void;
  onUnresolved: () => void;
  focusTab?: boolean;
  onFocused?: () => void;
}) {
  const { t, plural, formatNumber, formatDate } = useI18n();
  const tabs = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<Record<string, number>>({});
  const [focusRow, setFocusRow] = useState('');
  useEffect(() => {
    if (!focusRow) return;
    const row = panel.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(focusRow)}"]`);
    const target = row?.querySelector<HTMLElement>('button') ?? row;
    if (target && !target.matches('button')) target.tabIndex = -1;
    target?.focus();
    setFocusRow('');
  }, [focusRow, open]);
  const several = model.roots.length > 1;
  const only = model.roots.find((root) => root.path === project);
  const chosen = only?.path ?? everyProject;
  useEffect(() => {
    if (!focusTab) return;
    tabs.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
    onFocused?.();
  }, [focusTab, onFocused]);
  useEffect(() => setOpen({}), [chosen, folder, model]);
  const toggle = (key: string) =>
    setOpen((previous) => {
      const next = { ...previous };
      if (next[key]) delete next[key];
      else next[key] = PAGE;
      return next;
    });
  const more = (key: string) =>
    setOpen((previous) => ({ ...previous, [key]: (previous[key] ?? PAGE) + PAGE }));
  const nodes = nodeIndex(model);
  const place = (path: string) => placeOf(model, path, chosen);
  const fileName = (path: string) => (
    <bdi className="summary-path" title={path}>
      {place(path)}
    </bdi>
  );
  const tabName = (value: SummaryTab) => (value === 'scan' ? t('Scan') : t('References'));
  function tabKey(event: KeyboardEvent) {
    const index = TABS.indexOf(tab);
    const next =
      event.key === 'ArrowRight'
        ? TABS[(index + 1) % TABS.length]
        : event.key === 'ArrowLeft'
          ? TABS[(index - 1 + TABS.length) % TABS.length]
          : event.key === 'Home'
            ? TABS[0]
            : event.key === 'End'
              ? TABS.at(-1)
              : undefined;
    if (!next) return;
    event.preventDefault();
    setTab(next);
    requestAnimationFrame(() =>
      tabs.current?.querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus(),
    );
  }
  function listed<T>(
    key: string,
    items: T[],
    row: (item: T, index: number) => Row,
    first = 0,
  ): Row[] {
    const limit = open[key] ?? first;
    if (!limit) return [];
    const nested = !first;
    const rows = items.slice(0, limit).map((item, index) => ({ ...row(item, index), nested }));
    const left = items.length - limit;
    if (left > 0)
      rows.push({
        key: `${key}-more`,
        name: t('Show {count} more · {left} left', { count: Math.min(PAGE, left), left }),
        onSelect: () => {
          more(key);
          setFocusRow(row(items[limit], limit).key);
        },
        nested,
      });
    return rows;
  }

  function scan() {
    const facts = scanFacts(model, chosen);
    const externalMemory = model.external?.some(
      (root) =>
        root.role === 'memory' &&
        root.harness.includes('claude-code') &&
        (!only || root.linkedTo.includes(only.path)),
    );
    const at = model.delta?.current.at;
    const when = at
      ? new Date(at).toDateString() === new Date().toDateString()
        ? t('Scanned today at {time}', { time: formatDate(at, 'time') })
        : t('Scanned on {date} at {time}', {
            date: formatDate(at, 'date'),
            time: formatDate(at, 'time'),
          })
      : '';
    const extensions = facts.extensions.slice(0, EXTENSIONS_SHOWN).map((item) =>
      t('{extension} {count}', {
        extension: item.extension || t('no extension'),
        count: item.count,
      }),
    );
    const rest = facts.extensions.length - EXTENSIONS_SHOWN;
    if (rest > 0) extensions.push(plural(rest, '+{count} more', '+{count} more'));
    const cut = inventoryCut(model, chosen);
    const files = (
      [
        {
          key: 'read',
          name: t('Read for references'),
          detail: analyzedExtensions.join(' '),
          number: formatNumber(facts.read),
        },
        {
          key: 'other',
          name: t('Other types'),
          detail: extensions.join(' · '),
          detailTitle: facts.extensions
            .map((item) => `${item.extension || t('no extension')} ${formatNumber(item.count)}`)
            .join('\n'),
          number: formatNumber(facts.otherTypes),
        },
        {
          key: 'limit',
          name: t('Not read', { context: 'files' }),
          detail: !facts.limited
            ? undefined
            : facts.limitedBy.length === 1 && facts.limitedBy[0] === 'size'
              ? t('larger than the size limit')
              : facts.limitedBy.length === 1
                ? t('beyond the text budget of the scan')
                : t('size limit or text budget'),
          number: formatNumber(facts.limited),
          tone: facts.limited ? 'warning' : undefined,
          onSelect: facts.limited ? () => onLimits('text') : undefined,
        },
        ...(facts.failed
          ? [
              {
                key: 'unreadable',
                name: t('Read failures'),
                number: formatNumber(facts.failed),
                tone: 'warning' as const,
                onSelect: () => onLimits('unreadable'),
              },
            ]
          : []),
      ] as Row[]
    ).filter((row) => row.key === 'limit' || row.number !== formatNumber(0));
    const others: Row[] = [
      ...(facts.partlyRead
        ? [
            {
              key: 'depth',
              name: t('Read in part'),
              detail: t('JSON beyond the depth read'),
              number: formatNumber(facts.partlyRead),
              tone: 'warning' as const,
              onSelect: () => onLimits('depth'),
            },
          ]
        : []),
      ...(facts.unlisted
        ? [
            {
              key: 'unlisted',
              name: t('Listing failures'),
              number: formatNumber(facts.unlisted),
              tone: 'warning' as const,
              onSelect: () => onLimits('unreadable'),
            },
          ]
        : []),
      ...(cut
        ? [
            {
              key: 'inventory',
              name: t('Items not listed'),
              number: cut.atLeast
                ? t('at least {count}', { count: cut.omitted })
                : formatNumber(cut.omitted),
              tone: 'warning' as const,
              onSelect: () => onLimits('inventory'),
            },
          ]
        : []),
      {
        key: 'symlinks',
        name: t('Symlinks'),
        number: formatNumber(facts.symlinks),
      },
    ].filter((row) => row.number !== formatNumber(0));
    return (
      <>
        {when && <p className="summary-meta">{when}</p>}
        <Block
          id="files"
          title={
            several && only
              ? t('Files listed in {project}', { project: only.name })
              : t('Files listed')
          }
          number={formatNumber(facts.listed)}
          rows={files}
        />
        <Block id="scan-apart" rows={others} />
        {externalMemory && (
          <p className="summary-meta">
            {t(
              'These totals cover project files. External Claude Code memory appears separately on the map.',
            )}
          </p>
        )}
      </>
    );
  }

  function references() {
    const settled = settledDestinations(model);
    const facts = referenceFacts(model, chosen, settled);
    const relationsCut = model.stats.relations;
    const syntax = facts.bySyntax
      .map((item) =>
        t('{syntax} {count}', { syntax: relations[item.kind] ?? item.kind, count: item.count }),
      )
      .join(' · ');
    const project: Row[] = [
      {
        key: 'written',
        name: t('Written references'),
        detail: syntax,
        detailTitle: syntax.split(' · ').join('\n'),
        number: formatNumber(facts.written),
      },
      {
        key: 'unresolved',
        name: t('Targets not found'),
        detail: facts.expected
          ? plural(facts.expected, '+{count} expected', '+{count} expected')
          : undefined,
        number: formatNumber(facts.notFound),
        onSelect: facts.notFound || facts.expected ? onUnresolved : undefined,
      },
      ...(relationsCut?.complete === false
        ? [
            {
              key: 'relations-cut',
              name: t('Relations left out'),
              detail: t('limit of {max} relations', { max: relationsCut.max }),
              number: formatNumber(relationsCut.omitted),
              tone: 'warning' as const,
              onSelect: () => onLimits('relations'),
            },
          ]
        : []),
    ].filter((row) =>
      row.key === 'unresolved' ? facts.notFound || facts.expected : row.number !== formatNumber(0),
    );
    const blocks = [<Block key="project" id="project-references" rows={project} />];
    const folderNode = folder ? nodes.get(folder) : undefined;
    if (
      folderNode?.kind === 'directory' &&
      (!only || projectOf(model.roots, folder)?.path === only.path)
    ) {
      const { sums, folders, files, symlinks } = folderFacts(model, folder);
      const { totals } = sums;
      const count = (place: string, relations: Relation[]) =>
        t('{place} {count}', { place, count: relations.length });
      const leaving = sums.outside.flatMap((group) => group.relations);
      const arriving = sums.inbound.flatMap((group) => group.relations);
      const reference = (edge: Relation): Row => ({
        key: `edge-${edge.id}`,
        name: fileName(edge.origin),
        title: edge.origin,
        onSelect: () => onSelect(edge.origin),
        detail: (
          <>
            {'→ '}
            {selectable(nodes.get(edge.target)) ? (
              <button className="summary-link" onClick={() => onSelect(edge.target)}>
                {fileName(edge.target)}
              </button>
            ) : (
              <bdi className="summary-path">{edge.raw}</bdi>
            )}
          </>
        ),
        number: (
          <button
            className="summary-link"
            aria-label={t('View the evidence of the reference {id}', { id: edge.id })}
            onClick={() => onEdge(edge.id)}
          >
            {t('L{line}', { line: String(edge.line) })}
          </button>
        ),
      });
      const leaveKey = `leave:${folder}`,
        arriveKey = `arrive:${folder}`;
      const leaveWords = sums.outside
        .map((group) =>
          count(outsideWord(t, group.kind, group.projects, group.base), group.relations),
        )
        .join(' · ');
      const arriveWords = sums.inbound
        .map((group) => count(inboundWord(t, group.kind, group.projects), group.relations))
        .join(' · ');
      const root = model.roots.find((item) => item.path === folder);
      const nested = model.roots.filter(
        (item) => item.path !== folder && within(item.path, folder),
      );
      const projects = nested.map((item) => item.name).join(', ');
      const title = root
        ? nested.length
          ? plural(
              nested.length,
              'In the root folder of {project}, with the project {projects}',
              'In the root folder of {project}, with the projects {projects}',
              { project: root.name, projects },
            )
          : t('In the root folder of {project}', { project: root.name })
        : nested.length
          ? plural(
              nested.length,
              'In the folder {folder}, with the project {projects}',
              'In the folder {folder}, with the projects {projects}',
              { folder: place(folder), projects },
            )
          : t('In the folder {folder}', { folder: place(folder) });
      blocks.push(
        <Block
          key="folder"
          id="folder-references"
          title={title}
          rows={[
            {
              key: 'items',
              name: t('Items'),
              detail: [
                plural(folders, '{count} folder', '{count} folders'),
                plural(files, '{count} file', '{count} files'),
                ...(symlinks ? [plural(symlinks, '{count} symlink', '{count} symlinks')] : []),
              ].join(' · '),
              number: formatNumber(sums.items.length),
            },
            { key: 'written-here', name: t('Written here'), number: formatNumber(totals.written) },
            {
              key: 'between',
              name: t('Between items'),
              number: formatNumber(totals.between),
            },
            {
              key: 'inside',
              name: t('Inside an item'),
              number: formatNumber(totals.internal),
            },
            {
              key: 'leave',
              name: t('Leave the folder'),
              detail: leaveWords,
              detailTitle: leaveWords.split(' · ').join('\n'),
              number: formatNumber(totals.outside),
              ...(leaving.length
                ? { expanded: !!open[leaveKey], onToggle: () => toggle(leaveKey) }
                : {}),
            },
            ...listed(leaveKey, leaving, reference),
            {
              key: 'arrive',
              name: t('Arrive from outside'),
              detail: arriveWords,
              number: formatNumber(totals.inbound),
              ...(arriving.length
                ? { expanded: !!open[arriveKey], onToggle: () => toggle(arriveKey) }
                : {}),
            },
            ...listed(arriveKey, arriving, reference),
          ]}
        />,
      );
    }
    return blocks;
  }

  return (
    <div className="summary-content">
      <div className="summary-tabs">
        <div
          className="audit-levels"
          role="tablist"
          aria-label={t('Summary tabs')}
          ref={tabs}
          onKeyDown={tabKey}
        >
          {TABS.map((value) => (
            <button
              key={value}
              id={`summary-tab-${value}`}
              role="tab"
              data-tab={value}
              aria-selected={tab === value}
              aria-controls="summary-tabpanel"
              tabIndex={tab === value ? 0 : -1}
              className={`audit-level${tab === value ? ' active' : ''}`}
              onClick={() => setTab(value)}
            >
              {tabName(value)}
            </button>
          ))}
        </div>
        {several && (
          <select
            aria-label={t('Summary project')}
            value={chosen}
            onChange={(event) => setProject(event.target.value)}
          >
            <option value={everyProject}>{t('All projects')}</option>
            {model.roots.map((root) => (
              <option key={root.path} value={root.path} title={root.path}>
                {t('Only {name}', { name: root.name })}
              </option>
            ))}
          </select>
        )}
      </div>
      <div
        ref={panel}
        id="summary-tabpanel"
        className="summary-tabpanel"
        role="tabpanel"
        aria-labelledby={`summary-tab-${tab}`}
        data-tab={tab}
      >
        {tab === 'scan' ? scan() : references()}
      </div>
    </div>
  );
}

export function SummaryPopover({
  anchor,
  title,
  heading = title,
  onClose,
  children,
}: {
  anchor: RefObject<HTMLButtonElement | null>;
  title: string;
  heading?: string;
  onClose: (focus: boolean) => void;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [place] = useState<CSSProperties>(() => {
    const rect = anchor.current?.getBoundingClientRect();
    const footer = document.querySelector('.app-footer')?.getBoundingClientRect();
    const top = (rect?.bottom ?? 40) + 4;
    return {
      top,
      right: Math.max(4, innerWidth - (rect?.right ?? innerWidth - 8)),
      maxHeight: `${Math.max(160, Math.floor((footer?.top ?? innerHeight) - top - 8))}px`,
    };
  });
  useEffect(() => {
    const away = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!panel.current?.contains(target) && !anchor.current?.contains(target)) onClose(false);
    };
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || document.querySelector('[aria-modal="true"]')) return;
      event.preventDefault();
      event.stopPropagation();
      onClose(true);
    };
    const resize = () => onClose(false);
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', escape, true);
    window.addEventListener('resize', resize);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', escape, true);
      window.removeEventListener('resize', resize);
    };
  }, [anchor, onClose]);
  const leave = (event: FocusEvent) => {
    const next = event.relatedTarget as Node | null;
    if (next && !panel.current?.contains(next) && !anchor.current?.contains(next)) onClose(false);
  };
  return (
    <div
      ref={panel}
      id="summary-popover"
      className="summary-popover"
      role="dialog"
      aria-label={title}
      style={place}
      onBlur={leave}
    >
      <div className="summary-popover-title">
        <strong>{heading}</strong>
      </div>
      {children}
    </div>
  );
}
