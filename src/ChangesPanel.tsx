import type { ReactNode } from 'react';
import { ChevronRight, FileText, GitBranch, History, ShieldCheck } from 'lucide-react';
import type { Delta, DeltaFile, DeltaFinding, DeltaRelation, DeltaRoot, Model } from './types';
import { relations as relationKinds, statuses, unresolvedLabels } from './types';
import {
  codeInfo,
  codeTitle,
  inconclusive,
  inconclusiveNote,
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

export function deltaCount(delta: Delta | null | undefined) {
  if (!delta) return 0;
  const { files, relations, findings } = delta;
  return (
    files.totals.added +
    files.totals.removed +
    files.totals.changed +
    relations.totals.added +
    relations.totals.removed +
    findings.totals.new +
    findings.totals.resolved
  );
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

export function notCompared(delta: Delta) {
  return delta.roots.filter((root) => root.context === 'changed' || root.context === 'unknown');
}

export function describeContext(delta: Delta) {
  const multi = delta.roots.length > 1;
  const names = (context: string) =>
    joinList(delta.roots.filter((root) => root.context === context).map((root) => root.name));
  const sentences: string[] = [];
  if (delta.roots.some((root) => root.context === 'changed'))
    sentences.push(
      multi
        ? t(
            'Relations and observations of {projects} not compared: the open projects, or their order, changed since the saved scan.',
            { projects: names('changed') },
          )
        : t(
            'Relations and observations not compared: the open projects, or their order, changed since the saved scan.',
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

export function describeDelta(delta: Delta) {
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

function originLabel(root: DeltaRoot) {
  const origin =
    root.referenceOrigin === 'persisted'
      ? t('from an earlier session')
      : root.referenceOrigin === 'user'
        ? t('set by you in this session')
        : t('first scan of this session');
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
  busy,
  onAdopt,
  onOpenFile,
  onOpenEdge,
  close,
}: {
  model: Model;
  busy: boolean;
  onAdopt: () => Promise<boolean>;
  onOpenFile: (path: string, line?: number, target?: string) => void;
  onOpenEdge: (edge: string) => void;
  close?: ReactNode;
}) {
  const { t, plural, rich } = useI18n();
  const delta = model.delta;
  const nodes = nodeIndex(model);
  if (!delta)
    return (
      <div className="panel-empty">
        <History size={22} />
        <span>{t('No open project.')}</span>
      </div>
    );
  const multi = delta.roots.length > 1;
  const rootOf = (path: string) =>
    [...delta.roots]
      .sort((a, b) => b.path.length - a.path.length)
      .find((root) => path === root.path || path.startsWith(root.path + '/'));
  const display = (path: string) => {
    const root = rootOf(path);
    if (!root) return path;
    const relative = path === root.path ? '.' : path.slice(root.path.length + 1);
    return multi ? `${root.name}/${relative}` : relative;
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
  const persisted = delta.roots.filter((root) => root.referenceOrigin === 'persisted').length;
  const unsaved = delta.roots.filter((root) => !root.referenceSaved).length;
  const source =
    persisted === delta.roots.length
      ? t('from an earlier session')
      : persisted
        ? t('from an earlier session and of this one')
        : t('of this session');
  const nameOf = (path: string) => delta.roots.find((root) => root.path === path)?.name ?? path;
  const times = new Set(delta.roots.map((root) => readingTime(root.referenceAt)));
  const origins = new Set(delta.roots.map((root) => originLabel(root)));
  const headerTime = readingTime(delta.reference.at);
  const asHeader = (root: DeltaRoot) =>
    readingTime(root.referenceAt) === headerTime &&
    (!persisted || persisted === delta.roots.length) &&
    (!unsaved || unsaved === delta.roots.length);
  const perProject =
    times.size > 1 || origins.size > 1 ? delta.roots.filter((root) => !asHeader(root)) : [];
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
  const allSkipped = skipped.length === delta.roots.length;
  function fileRow(item: DeltaFile, kind: 'added' | 'removed' | 'changed') {
    const sizes = { before: String(item.before ?? '?'), after: String(item.after ?? '?') };
    const detail =
      kind === 'changed'
        ? item.basis === 'sha256'
          ? t('content (SHA-256) · {before} → {after} bytes', sizes)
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
  const empty = total === 0 && !skipped.length && !relations.unanalysed && !findings.unanalysed;
  return (
    <div className="changes-content">
      <div className="changes-summary">
        <span className="changes-times">
          <History size={13} />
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
            <span className="changes-origin">{source}</span>
            {unsaved > 0 && (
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
                  : undefined
            }
            onClick={() => void onAdopt()}
          >
            {t('Save current scan')}
          </button>
          {close}
        </span>
      </div>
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
          <section className="changes-section" aria-label={t('Files')}>
            <h3>
              <FileText size={13} />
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
          <section className="changes-section" aria-label={t('Relations')}>
            <h3>
              <GitBranch size={13} />
              {t('Relations')}
              <span>
                {!allSkipped &&
                  [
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
          <section className="changes-section" aria-label={t('Observations')}>
            <h3>
              <ShieldCheck size={13} />
              {t('Observations')}
              <span>
                {!allSkipped &&
                  [
                    findings.totals.new - expectedNew &&
                      plural(findings.totals.new - expectedNew, '{count} new', '{count} new'),
                    expectedNew && plural(expectedNew, '{count} expected', '{count} expected'),
                    findings.totals.resolved &&
                      plural(findings.totals.resolved, '{count} resolved', '{count} resolved'),
                    findings.persisting && t('{count} unchanged', { count: findings.persisting }),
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
        </>
      )}
    </div>
  );
}
