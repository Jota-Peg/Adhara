import { useState, type ReactNode } from 'react';
import { ChevronRight, History } from 'lucide-react';
import type {
  CommitReceipt,
  Delta,
  DeltaFile,
  DeltaFinding,
  DeltaRelation,
  DeltaRoot,
  Model,
  Root,
} from './types';
import { relations as relationKinds, statuses, unresolvedLabels } from './types';
import {
  codeInfo,
  codeTitle,
  inconclusive,
  inconclusiveNote,
  inProject,
  joinList,
  nodeIndex,
  shortText,
  toneLabel,
} from './observations';
import { findingMark, markedAt } from './expected';
import { formatDate, plural, t, useI18n } from './i18n';
import { messageText, serverText } from './serverText';

// Inherited keys such as __proto__ can turn untrusted labels into objects.
const labelOf = (labels: Record<string, string>, key: string | null | undefined) =>
  typeof key === 'string' && Object.hasOwn(labels, key) ? labels[key] : undefined;

const readingTime = (at: string) => formatDate(at, 'day-time');

type Totals = Pick<Delta, 'roots'> & {
  [K in 'files' | 'relations' | 'findings']: Pick<Delta[K], 'totals'>;
};

// A truncated list cannot tell us which projects own the omitted rows.
export function projectDelta(model: Model, only?: Root): Delta | undefined {
  const delta = model.delta;
  if (!delta || !only) return delta ?? undefined;
  const { files, relations, findings } = delta;
  if (
    deltaCount(delta) !==
    files.added.length +
      files.removed.length +
      files.changed.length +
      relations.added.length +
      relations.removed.length +
      findings.new.length +
      findings.resolved.length
  )
    return;
  const file = (entry: DeltaFile) => entry.root === only.path;
  const relation = (entry: DeltaRelation) => inProject(model, only, entry.origin);
  const finding = (entry: DeltaFinding) => inProject(model, only, entry.node);
  const root = delta.roots.find((item) => item.path === only.path);
  if (!root) return;
  const added = files.added.filter(file);
  const removed = files.removed.filter(file);
  const changed = files.changed.filter(file);
  const addedLinks = relations.added.filter(relation);
  const removedLinks = relations.removed.filter(relation);
  const found = findings.new.filter(finding);
  const resolved = findings.resolved.filter(finding);
  return {
    ...delta,
    roots: [root],
    reference: { at: root.referenceAt, uniform: true },
    warnings: delta.warnings.filter(
      (item) => item.root === only.path || item.roots?.includes(only.path),
    ),
    files: {
      ...files,
      added,
      removed,
      changed,
      totals: { added: added.length, removed: removed.length, changed: changed.length },
    },
    relations: {
      ...relations,
      added: addedLinks,
      removed: removedLinks,
      totals: { added: addedLinks.length, removed: removedLinks.length },
    },
    findings: {
      ...findings,
      new: found,
      resolved,
      context: findings.context.filter((item) => item.root === only.path),
      totals: { new: found.length, resolved: resolved.length },
    },
  };
}

export function deltaCounts(delta: Totals) {
  const { files, relations, findings } = delta;
  return {
    documents: files.totals.added + files.totals.removed + files.totals.changed,
    links: relations.totals.added + relations.totals.removed,
    observations: findings.totals.new + findings.totals.resolved,
  };
}

export function deltaCount(delta: Totals | null | undefined) {
  if (!delta) return 0;
  const { documents, links, observations } = deltaCounts(delta);
  return documents + links + observations;
}

// Home can report one commit only when every changed file belongs to the same project.
export function changedFileRoot({ files }: Delta) {
  const { changed, added, removed } = files;
  const root = (changed[0] ?? added[0] ?? removed[0])?.root;
  return root && [changed, added, removed].every((rows) => rows.every((item) => item.root === root))
    ? root
    : undefined;
}

export function committedFiles(model: Model, delta: Delta, lastCommit?: CommitReceipt) {
  const nodes = nodeIndex(model);
  const { files } = delta;
  const exists = (path: string) => nodes.get(path)?.status === 'resolved';
  // A receipt describes the exact saved contents, not the live Git index.
  // Only count rows we can verify against this scan.
  const recorded = new Set<string>();
  if (lastCommit) {
    for (const item of [...files.changed, ...files.added]) {
      const version = lastCommit.versions[item.path];
      if (version && exists(item.path) && version === nodes.get(item.path)?.sha256)
        recorded.add(item.path);
    }
    for (const item of files.removed)
      if (lastCommit.versions[item.path] === null && !exists(item.path)) recorded.add(item.path);
  }
  const documents = deltaCounts(delta).documents;
  const completeList =
    !!changedFileRoot(delta) &&
    !files.unverified &&
    !files.uncompared &&
    documents === files.changed.length + files.added.length + files.removed.length;
  return { recorded, documents, completeList };
}

export function deltaSummary(delta: Totals, recorded = false) {
  const { documents, links, observations } = deltaCounts(delta);
  return [
    documents &&
      (recorded
        ? plural(documents, '{count} file already committed', '{count} files already committed')
        : plural(documents, '{count} file', '{count} files')),
    links && plural(links, '{count} relation', '{count} relations'),
    observations && plural(observations, '{count} observation', '{count} observations'),
  ]
    .filter(Boolean)
    .join(' · ');
}

export function describeUncompared(delta: Delta) {
  const { files, relations, findings } = delta;
  const others = joinList(
    [
      relations.uncompared && plural(relations.uncompared, '{count} relation', '{count} relations'),
      findings.uncompared &&
        plural(findings.uncompared, '{count} observation', '{count} observations'),
    ].filter(Boolean) as string[],
  );
  const total = relations.uncompared + findings.uncompared;
  const what = files.uncompared
    ? others
      ? plural(
          files.uncompared,
          '{count} file not compared, with {others}',
          '{count} files not compared, with {others}',
          { others },
        )
      : plural(files.uncompared, '{count} file not compared', '{count} files not compared')
    : total
      ? plural(total, '{others} not compared', '{others} not compared', { others })
      : '';
  const one = files.uncompared ? files.uncompared === 1 : total === 1;
  const cap = findings.context.some((item) => item.code === 'findings-truncated');
  return what
    ? cap
      ? plural(
          one ? 1 : 2,
          '{what}: was left out of the inventory or the observation cap of one of the scans.',
          '{what}: were left out of the inventory or the observation cap of one of the scans.',
          { what },
        )
      : plural(
          one ? 1 : 2,
          '{what}: was left out of the inventory of one of the scans.',
          '{what}: were left out of the inventory of one of the scans.',
          { what },
        )
    : '';
}

const CONTEXT_CODES = new Set(['reference-context-changed', 'reference-context-unknown']);

export function notCompared(delta: Totals) {
  return delta.roots.filter((root) => root.context === 'changed' || root.context === 'unknown');
}

export function describeContext(delta: Totals) {
  const multi = delta.roots.length > 1;
  const names = (context: string) =>
    joinList(delta.roots.filter((root) => root.context === context).map((root) => root.name));
  const sentences: string[] = [];
  if (delta.roots.some((root) => root.context === 'changed'))
    sentences.push(
      multi
        ? t(
            'Relations and observations of {projects} not compared: reopen the same projects in the order of the saved scan.',
            { projects: names('changed') },
          )
        : t(
            'Relations and observations not compared: reopen the same projects in the order of the saved scan.',
          ),
    );
  if (delta.roots.some((root) => root.context === 'unknown'))
    sentences.push(
      multi
        ? t(
            'Relations and observations of {projects} not compared: the saved scan does not record which projects were open.',
            { projects: names('unknown') },
          )
        : t(
            'Relations and observations not compared: the saved scan does not record which projects were open.',
          ),
    );
  return sentences;
}

export function describeUnanalysed(delta: Delta) {
  const { relations, findings } = delta;
  const total = relations.unanalysed + findings.unanalysed;
  if (!total) return '';
  const others = joinList(
    [
      relations.unanalysed && plural(relations.unanalysed, '{count} relation', '{count} relations'),
      findings.unanalysed &&
        plural(findings.unanalysed, '{count} observation', '{count} observations'),
    ].filter(Boolean) as string[],
  );
  return plural(
    total,
    '{others} not compared: its file was analyzed in only one of the scans.',
    '{others} not compared: their files were analyzed in only one of the scans.',
    { others },
  );
}

export function describeDelta(delta: Totals) {
  const { files, relations, findings } = delta;
  return [
    relations.totals.added &&
      plural(relations.totals.added, '{count} relation added', '{count} relations added'),
    relations.totals.removed &&
      plural(relations.totals.removed, '{count} relation removed', '{count} relations removed'),
    files.totals.changed &&
      plural(files.totals.changed, '{count} file changed', '{count} files changed'),
    files.totals.added && plural(files.totals.added, '{count} file added', '{count} files added'),
    files.totals.removed &&
      plural(files.totals.removed, '{count} file removed', '{count} files removed'),
    findings.totals.new &&
      plural(findings.totals.new, '{count} new observation', '{count} new observations'),
    findings.totals.resolved &&
      plural(
        findings.totals.resolved,
        '{count} resolved observation',
        '{count} resolved observations',
      ),
  ]
    .filter(Boolean)
    .join(' · ');
}

function originSource(root: DeltaRoot) {
  if (root.referenceOrigin === 'persisted') return t('restored from disk');
  return root.referenceOrigin === 'user' ? t('manual') : t('automatic');
}

function originLabel(root: DeltaRoot) {
  const origin = originSource(root);
  return root.referenceSaved || root.referenceOrigin === 'persisted'
    ? origin
    : t('{origin}, not written', { origin });
}

function sourceName(source: string) {
  return source === 'manifest'
    ? 'agent-architecture.json'
    : source === 'flag'
      ? t('--scope option')
      : undefined;
}

function contextMessage(item: Delta['findings']['context'][number]) {
  if (item.code === 'audit-context-differs' && item.scopeSource) {
    const name = (source: string | null) => (source ? (sourceName(source) ?? source) : t('none'));
    return t(
      'The declared scope changed between scans (source in the saved scan: {before}; in the current scan: {after}): some of the new or resolved observations may come from the scope declaration, not from changes in the documents.',
      { before: name(item.scopeSource.before), after: name(item.scopeSource.after) },
    );
  }
  return messageText(item);
}

function Tag({
  kind,
  finding,
  expected,
  children,
}: {
  kind: 'added' | 'removed' | 'changed';
  finding?: boolean;
  expected?: boolean;
  children: string;
}) {
  return (
    <span
      className={`change-tag ${kind}${finding ? ' finding' : ''}${expected ? ' expected' : ''}`}
    >
      {children}
    </span>
  );
}

function Row({
  available,
  kind,
  title,
  onOpen,
  children,
}: {
  available: boolean;
  kind: string;
  title?: string;
  onOpen: () => void;
  children: ReactNode;
}) {
  return available ? (
    <button className={`change-row ${kind}`} title={title} onClick={onOpen}>
      {children}
      <ChevronRight size={13} />
    </button>
  ) : (
    <div className={`change-row ${kind}`} title={title}>
      {children}
    </div>
  );
}

function More({ shown, total }: { shown: number; total: number }) {
  const { t } = useI18n();
  return total > shown ? (
    <p className="changes-more">{t('Showing {shown} of {total}.', { shown, total })}</p>
  ) : null;
}

export default function ChangesPanel({
  model,
  project,
  scoped,
  busy,
  onAdopt,
  onReviewGit,
  lastCommit,
  onOpenFile,
  onOpenEdge,
  close,
}: {
  model: Model;
  project?: Root;
  scoped?: Delta;
  busy: boolean;
  onAdopt: (root?: string) => Promise<boolean>;
  onReviewGit?: () => void;
  lastCommit?: CommitReceipt;
  onOpenFile: (path: string, line?: number, target?: string) => void;
  onOpenEdge: (edge: string) => void;
  close?: ReactNode;
}) {
  const { t, plural, rich, formatNumber } = useI18n();
  const [all, setAll] = useState(false);
  const [showTimes, setShowTimes] = useState(false);
  const global = model.delta;
  // Counts of omitted and unreadable rows have no per-project breakdown.
  const partial =
    global &&
    (global.files.unverified ||
      global.files.uncompared ||
      global.relations.uncompared ||
      global.findings.uncompared ||
      global.relations.unanalysed ||
      global.findings.unanalysed);
  const canScope = project && scoped && !partial;
  const delta = canScope && !all ? scoped : global;
  const nodes = nodeIndex(model);
  if (!global || !delta)
    return (
      <div className="panel-empty">
        <History size={22} />
        <span>{t('No open project.')}</span>
      </div>
    );
  const multi = delta.roots.length > 1;
  const rootOf = (path: string) =>
    [...global.roots]
      .sort((a, b) => b.path.length - a.path.length)
      .find((root) => path === root.path || path.startsWith(root.path + '/'));
  const display = (path: string) => {
    const root = rootOf(path);
    if (!root) return path;
    const relative = path === root.path ? '.' : path.slice(root.path.length + 1);
    return global.roots.length > 1 ? `${root.name}/${relative}` : relative;
  };
  const exists = (path: string) => nodes.get(path)?.status === 'resolved';
  const total = deltaCount(delta);
  const fresh =
    total === 0 &&
    !notCompared(delta).length &&
    !delta.relations.unanalysed &&
    !delta.findings.unanalysed &&
    delta.roots.every((root) => root.referenceAt === delta.current.at);
  const { files, relations, findings } = delta;
  const expectedNew = findings.new.filter((item) => findingMark(model, item)).length;
  const unsaved = delta.roots.some((root) => !root.referenceSaved);
  const sources = new Set(delta.roots.map((root) => root.referenceOrigin));
  const source =
    sources.size === 1
      ? originSource(delta.roots[0])
      : sources.has('persisted')
        ? t('restored and current scans')
        : t('automatic and manual scans');
  const nameOf = (path: string) => delta.roots.find((root) => root.path === path)?.name ?? path;
  const times = new Set(delta.roots.map((root) => readingTime(root.referenceAt)));
  const origins = new Set(delta.roots.map((root) => originLabel(root)));
  const headerTime = readingTime(delta.reference.at);
  // Different projects can have distinct scan origins within the same displayed minute.
  const perProject =
    origins.size > 1
      ? delta.roots
      : times.size > 1
        ? delta.roots.filter((root) => readingTime(root.referenceAt) !== headerTime)
        : [];
  const partialRoots = [
    ...new Set(
      findings.context
        .filter((item) => item.code === 'comparison-incomplete')
        .map((item) => nameOf(item.root)),
    ),
  ];
  const otherContext = findings.context.filter((item) => item.code !== 'comparison-incomplete');
  const uncompared = describeUncompared(delta);
  const unanalysed = describeUnanalysed(delta);
  const skipped = notCompared(delta);
  const { recorded, documents, completeList } = committedFiles(model, delta, lastCommit);
  function fileRow(item: DeltaFile, kind: 'added' | 'removed' | 'changed') {
    const sizes = { before: String(item.before ?? '?'), after: String(item.after ?? '?') };
    const detail =
      kind === 'changed'
        ? item.basis === 'sha256'
          ? t('content changed · {before} → {after} bytes', sizes)
          : t('size · {before} → {after} bytes', sizes)
        : item.bytes != null
          ? t('{bytes} bytes', { bytes: String(item.bytes) })
          : '';
    const available = kind !== 'removed' && exists(item.path);
    return (
      <Row
        key={`${kind}${item.path}`}
        kind={kind}
        title={item.path}
        available={available}
        onOpen={() => onOpenFile(item.path)}
      >
        <Tag kind={kind}>
          {kind === 'added'
            ? t('added', { context: 'file' })
            : kind === 'removed'
              ? t('removed', { context: 'file' })
              : t('changed')}
        </Tag>
        <span>
          <b>{display(item.path)}</b>
          {recorded.has(item.path) && lastCommit && (
            <span className="change-commit">
              {kind === 'removed'
                ? t('Deleted in commit {hash}', { hash: lastCommit.hash.slice(0, 8) })
                : t('Saved in commit {hash}', { hash: lastCommit.hash.slice(0, 8) })}
            </span>
          )}
          {detail && (
            <small>
              {kind === 'removed' ? t('{detail} in the saved scan', { detail }) : detail}
            </small>
          )}
        </span>
      </Row>
    );
  }
  function target(item: DeltaRelation) {
    const status =
      item.targetStatus && item.targetStatus !== 'resolved'
        ? ` (${labelOf(unresolvedLabels, item.targetStatus) || labelOf(statuses, item.targetStatus) || item.targetStatus})`
        : '';
    return (
      <>
        {display(item.target)}
        {status}
      </>
    );
  }
  function relationRow(item: DeltaRelation, kind: 'added' | 'removed') {
    const available =
      kind === 'added'
        ? !!item.edge && model.edges.some((edge) => edge.id === item.edge)
        : exists(item.origin);
    return (
      <Row
        key={`${kind}${item.origin}:${item.line}:${item.target}:${item.raw}`}
        kind={kind}
        title={`${item.origin}:${item.line}`}
        available={available}
        onOpen={() =>
          kind === 'added' && item.edge ? onOpenEdge(item.edge) : onOpenFile(item.origin)
        }
      >
        <Tag kind={kind}>
          {kind === 'added'
            ? t('added', { context: 'relation' })
            : t('removed', { context: 'relation' })}
        </Tag>
        <span>
          <b>
            {display(item.origin)}:{item.line}
          </b>{' '}
          → {target(item)}
          <small>
            {kind === 'removed'
              ? `${t('was at line {line} in the saved scan', { line: String(item.line) })} · `
              : ''}
            {labelOf(relationKinds, item.kind) || item.kind}
            {!(kind === 'added' && item.evidence) && item.raw !== display(item.target) && (
              <>
                {' '}
                {rich('· written target <code>{raw}</code>', {
                  raw: item.raw,
                  code: (chunks) => <code>{chunks}</code>,
                })}
              </>
            )}
            {kind === 'added' && item.evidence ? (
              <>
                {' '}
                · <code className="change-evidence">{item.evidence}</code>
              </>
            ) : (
              ''
            )}
          </small>
        </span>
      </Row>
    );
  }
  function findingText(item: DeltaFinding) {
    const issue = model.issues.find((each) => each.id === item.id);
    return shortText(issue ?? item, model);
  }
  function findingRow(item: DeltaFinding, kind: 'added' | 'removed') {
    const mark = kind === 'added' ? findingMark(model, item) : undefined;
    const available =
      !!item.node &&
      nodes.has(item.node) &&
      (kind === 'added' ||
        nodes.get(item.node)?.status === 'resolved' ||
        nodes.get(item.node)?.kind === 'directory');
    const where = item.node
      ? `${display(item.node)}${item.line ? `:${item.line}` : ''}`
      : t('no file');
    return (
      <Row
        key={`${kind}${item.id}`}
        kind={kind}
        title={item.node || undefined}
        available={available}
        onOpen={() =>
          item.node &&
          (kind === 'added' ? onOpenFile(item.node, item.line, item.target) : onOpenFile(item.node))
        }
      >
        <Tag kind={kind} finding expected={!!mark}>
          {mark ? t('expected') : kind === 'added' ? t('new') : t('resolved')}
        </Tag>
        <span>
          {findingText(item)}
          {(() => {
            const issue = model.issues.find((each) => each.id === item.id);
            return inconclusive(issue ?? item) ? (
              <em className="change-inconclusive"> · {inconclusiveNote()}</em>
            ) : null;
          })()}
          <small>
            {kind === 'removed' ? t('was at {where} in the saved scan', { where }) : where} ·{' '}
            {mark && (
              <>
                {mark.reason
                  ? t('new since the saved scan, marked as expected on {date}: {reason}', {
                      date: markedAt(mark.at),
                      reason: mark.reason,
                    })
                  : t('new since the saved scan, marked as expected on {date}', {
                      date: markedAt(mark.at),
                    })}{' '}
                ·{' '}
              </>
            )}
            <span className="change-code" title={toneLabel(codeInfo(item.code).tone)}>
              {codeTitle(item.code) || t('Observation')}
            </span>
          </small>
        </span>
      </Row>
    );
  }
  const saveLabel =
    canScope && !all
      ? t('Save scan of {name}', { name: project.name })
      : canScope
        ? t('Save scan for all projects')
        : t('Save current scan');
  const empty = total === 0 && !skipped.length && !relations.unanalysed && !findings.unanalysed;
  return (
    <div className="changes-content">
      <div className="changes-summary">
        <span className="changes-times">
          {canScope ? (
            <select
              className="changes-scope"
              aria-label={t('Projects in this comparison')}
              value={all ? 'all' : 'current'}
              onChange={(event) => setAll(event.target.value === 'all')}
            >
              <option value="current">{t('Only {name}', { name: project.name })}</option>
              <option value="all">{t('All projects')}</option>
            </select>
          ) : (
            model.roots.length > 1 && <strong>{t('All projects')}</strong>
          )}
          <button
            type="button"
            className="changes-show-times"
            aria-expanded={showTimes}
            onClick={() => setShowTimes((value) => !value)}
          >
            {t('Dates')} <ChevronRight size={12} aria-hidden="true" />
          </button>
          <span>
            {rich(
              delta.reference.uniform || times.size === 1
                ? '<strong>Saved scan:</strong> {time}'
                : '<strong>Saved scan:</strong> {time} (the oldest)',
              {
                time: readingTime(delta.reference.at),
                strong: (chunks) => <strong>{chunks}</strong>,
              },
            )}
            {' · '}
            <span className="changes-origin">{source}</span>
            {unsaved && (
              <span
                className="changes-origin unsaved"
                title={t('Not written to the app state: valid only until the server restarts.')}
              >
                {t('not written')}
              </span>
            )}
          </span>
          <span>
            {rich('<strong>Current scan:</strong> {time}', {
              time: readingTime(delta.current.at),
              strong: (chunks) => <strong>{chunks}</strong>,
            })}
          </span>
        </span>
        <span className="changes-actions">
          <button
            className="changes-adopt"
            disabled={busy || (fresh && !unsaved)}
            title={
              fresh && unsaved
                ? t('Try saving the current scan again')
                : fresh
                  ? t('The current scan is already saved')
                  : saveLabel
            }
            onClick={() => void onAdopt(canScope && !all ? project.path : undefined)}
          >
            {saveLabel}
          </button>
          {close}
        </span>
      </div>
      {project && !canScope && (
        <p className="audit-note changes-context">
          {t('Showing all projects because this comparison is incomplete.')}
        </p>
      )}
      {total > 0 && delta.roots.some((root) => model.gitRoots?.includes(root.path)) && (
        <p className="audit-note changes-roots changes-git">
          {lastCommit && completeList && recorded.size && onReviewGit ? (
            <>
              <span>
                {documents === 1
                  ? t('1 file in commit {hash}', { hash: lastCommit.hash.slice(0, 8) })
                  : t('{recorded} of {count} files in commit {hash}', {
                      hash: lastCommit.hash.slice(0, 8),
                      recorded: formatNumber(recorded.size),
                      count: formatNumber(documents),
                    })}
              </span>
              <button className="changes-review" disabled={busy} onClick={onReviewGit}>
                {t('Review pending changes in Git')}
              </button>
            </>
          ) : lastCommit ? (
            t('This list compares scans. Open Git to review pending changes.')
          ) : (
            t('Since the saved scan, including changes already committed.')
          )}
        </p>
      )}
      {perProject.length > 0 && (
        <p className="audit-note changes-roots">
          {perProject
            .map((root) =>
              origins.size > 1
                ? t('{name}: saved scan from {time} ({origin})', {
                    name: root.name,
                    time: readingTime(root.referenceAt),
                    origin: originLabel(root),
                  })
                : t('{name}: saved scan from {time}', {
                    name: root.name,
                    time: readingTime(root.referenceAt),
                  }),
            )
            .join(' · ')}
        </p>
      )}
      {describeContext(delta).map((sentence) => (
        <p key={sentence} className="audit-note changes-context" role="note">
          <span>{sentence}</span>
        </p>
      ))}
      {delta.warnings
        .filter((item) => !CONTEXT_CODES.has(item.code))
        .map((item) => (
          <p
            key={`${item.root}${item.code}${item.message}`}
            className="audit-note changes-warning"
            role="alert"
          >
            <span>
              {multi && (item.roots?.length ?? 1) === 1
                ? t('{name}: {message}', { name: nameOf(item.root), message: messageText(item) })
                : messageText(item)}
            </span>
          </p>
        ))}
      {findings.error && (
        <p className="audit-note changes-warning" role="alert">
          <span>{serverText(findings.error, findings.errorPhrase)}</span>
        </p>
      )}
      {partialRoots.length > 0 && findings.totals.resolved > 0 && (
        <p className="audit-note changes-warning changes-partial">
          <span>
            {multi
              ? t('Partial scan in {projects}: “resolved” may mean not read.', {
                  projects: joinList(partialRoots),
                })
              : t('Partial scan: “resolved” may mean not read.')}
          </span>
        </p>
      )}
      {uncompared && (
        <p className="audit-note changes-warning changes-uncompared">
          <span>{uncompared}</span>
        </p>
      )}
      {unanalysed && (
        <p className="audit-note changes-warning changes-unanalysed">
          <span>{unanalysed}</span>
        </p>
      )}
      {otherContext.map((item) => (
        <p key={`${item.root}${item.code}`} className="audit-note changes-warning">
          <span>
            {multi
              ? t('{name}: {message}', { name: nameOf(item.root), message: contextMessage(item) })
              : contextMessage(item)}
          </span>
        </p>
      ))}
      {empty ? (
        <div className="panel-empty changes-empty">
          <span>{t('No changes.')}</span>
        </div>
      ) : (
        <>
          <section className="changes-section changes-files" aria-label={t('Files')}>
            <h3>
              {t('Files')}
              <span>
                {[
                  files.totals.changed &&
                    plural(files.totals.changed, '{count} changed', '{count} changed'),
                  files.totals.added &&
                    plural(files.totals.added, '{count} added', '{count} added', {
                      context: 'file',
                    }),
                  files.totals.removed &&
                    plural(files.totals.removed, '{count} removed', '{count} removed', {
                      context: 'file',
                    }),
                ]
                  .filter(Boolean)
                  .join(' · ') || t('no changes')}
              </span>
            </h3>
            {files.changed.map((item) => fileRow(item, 'changed'))}
            <More shown={files.changed.length} total={files.totals.changed} />
            {files.added.map((item) => fileRow(item, 'added'))}
            <More shown={files.added.length} total={files.totals.added} />
            {files.removed.map((item) => fileRow(item, 'removed'))}
            <More shown={files.removed.length} total={files.totals.removed} />
            {files.unverified > 0 && (
              <p className="changes-more">
                {plural(
                  files.unverified,
                  '{count} file without a comparable hash or size.',
                  '{count} files without a comparable hash or size.',
                )}
              </p>
            )}
          </section>
          {relations.totals.added + relations.totals.removed > 0 && (
            <section className="changes-section" aria-label={t('Relations')}>
              <h3>
                {t('Relations')}
                <span>
                  {[
                    relations.totals.added &&
                      plural(relations.totals.added, '{count} added', '{count} added', {
                        context: 'relation',
                      }),
                    relations.totals.removed &&
                      plural(relations.totals.removed, '{count} removed', '{count} removed', {
                        context: 'relation',
                      }),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </h3>
              {relations.added.map((item) => relationRow(item, 'added'))}
              <More shown={relations.added.length} total={relations.totals.added} />
              {relations.removed.map((item) => relationRow(item, 'removed'))}
              <More shown={relations.removed.length} total={relations.totals.removed} />
            </section>
          )}
          {findings.totals.new + findings.totals.resolved > 0 && (
            <section className="changes-section" aria-label={t('Observations')}>
              <h3>
                {t('Observations')}
                <span>
                  {[
                    findings.totals.new - expectedNew &&
                      plural(findings.totals.new - expectedNew, '{count} new', '{count} new'),
                    expectedNew && plural(expectedNew, '{count} expected', '{count} expected'),
                    findings.totals.resolved &&
                      plural(findings.totals.resolved, '{count} resolved', '{count} resolved'),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </h3>
              {findings.new.map((item) => findingRow(item, 'added'))}
              <More shown={findings.new.length} total={findings.totals.new} />
              {findings.resolved.map((item) => findingRow(item, 'removed'))}
              <More shown={findings.resolved.length} total={findings.totals.resolved} />
            </section>
          )}
        </>
      )}
    </div>
  );
}
