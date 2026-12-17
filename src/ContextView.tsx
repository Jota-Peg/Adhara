import { HelpHint } from './MenuButton';
import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  CSSProperties,
  FocusEvent,
  KeyboardEvent,
  MouseEvent,
  ReactNode,
  RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight } from 'lucide-react';
import { ApiError, readContext } from './api';
import {
  CONTEXT_HARNESSES,
  commandText,
  conditionTip,
  configLines,
  cutText,
  defaultHarness,
  demandText,
  enteredBytes,
  folderNotices,
  harnessName,
  memoryFolders,
  neverGroups,
  rowKind,
  rulerGeometry,
  shownContext,
  shownPath,
  sizeText,
  triggerText,
  unknownConditions,
} from './context';
import type { Bar, ConfigLine, NeverGroup, Ruler } from './context';
import { useI18n } from './i18n';
import { within } from './scopeNavigation';
import { ItemDecorationsContext } from './itemDecorations';
import { nodeIndex } from './observations';
import { serverText } from './serverText';
import type { ContextEntry, ContextHarness, Model, SessionContext } from './types';
import './context.css';

type Section = 'start' | 'description' | 'demand' | 'config' | 'never';
const SECTIONS: Section[] = ['start', 'description', 'demand', 'config', 'never'];
type Reading =
  | { state: 'loading'; previous?: SessionContext }
  | { state: 'error'; message: string; code?: string }
  | { state: 'ready'; context: SessionContext };
type Show = (path: string) => string;

let chosen: ContextHarness | undefined;
let kept: Set<Section> = new Set(SECTIONS);

const PATH_MIN = 240;
const TIP_ID = 'context-tip';

export default function ContextView({
  model,
  folder,
  selected,
  onSelect,
}: {
  model: Model;
  folder: string;
  selected: string;
  onSelect: (id: string) => void;
}) {
  const { t } = useI18n();
  const tabs = model.stats.conventions?.harnesses;
  const root = model.roots
    .filter((item) => within(folder, item.path))
    .reduce<
      (typeof model.roots)[number] | undefined
    >((deepest, item) => (deepest && deepest.path.length >= item.path.length ? deepest : item), undefined);
  const base = root?.path ?? folder;
  const initialTab = defaultHarness(tabs, base);
  const detected = tabs?.some((tab) => tab.id === initialTab && tab.detected.includes(base));
  const initialReason =
    initialTab === 'agents-md'
      ? t('AGENTS.md found in this project')
      : t('Files for {agent} found in this project', { agent: harnessName(initialTab) });
  const [choice, setChoice] = useState<ContextHarness | undefined>(() => chosen);
  const harness = choice ?? initialTab;
  const [open, setOpen] = useState<Set<Section>>(() => kept);
  const [reading, setReading] = useState<Reading>({ state: 'loading' });
  useEffect(() => {
    let current = true;
    setReading((previous) => ({
      state: 'loading',
      previous: previous.state === 'ready' ? previous.context : undefined,
    }));
    readContext(harness, folder).then(
      (context) => current && setReading({ state: 'ready', context }),
      (error) =>
        current &&
        setReading({
          state: 'error',
          message: error instanceof Error ? error.message : String(error),
          code: error instanceof ApiError ? error.code : undefined,
        }),
    );
    return () => {
      current = false;
    };
  }, [harness, folder, model]);
  const context =
    reading.state === 'ready'
      ? reading.context
      : reading.state === 'loading'
        ? reading.previous
        : undefined;
  useEffect(() => shownContext.set(context ?? null), [context]);
  useEffect(() => () => shownContext.set(undefined), []);
  const ruler = useMemo(
    () => (context ? rulerGeometry(context.start, context.orderBasis, context.budget) : undefined),
    [context],
  );
  const toggle = (section: Section) =>
    setOpen((previous) => {
      const next = new Set(previous);
      if (next.has(section)) next.delete(section);
      else next.add(section);
      kept = next;
      return next;
    });
  const memory = useMemo(() => memoryFolders(model.external), [model.external]);
  const show = useCallback(
    (path: string) => (context ? shownPath(path, context.root, context.home, memory) : path),
    [context, memory],
  );
  const tip = useTip(context);
  const list = useRef<HTMLDivElement>(null);
  const fit = usePathFit(list, context);
  const sessionTip = context
    ? [
        ...new Set(
          folderNotices(context).map((notice) => serverText(notice.message, notice.messagePhrase)),
        ),
      ].join('\n')
    : '';
  return (
    <div
      className="context-view"
      onMouseMove={tip.over}
      onMouseLeave={tip.hide}
      onFocus={tip.focus}
      onBlur={tip.blur}
      onKeyDown={tip.key}
    >
      <div className="context-bar">
        <div
          className="small-tabs context-tabs"
          role="tablist"
          aria-label={t('Agent or convention')}
        >
          {CONTEXT_HARNESSES.map((id) => {
            const active = harness === id;
            const name = harnessName(id);
            const automatic = id === initialTab && detected ? initialReason : undefined;
            const tip = [
              id === 'agents-md' ? name : '',
              active ? sessionTip : '',
              id === 'agents-md' ? automatic : '',
            ]
              .filter(Boolean)
              .join('\n');
            return (
              <button
                key={id}
                role="tab"
                aria-selected={active}
                aria-label={name}
                aria-description={automatic}
                title={!tip ? automatic : undefined}
                className={`${active ? 'active' : ''}${active && sessionTip ? ' is-conditional' : ''}`}
                data-harness={id}
                data-compact={id === 'agents-md' ? t('AGENTS.md conv.') : undefined}
                data-tip={tip || undefined}
                onClick={() => {
                  chosen = id;
                  setChoice(id);
                }}
              >
                {id === 'agents-md' ? <span>{name}</span> : name}
              </button>
            );
          })}
        </div>
        <HelpHint label={t('Help')}>
          {[
            !choice && detected && initialReason,
            !choice &&
              detected &&
              t('Default tab for this project. This is the first convention detected at its root.'),
            t('See Structure for files without a loading rule.'),
          ]
            .filter(Boolean)
            .join('\n')}
        </HelpHint>
      </div>
      <div className="context-scroll" onScroll={tip.hide}>
        {folder !== base && (
          <div className="context-session-folder" title={folder}>
            {t('Session in {folder}', { folder: folder.slice(base.length).replace(/^\//, '') })}
          </div>
        )}
        {reading.state === 'error' ? (
          <p className="context-state" role="alert">
            {reading.message}
          </p>
        ) : !context || !ruler ? (
          <p className="context-state" role="status">
            {t('Reading…')}
          </p>
        ) : (
          <div
            ref={list}
            className={`context-list${reading.state === 'loading' ? ' is-stale' : ''}`}
            aria-busy={reading.state === 'loading'}
            style={{ '--context-fit': `${fit}px` } as CSSProperties}
          >
            {SECTIONS.map((section) => (
              <SectionView
                key={section}
                section={section}
                model={model}
                context={context}
                ruler={ruler}
                shut={!open.has(section)}
                selected={selected}
                show={show}
                onToggle={() => toggle(section)}
                onSelect={onSelect}
              />
            ))}
          </div>
        )}
      </div>
      {tip.node}
    </div>
  );
}

function SectionView({
  model,
  section,
  context,
  ruler,
  shut,
  selected,
  show,
  onToggle,
  onSelect,
}: {
  model: Model;
  section: Section;
  context: SessionContext;
  ruler: Ruler;
  shut: boolean;
  selected: string;
  show: Show;
  onToggle: () => void;
  onSelect: (id: string) => void;
}) {
  const { t } = useI18n();
  const titles: Record<Section, string> = {
    start: t('At the start'),
    description: t('Description only'),
    demand: t('On demand'),
    config: t('Configuration'),
    never: t('Does not enter'),
  };
  const groups = section === 'never' ? neverGroups(context.never, show, context.budget) : [];
  const entries = section === 'never' ? [] : sorted(section, context[section]);
  const empty = section === 'never' ? !groups.length : !entries.length;
  const alone = section === 'start' && entries.length === 1;
  const totals = context.totals.start;
  const total =
    section === 'start' && !empty && !alone
      ? totals.complete
        ? sizeText(totals.bytes)
        : t('at least {size}', { size: sizeText(totals.bytes) })
      : '';
  const instructionMode =
    section === 'start' && entries.find((item) => item.instructionMode)?.instructionMode;
  const nodes = nodeIndex(model);
  const row = (entry: ContextEntry) => ({
    key: entry.id,
    file: entry.node ? nodes.get(entry.node) : undefined,
    entry,
    selected: !!entry.node && entry.node === selected,
    show,
    onSelect,
  });
  return (
    <section
      className={`context-section${empty ? ' is-empty' : ''}`}
      data-section={section}
      aria-label={titles[section]}
    >
      <div className="context-heading">
        {empty ? (
          <span className="context-title">{titles[section]}</span>
        ) : (
          <button className="context-title" aria-expanded={!shut} onClick={onToggle}>
            <ChevronRight className="context-chevron" size={12} aria-hidden="true" />
            {titles[section]}
          </button>
        )}
        {empty && (
          <span className="context-total">
            {section === 'never' ? t('No exclusions') : t('No entries')}
          </span>
        )}
        {total && <span className="context-total">{total}</span>}
      </div>
      {!empty && (
        <div className={`context-body${shut ? ' is-shut' : ''}`}>
          <div className="context-rows">
            {section === 'start' &&
              entries.map((entry, index) => (
                <StartRow
                  {...row(entry)}
                  first={index === 0}
                  alone={alone}
                  context={context}
                  ruler={ruler}
                  key={entry.id}
                />
              ))}
            {instructionMode && (
              <p className="context-instructions">
                {instructionMode === 'fallback'
                  ? t(
                      'Claude Code uses AGENTS.md because it found no CLAUDE.md, .claude/CLAUDE.md or CLAUDE.local.md in this folder or its parents.',
                    )
                  : t(
                      'Your instructionFiles setting lets Claude Code load both AGENTS.md and CLAUDE.md.',
                    )}
              </p>
            )}
            {(section === 'description' || section === 'demand') &&
              entries.map((entry) => (
                <FileRow {...row(entry)} demand={section === 'demand'} key={entry.id} />
              ))}
            {section === 'config' &&
              entries.map((entry) => <ConfigRow {...row(entry)} key={entry.id} />)}
            {section === 'never' &&
              groups.map((group) => (
                <NeverRows
                  key={group.reason}
                  group={group}
                  selected={selected}
                  show={show}
                  onSelect={onSelect}
                />
              ))}
          </div>
        </div>
      )}
    </section>
  );
}

function sorted(section: Section, entries: ContextEntry[]) {
  if (section !== 'demand') return entries;
  const rank = (entry: ContextEntry) =>
    entry.kind !== 'memory'
      ? 0
      : entry.reason === 'no-trigger'
        ? 3
        : entry.reason === 'cited-past-cut'
          ? 2
          : 1;
  return [...entries].sort((a, b) => rank(a) - rank(b));
}

type RowProps = {
  entry: ContextEntry;
  file?: Model['nodes'][number];
  selected: boolean;
  show: Show;
  onSelect: (id: string) => void;
};

function Row({
  entry,
  file,
  selected,
  onSelect,
  className = '',
  children,
}: Omit<RowProps, 'show'> & { className?: string; children: ReactNode }) {
  const tip = conditionTip(entry);
  const classes = `context-row${tip ? ' is-conditional' : ''}${selected ? ' is-selected' : ''}${className ? ` ${className}` : ''}`;
  const { marker } = useContext(ItemDecorationsContext);
  if (entry.node) {
    const action = (
      <button className={classes} data-tip={tip || undefined} onClick={() => onSelect(entry.node!)}>
        {children}
      </button>
    );
    const diagnosis = file && !entry.hook && marker?.(file);
    return diagnosis ? (
      <div className="context-marked" role="group" aria-label={file?.name}>
        {action}
        {diagnosis}
      </div>
    ) : (
      action
    );
  }
  return (
    <div
      className={`${classes} is-inert`}
      data-tip={tip || undefined}
      tabIndex={tip ? 0 : undefined}
    >
      {children}
    </div>
  );
}

function PathCell({
  entry,
  show,
  note,
  children,
}: {
  entry: ContextEntry;
  show: Show;
  note?: string;
  children?: ReactNode;
}) {
  const shown = show(entry.path);
  const cut = shown.lastIndexOf('/');
  const gap = shown.indexOf('/…/');
  const name = <span className="context-name">{shown.slice(cut + 1)}</span>;
  return (
    <span className="context-path" title={conditionTip(entry) ? undefined : entry.path}>
      {gap >= 0 ? (
        <span className="context-memory">
          <span className="context-dir">{shown.slice(0, gap + 1)}</span>
          <span>
            <span className="context-dir">{shown.slice(gap + 1, cut + 1)}</span>
            {name}
          </span>
        </span>
      ) : (
        <>
          <span className="context-dir">{shown.slice(0, cut + 1)}</span>
          {name}
        </>
      )}
      {children}
      {note && <span className="context-note is-loss is-narrow">{note}</span>}
    </span>
  );
}

function ContextSize({ bytes }: { bytes: number | null }) {
  const { t, formatNumber } = useI18n();
  return (
    <span
      className="context-size"
      title={bytes === null ? undefined : t('{bytes} bytes', { bytes: formatNumber(bytes) })}
    >
      {bytes === null ? '' : sizeText(bytes)}
    </span>
  );
}

function StartRow({
  entry,
  first,
  alone,
  context,
  ruler,
  ...props
}: RowProps & { first: boolean; alone: boolean; context: SessionContext; ruler: Ruler }) {
  const { t, formatNumber } = useI18n();
  const approval = unknownConditions(entry).some(
    (condition) => condition.code === 'import-approval',
  );
  const numbered = entry.order !== undefined && context.orderBasis !== 'none' && !alone;
  const note = entry.cut ? cutText(entry.cut, entry.lines) : '';
  const ceiling = context.budget?.by === 'bytes' ? context.budget.limit : null;
  return (
    <Row {...props} entry={entry} className={entry.via ? 'is-import' : ''}>
      <span
        className="context-number"
        title={
          numbered
            ? context.orderBasis === 'documented'
              ? t('Documented loading order')
              : t('Observed loading order')
            : undefined
        }
      >
        {numbered ? formatNumber(entry.order!) : ''}
      </span>
      {entry.hook ? (
        <span
          className="context-path is-command"
          title={
            conditionTip(entry)
              ? undefined
              : `${entry.hook.command || entry.hook.program}\n${entry.path}`
          }
        >
          <span className="context-event">{entry.hook.event}</span>
          <span className="context-name">{commandText(entry.hook)}</span>
        </span>
      ) : (
        <PathCell entry={entry} show={props.show} note={note} />
      )}
      <ContextSize bytes={entry.bytes === null ? null : enteredBytes(entry).entered} />
      <span className="context-third">
        {approval ? (
          <span className="context-note context-approval">{t('Requires approval')}</span>
        ) : (
          !alone && <RulerCell bar={ruler.bars.get(entry.id)} ruler={ruler} />
        )}
        {note && <span className="context-note is-loss is-wide">{note}</span>}
        {first && !alone && ceiling !== null && (
          <span className="context-note is-ceiling">
            {t('ceiling {size}', { size: sizeText(ceiling) })}
          </span>
        )}
      </span>
    </Row>
  );
}

function RulerCell({ bar, ruler }: { bar: Bar | undefined; ruler: Ruler }) {
  const at = (value: number) => `${value * 100}%`;
  return (
    <span className="context-ruler">
      {bar &&
        (bar.open ? (
          <i className="context-hook" style={{ left: at(bar.at), width: at(bar.size) }} />
        ) : (
          <>
            {bar.size > 0 && (
              <i className="context-seg" style={{ left: at(bar.at), width: at(bar.size) }} />
            )}
            {bar.cut > 0 && (
              <i
                className="context-cut"
                style={{ left: at(bar.at + bar.size), width: at(bar.cut) }}
              />
            )}
          </>
        ))}
      {ruler.ceiling !== null && (
        <i className="context-ceiling" style={{ left: at(ruler.ceiling) }} />
      )}
    </span>
  );
}

function FileRow({ demand, ...props }: RowProps & { demand: boolean }) {
  const { entry, show } = props;
  const kind = rowKind(entry, show(entry.path));
  const what = demand ? demandText(entry, show) : '';
  const whole = conditionTip(entry) ? undefined : [kind, what].filter(Boolean).join(' · ');
  return (
    <Row {...props}>
      <span className="context-number" />
      <PathCell entry={entry} show={show} />
      <ContextSize bytes={entry.bytes} />
      <span className="context-third" title={whole}>
        <span className="context-text">
          {kind}
          {kind && what && <span className="context-dot">·</span>}
          {demand && <Trigger entry={entry} show={show} text={what} />}
        </span>
      </span>
    </Row>
  );
}

function Trigger({ entry, show, text }: { entry: ContextEntry; show: Show; text: string }) {
  const { rich } = useI18n();
  const trigger = entry.trigger;
  if (!trigger || text !== triggerText(trigger, show)) return <>{text}</>;
  if (trigger.kind === 'paths' || trigger.kind === 'globs') {
    const patterns = <code>{trigger.patterns.join(', ')}</code>;
    return (
      <>
        {trigger.kind === 'paths'
          ? rich('paths: {patterns}', { patterns })
          : rich('globs: {patterns}', { patterns })}
      </>
    );
  }
  if (trigger.kind === 'folder-read')
    return <>{rich('when {folder} is read', { folder: <code>{show(trigger.folder)}</code> })}</>;
  return <>{text}</>;
}

function ConfigRow({ entry, selected, show, onSelect }: RowProps) {
  const tip = conditionTip(entry);
  const lines = configLines(entry.facts);
  const open = () => entry.node && onSelect(entry.node);
  return (
    <div
      className={`context-row is-config${tip ? ' is-conditional' : ''}${selected ? ' is-selected' : ''}${entry.node ? '' : ' is-inert'}`}
      onClick={(event) => {
        if (!(event.target as Element).closest('button')) open();
      }}
    >
      {entry.node ? (
        <button
          className="context-file"
          data-tip={tip || undefined}
          aria-label={show(entry.path)}
          onClick={open}
        >
          <span className="context-number" />
          <PathCell entry={entry} show={show} />
        </button>
      ) : (
        <span className="context-file" data-tip={tip || undefined} tabIndex={tip ? 0 : undefined}>
          <span className="context-number" />
          <PathCell entry={entry} show={show} />
        </span>
      )}
      <span className="context-size" />
      <span className="context-facts">
        {lines.length ? (
          lines.map((line, index) => <FactLine key={index} line={line} file={entry.path} />)
        ) : (
          <span className="context-fact" />
        )}
      </span>
    </div>
  );
}

function FactLine({ line, file }: { line: ConfigLine; file: string }) {
  const { t } = useI18n();
  switch (line.kind) {
    case 'note':
      return (
        <span className="context-fact is-note" title={line.text}>
          {line.text}
        </span>
      );
    case 'key':
      return (
        <code className="context-fact" title={line.text}>
          {line.text}
        </code>
      );
    case 'hook': {
      const { hook } = line;
      const whole = [hook.event, hook.matcher, hook.command || hook.program]
        .filter(Boolean)
        .join(' · ');
      return (
        <span className="context-fact" title={whole}>
          <code>{hook.event}</code>
          {hook.matcher && (
            <>
              <span className="context-dot">·</span>
              <code>{hook.matcher}</code>
            </>
          )}
          <span className="context-dot">·</span>
          <code>{commandText(hook)}</code>
        </span>
      );
    }
    case 'mcp': {
      const words = { rejected: t('rejected'), off: t('turned off') };
      const waits = {
        pending: t('asked for at the start'),
        'if-trusted': t('approved once the folder is trusted'),
      };
      return (
        <span className="context-fact">
          {!/mcp[^/]*\.json$/.test(file) && <span className="context-label">MCP</span>}
          {line.servers.map((server) =>
            server.state === 'pending' || server.state === 'if-trusted' ? (
              <code
                key={server.name}
                className="context-server is-conditional"
                data-tip={waits[server.state]}
                tabIndex={0}
              >
                {server.name}
              </code>
            ) : (
              <span key={server.name} className="context-server">
                <code>{server.name}</code>
                {server.state && <span className="context-state-word">{words[server.state]}</span>}
              </span>
            ),
          )}
        </span>
      );
    }
  }
}

function NeverRows({
  group,
  selected,
  show,
  onSelect,
}: {
  group: NeverGroup;
  selected: string;
  show: Show;
  onSelect: (id: string) => void;
}) {
  const count = 'conventions' in group ? group.conventions.length : group.entries.length;
  return (
    <div className={`context-group${count > 1 ? ' is-many' : ''}`}>
      {'conventions' in group
        ? group.conventions.map((convention) => (
            <div
              key={convention.name}
              className="context-row is-inert is-convention"
              title={convention.paths.map(show).join('\n')}
            >
              <span className="context-number" />
              <span className="context-path">
                <span className="context-name">{convention.name}</span>
                {convention.paths.length > 1 && (
                  <span className="context-count">· {convention.paths.length}</span>
                )}
              </span>
              <span className="context-size" />
            </div>
          ))
        : group.entries.map((entry) => (
            <Row
              key={entry.id}
              entry={entry}
              selected={!!entry.node && entry.node === selected}
              onSelect={onSelect}
            >
              <span className="context-number" />
              <PathCell entry={entry} show={show} />
              <span className="context-size" />
            </Row>
          ))}
      <span className="context-reason" style={{ gridRow: `1 / span ${count}` }}>
        <span title={group.reason}>{group.reason}</span>
      </span>
    </div>
  );
}

function usePathFit(list: RefObject<HTMLDivElement | null>, context?: SessionContext) {
  const [fit, setFit] = useState(PATH_MIN);
  useLayoutEffect(() => {
    const measure = () => {
      const element = list.current;
      if (!element) return;
      let widest = 0;
      for (const path of element.querySelectorAll<HTMLElement>('.context-path')) {
        const style = getComputedStyle(path);
        let width = parseFloat(style.paddingLeft) || 0;
        // Measure both parts of an abbreviated memory path even when only its tail fits.
        for (const part of path.querySelectorAll(
          ':scope > :not(.context-memory), :scope > .context-memory > span',
        )) {
          if (part.classList.contains('is-narrow')) continue;
          const own = getComputedStyle(part);
          width +=
            part.scrollWidth +
            (parseFloat(own.marginLeft) || 0) +
            (parseFloat(own.marginRight) || 0);
        }
        widest = Math.max(widest, width);
      }
      setFit(Math.max(PATH_MIN, Math.ceil(widest) + 16));
    };
    measure();
    document.fonts?.addEventListener('loadingdone', measure);
    return () => document.fonts?.removeEventListener('loadingdone', measure);
  }, [list, context]);
  return fit;
}

function useTip(context?: SessionContext) {
  const owner = useRef<HTMLElement | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [text, setText] = useState('');
  const show = useCallback((target: EventTarget | null) => {
    const next = target instanceof Element ? target.closest<HTMLElement>('[data-tip]') : null;
    if (next === owner.current) return;
    owner.current?.removeAttribute('aria-describedby');
    owner.current = next?.dataset.tip ? next : null;
    owner.current?.setAttribute('aria-describedby', TIP_ID);
    setText(owner.current?.dataset.tip ?? '');
  }, []);
  const hide = useCallback(() => show(null), [show]);
  useEffect(hide, [context, hide]);
  useLayoutEffect(() => {
    const tip = box.current;
    const anchor = owner.current;
    if (!tip || !anchor || !text) return;
    const target = anchor.querySelector('.context-name') ?? anchor;
    const at = target.getBoundingClientRect();
    const size = tip.getBoundingClientRect();
    const left = Math.max(8, Math.min(at.left, window.innerWidth - size.width - 8));
    const below = at.bottom + 6;
    tip.style.left = `${left}px`;
    tip.style.top = `${below + size.height > window.innerHeight - 8 ? at.top - size.height - 6 : below}px`;
  }, [text]);
  return {
    over: (event: MouseEvent) => show(event.target),
    focus: (event: FocusEvent) => show(event.target),
    blur: (event: FocusEvent) => {
      if (event.target === owner.current) hide();
    },
    key: (event: KeyboardEvent) => {
      if (event.key === 'Escape' && owner.current) hide();
    },
    hide,
    node: text
      ? createPortal(
          <div ref={box} id={TIP_ID} role="tooltip" className="context-tip">
            {text}
          </div>,
          document.body,
        )
      : null,
  };
}
