import { useMemo } from 'react';
import { Folder, FolderOpen } from 'lucide-react';
import type { Issue, Model } from './types';
import { isFile } from './types';
import { useI18n } from './i18n';
import { projectOf, showsMarker, strongestTone } from './observations';
import type { Tone } from './observations';
import { partialFacts } from './partialReading';
import { ObservationMarker } from './Diagnosis';
import { Count } from './StructureView';
import { ForgetButton } from './Dialogs';
import './structure.css';

export function shortPath(path: string, home: string) {
  if (!home || home === '/') return path;
  return path === home ? '~' : path.startsWith(home + '/') ? `~${path.slice(home.length)}` : path;
}

export default function HomeList({
  model,
  observations,
  home,
  busy,
  dialogOpen,
  onShow,
  onOpen,
  onForget,
  onAudit,
  onAuditIssue,
  onAdd,
  onCreate,
}: {
  model: Model;
  observations: Issue[];
  home: string;
  busy: boolean;
  dialogOpen: boolean;
  onShow: (path: string) => void;
  onOpen: (path: string) => void;
  onForget: (path: string) => void;
  onAudit: (path: string, level: Tone) => void;
  onAuditIssue: (issue: Issue) => void;
  onAdd: () => void;
  onCreate: () => void;
}) {
  const { t, plural } = useI18n();
  const instructionHint = t(
    'The file name identifies instructions such as AGENTS.md. Context also shows rules that agents load automatically.',
  );
  const rulesHint = t(
    'See Context for rules in .claude/rules/. They are separate from the instruction count.',
  );
  const facts = useMemo(() => {
    const byRoot = new Map(
      model.roots.map((root) => [
        root.path,
        { files: 0, instructions: [] as string[], hasClaudeRules: false, issues: [] as Issue[] },
      ]),
    );
    for (const node of model.nodes) {
      const item = node.root ? byRoot.get(node.root) : undefined;
      if (!item || !isFile(node)) continue;
      if (node.kind !== 'symlink') item.files++;
      if (
        node.kind !== 'entry' &&
        node.status === 'resolved' &&
        node.relative.startsWith('.claude/rules/') &&
        model.stats.conventions?.covers?.[node.id]?.includes('claude-code')
      )
        item.hasClaudeRules = true;
      if (node.kind === 'entry' && node.status === 'resolved')
        item.instructions.push(node.relative);
    }
    for (const issue of observations) {
      const root = projectOf(model.roots, issue.node);
      if (root) byRoot.get(root.path)?.issues.push(issue);
    }
    return byRoot;
  }, [model, observations]);
  const cap = observations.find((issue) => !issue.node && issue.code === 'limit');
  const capFact = cap && partialFacts(model).find((fact) => fact.cause === 'relations');
  const opened = new Set(model.roots.map((root) => root.path));
  const closed = model.savedCases.filter((item) => !opened.has(item.path));
  const row = (path: string, name: string, open: boolean, available: boolean) => {
    const fact = facts.get(path);
    const go = () => (open ? onShow(path) : available && onOpen(path));
    return (
      <li key={path}>
        <div
          className={`structure-row home-row ${open ? 'is-folder' : 'is-closed'}${available ? '' : ' is-unavailable'}`}
          data-project={path}
          onClick={(event) => {
            if (!(event.target as Element).closest('button, a, input')) go();
          }}
        >
          <span className="structure-name">
            <button
              className="structure-open"
              aria-label={
                open ? t('Show project {name}', { name }) : t('Open project {name}', { name })
              }
              title={
                available ? path : `${path}\n${t('The folder no longer exists or cannot be read')}`
              }
              disabled={!open && (!available || busy)}
              onClick={go}
            >
              {open ? <FolderOpen size={15} /> : <Folder size={15} />}
              <span>{name}</span>
            </button>
            {!available && (
              <span
                className="structure-listing"
                title={t('The folder no longer exists or cannot be read')}
              >
                {t('unavailable')}
              </span>
            )}
          </span>
          <span className="structure-class home-path" title={path}>
            <bdi>{shortPath(path, home)}</bdi>
          </span>
          {fact ? (
            <>
              <Count
                value={fact.files}
                label={plural(fact.files, '{count} file', '{count} files')}
              />
              <Count
                value={fact.instructions.length}
                label={[
                  plural(
                    fact.instructions.length,
                    '{count} instruction file',
                    '{count} instruction files',
                  ),
                  fact.hasClaudeRules && rulesHint,
                ]
                  .filter(Boolean)
                  .join('. ')}
                title={[
                  fact.instructions.join('\n') || t('No instruction files'),
                  fact.hasClaudeRules && rulesHint,
                ]
                  .filter(Boolean)
                  .join('\n')}
              />
              <span className="structure-marker">
                {showsMarker(fact.issues) ? (
                  <ObservationMarker
                    items={fact.issues}
                    onOpen={() => onAudit(path, strongestTone(fact.issues))}
                    audit
                  />
                ) : (
                  <span className="home-clear" title={t('No problems or warnings')}>
                    <span aria-hidden="true">—</span>
                    <span className="visually-hidden">{t('No problems or warnings')}</span>
                  </span>
                )}
              </span>
            </>
          ) : (
            <>
              <span />
              <span />
              <span />
            </>
          )}
          <span className="home-actions">
            <ForgetButton name={name} disabled={busy} onForget={() => onForget(path)} />
          </span>
        </div>
      </li>
    );
  };
  return (
    <div className="home">
      <div className="welcome-actions">
        <button onClick={onAdd}>{t('Add folder')}</button>
        <button onClick={onCreate}>{t('New architecture')}</button>
      </div>
      <div
        className="structure-view home-list"
        role="region"
        aria-label={t('Projects')}
        style={dialogOpen ? { visibility: 'hidden' } : undefined}
      >
        <div className="structure-columns">
          <div className="structure-grid">
            <span className="structure-summary">
              <span>
                {cap && (
                  <button
                    className="home-cap"
                    title={capFact ? `${capFact.text} · ${capFact.base}` : undefined}
                    aria-label={t('Relation limit reached. Open the Audit with all projects')}
                    onClick={() => onAuditIssue(cap)}
                  >
                    {t('relation limit reached')}
                  </button>
                )}
              </span>
            </span>
            <span className="structure-heading is-class" aria-hidden="true">
              {t('Folder')}
            </span>
            <span className="structure-heading is-number" aria-hidden="true">
              {t('Files')}
            </span>
            <span
              className="structure-heading is-number home-instructions"
              title={instructionHint}
              aria-hidden="true"
            >
              {t('Instructions')}
            </span>
            <span className="structure-heading is-number" aria-hidden="true">
              {t('Observations')}
            </span>
            <span />
          </div>
        </div>
        <ul className="structure-list structure-root">
          {model.roots.map((root) => row(root.path, root.name, true, true))}
          {closed.length > 0 && <li className="home-group">{t('Saved and closed')}</li>}
          {closed.map((item) => row(item.path, item.name, false, item.available))}
        </ul>
      </div>
    </div>
  );
}
