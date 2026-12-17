import { t } from './i18n';
import type { ServerPhrase } from './serverText';

export type FileNode = {
  id: string;
  path: string;
  name: string;
  relative: string;
  kind: string;
  status: string;
  root: string | null;
  roots: string[];
  title?: string;
  lines?: number;
  analysis?: string;
  bytes?: number;
  sha256?: string;
  hops?: number;
  declaredName?: string;
  listing?: 'complete' | 'partial' | 'unread';
  omitted?: number;
  leftOutBy?: ('limit' | 'unreadable')[];
  omittedMinimum?: boolean;
  skippedBy?: 'budget' | 'size' | 'unreadable';
  listRoot?: string;
  frontmatter?: {
    paths?: string[] | null;
    globs?: string[] | null;
    alwaysApply?: boolean | null;
    description?: boolean;
    trigger?: string | null;
    name?: string | null;
    disableModelInvocation?: boolean | null;
  };
};

export type ResolvedBy =
  | 'file'
  | 'skill'
  | 'root'
  | 'root-dot'
  | 'root-up'
  | 'extension'
  | 'basename'
  | 'suffix'
  | 'skill-basename'
  | 'skill-suffix'
  | 'frontmatter-name';
export type ScopeKind = 'runtimeWorkspace' | 'localFiles' | 'entries' | 'implicitLoads';
export type Relation = {
  id: string;
  source: string;
  target: string;
  kind: string;
  line: number;
  evidence: string;
  raw: string;
  origin: string;
  confidence: string;
  resolvedBy: ResolvedBy | null;
  declared?: { kind: ScopeKind; pattern: string };
  otherProject?: string;
};
export type Root = {
  path: string;
  name: string;
  parent: string | null;
  level: number;
  entries: string[];
};

export type SavedCase = { path: string; name: string; available: boolean; notes: number };

export type ScopeManifest = {
  state:
    | 'absent'
    | 'unreadable'
    | 'broken'
    | 'no-scope'
    | 'invalid-scope'
    | 'empty-scope'
    | 'scope';
  lists: ScopeKind[];
};

export type ScopePlace = {
  root: string;
  basis:
    | 'folder'
    | 'root-file'
    | 'existing-folder'
    | 'directory'
    | 'agents'
    | 'skills'
    | 'wildcard'
    | 'generic';
  pattern: string | null;
  kinds: ScopeKind[];
  manifest: ScopeManifest;
};

export type ScopeSuggestion = { places: ScopePlace[] };

export type Issue = {
  id: string;
  code: string;
  message: string;
  messagePhrase?: ServerPhrase;
  node: string | null;
  line: number | null;
  target?: string;
  evidence?: string;
  syntax?: string;
  form?: 'path' | 'name' | 'word';
  legacyId?: string;
  reason?: string;
  ancestor?: string;
  levels?: number;
  candidates?: string[];
  candidatesTotal?: number;
  conclusive?: boolean;
  count?: number;
  bytes?: number;
  byTopLevel?: Record<string, number>;
  class?: 'orphan' | 'island';
  inbound?: number;
  referencedAncestor?: string;
  pattern?: string;
  scopeKind?: ScopeKind | 'exclude';
  folder?: string;
  kept?: number;
  absent?: 'link' | 'relation';
  from?: string;
  to?: string;
  manifest?: string;
  event?: string;
  expected?: ProjectMarkOf;
  mark?: number;
  shadowedBy?: number;
  key?: string;
  suggestion?: ScopeSuggestion;
};

export type Signal = {
  id: string;
  code: string;
  message: string;
  messagePhrase?: ServerPhrase;
  node: string | null;
  line: number | null;
  count?: number | null;
  to?: string;
  files?: string[];
  key?: string;
};

export type ExpectedMark = {
  code: string;
  path: string | null;
  target: string | null;
  reason: string;
  at: string;
};

export type ProjectMarkOf = { reason: string; mark: number };

export type ProjectMark = {
  root: string;
  mark: number;
  code: 'broken' | 'unresolved-name' | 'ambiguous' | 'unreachable';
  in: string;
  to?: string;
  reason: string;
  line: number | null;
  matched: number;
};
export type ScopePattern = {
  kind: ScopeKind;
  pattern: string;
  references: number;
  files: number;
  root?: string;
};

export type ScopeExclusion = {
  pattern: string;
  folders: number;
  references: number;
  root?: string;
};
export type Scope = {
  source: 'flag' | 'manifest' | null;
  patterns: ScopePattern[];
  exclude: ScopeExclusion[];
};

export type Harness =
  | 'agents-md'
  | 'claude-code'
  | 'claude-plugin'
  | 'codex'
  | 'cursor'
  | 'antigravity';

export type ReachabilityStart = {
  node: string;
  source: 'convention' | 'declared-entry' | 'implicit-load';
  harness?: Harness;
  rule?: string;
  load?: ContextLoad;
  declared?: 'declared-entry' | 'implicit-load';
};
export type Reachability = {
  starts: ReachabilityStart[];
  documents: number;
  reachable: number;
  unreachable: number;
  orphans: number;
  islands: number;
  exempt: number;
  hops: { max: number | null; median: number | null };
};

export type Inventory = {
  complete: boolean;
  lookupComplete: boolean;
  omitted: number;
  omittedFiles: number;
  byTopLevel: { root: string; name: string; inventoried: number; onDisk: number }[];
  entriesOmitted?: { count: number; paths: string[] };
};
export type Stats = {
  files: number;
  unresolvedTargets?: number;
  parsed: number;
  edges: number;
  entries: number;
  resolution: Record<ResolvedBy | 'unresolved', number> & {
    unresolvedNames?: number;
    unscanned?: number;
    excluded?: number;
  };
  inventory: Inventory;
  ignored: Record<string, number>;
  probe: {
    maxLevels: number;
    ancestors: {
      root: string;
      levels: number;
      stop: 'git' | 'none' | 'home';
      repository?: string | null;
      probes?: number;
    }[];
  } | null;
  relations?: { complete: boolean; omitted: number; max: number };
  headers?: { files: number; bytes: number; max: number; complete: boolean };
  structure: {
    cycles: number;
    selfReferences: number;
    repeatedReferences: number;
    highFanout: number;
    fanoutThreshold: number;
    maxFanout: { node: string; count: number } | null;
  };
  reachability: Reachability | null;
  conventions?: {
    enabled: boolean;
    tables?: string[];
    detected?: { harness: Harness; base: string; root: string }[];
    harnesses?: { id: ContextHarness; label: string; detected: string[]; installed: boolean }[];
    rules?: {
      harness: Harness;
      table: string;
      base: string;
      root: string;
      rule: string;
      load: ContextLoad | 'unknown';
      patterns: string[];
      files: string[];
      unread?: string[];
    }[];
    covers?: Record<string, ContextHarness[]>;
    facts?: {
      emptyMemorySlugs?: Record<string, string>;
      openedMemory?: { folder: string; linkedTo: string[]; files: string[] }[];
      memory?: { folder: string; linkedTo: string[]; slug?: string | null }[];
      settings?: Record<string, ConfigFacts>;
      codex?: Record<string, ConfigFacts>;
      [key: string]: unknown;
    };
  };
};

export type ConfigFacts = {
  state: 'read' | 'too-large' | 'unparsed' | 'unreadable';
  facts: {
    hooks?: { event: string; matcher: string; program: string | null; command?: string }[];
    mcp_servers?: string[];
    [key: string]: unknown;
  };
};

export type ExternalRoot = {
  path: string;
  name: string;
  role: 'memory' | 'user' | 'above';
  harness: ContextHarness[];
  linkedTo: string[];
  truncated?: true;
};
export type ContextHarness = 'claude-code' | 'codex' | 'cursor' | 'antigravity' | 'agents-md';
export type ContextKind =
  | 'instructions'
  | 'rule'
  | 'memory'
  | 'skill'
  | 'agent'
  | 'command'
  | 'output-style'
  | 'workflow'
  | 'settings'
  | 'hooks'
  | 'mcp'
  | 'permissions'
  | 'other';
export type ContextLoad = 'start' | 'description' | 'demand' | 'config' | 'never';
export type ContextOrigin = 'managed' | 'user' | 'above' | 'project' | 'local' | 'memory';
export type Grade = 'documented' | 'code' | 'observed' | 'inferred';
export type ContextTrigger =
  | { kind: 'folder-read'; folder: string }
  | { kind: 'paths' | 'globs'; patterns: string[]; base: string }
  | { kind: 'model-decision' | 'mention' | 'invoke' }
  | { kind: 'listed'; by: string };
export type ContextCut = {
  by: 'lines' | 'bytes';
  limit: number;
  scope: 'file' | 'chain';
  keptLines: number | null;
  keptBytes: number | null;
  grade: Grade;
};
export type ContextEntry = {
  id: string;
  path: string;
  node: string | null;
  rule: string;
  kind: ContextKind;
  origin: ContextOrigin;
  load: ContextLoad;
  grade: Grade;
  source: string;
  order?: number;
  layer?: 'system' | 'developer';
  bytes: number | null;
  lines: number | null;
  via?: { importedBy: string; hops: number };
  hook?: ContextHook;
  cut?: ContextCut;
  trigger?: ContextTrigger;
  body?: { trigger: 'invoke' };
  reason?: ContextReason;
  maskedBy?: string;
  instructionMode?: 'fallback' | 'both';
  pointsTo?: string;
  conditions?: ContextCondition[];
  facts?: {
    hooks?: ContextHook[];
    mcpServers?: string[];
    [key: string]: unknown;
  };
};

export type ContextCondition = {
  code: string;
  state: 'met' | 'unmet' | 'unknown';
  message?: string;
  messagePhrase?: ServerPhrase;
};

export const CONTEXT_REASONS = [
  'masked',
  'claude-memory-present',
  'below-cwd',
  'no-trigger',
  'cut',
  'disabled',
  'excluded',
  'untrusted',
  'undecided',
  'not-selected',
  'no-description',
  'wrong-extension',
  'never-read',
  'budget',
  'not-start-folder',
  'cited-past-cut',
  'no-name',
  'above-repository',
  'import-elsewhere',
] as const;
export type ContextReason = (typeof CONTEXT_REASONS)[number];
export type ContextHook = { event: string; matcher: string; program: string; command?: string };
export type ContextNotice = {
  code: string;
  message: string;
  messagePhrase?: ServerPhrase;
  paths?: string[];
};

export type SessionContext = {
  version: 1;
  harness: ContextHarness;
  table: string;
  cwd: string;
  root: string;
  home: string;
  repository: string | null;
  orderBasis: 'documented' | 'observed' | 'none';
  budget: { by: 'bytes' | 'tokens'; limit: number; measured: boolean } | null;
  start: ContextEntry[];
  description: ContextEntry[];
  demand: ContextEntry[];
  config: ContextEntry[];
  never: ContextEntry[];
  totals: Record<
    'start' | 'description' | 'demand',
    { files: number; bytes: number; complete: boolean }
  >;
  unknown: ContextNotice[];
  notes: ContextNotice[];
};
export type LogicalObject = {
  id: string;
  name: string;
  type: string;
  node: string;
  manifest: string | null;
};
export type CommitReceipt = {
  hash: string;
  branch: string;
  message: string;
  files: { path: string; status: 'added' | 'modified' | 'deleted' }[];
  // Verified by the server during the commit. null means a deletion.
  versions: Readonly<Record<string, string | null>>;
  remaining: number;
  remainingStaged?: string;
};

export type Model = {
  gitRoots?: string[];
  gitReceipts?: Record<string, CommitReceipt>;
  deletion?: { durable: boolean };
  delta: Delta | null;
  roots: Root[];
  savedCases: SavedCase[];
  nodes: FileNode[];
  edges: Relation[];
  objects: LogicalObject[];
  issues: Issue[];
  signals: Signal[];
  scope: Scope;
  marks: ProjectMark[];
  notes: Record<string, string>;
  expected: Record<string, Record<string, ExpectedMark>>;
  editing: Record<string, { at: string }>;
  restoreErrors: string[];
  external?: ExternalRoot[];
  restoreErrorsPhrase?: (ServerPhrase | null)[];
  stats: Stats;
  policy: {
    excluded: string[];
    maxNodes: number;
    maxLookup?: number;
    maxFileBytes: number;
    maxTextBytes: number;
    ai: boolean;
  };
};

export type EditLimits = { extensions: string[]; names?: string[]; maxBytes: number };

export type EditText = {
  path: string;
  text: string;
  sha256: string;
  bytes: number;
  eol: 'lf' | 'crlf';
  bom: boolean;
};

export type EditSaved = {
  path: string;
  sha256: string;
  bytes: number;
  previousSha256: string;
  unchanged: boolean;
  durable: boolean;
};
export type Trace = {
  found: boolean;
  nodes: string[];
  steps: { edge: string; reverse: boolean }[];
};

function labels<K extends string>(words: Record<K, () => string>): Record<K, string> {
  const table = {} as Record<K, string>;
  for (const key of Object.keys(words) as K[])
    Object.defineProperty(table, key, { enumerable: true, get: words[key] });
  return table;
}
export const kinds: Record<string, string> = labels({
  entry: () => t('Instructions'),
  skill: () => t('Skill'),
  agent: () => t('Agent'),
  manifest: () => t('Manifest'),
  memory: () => t('Memory'),
  file: () => t('File'),
  directory: () => t('Folder', { context: 'kind' }),
  unresolved: () => t('Reference'),
  symlink: () => t('Symlink'),
});

export function objectType(type: string) {
  switch (type) {
    case 'skill':
      return t('Skill');
    case 'agent':
      return t('Agent');
    case 'workflow':
      return t('Workflow');
    case 'document':
      return t('Document');
    default:
      return type;
  }
}
export const relations: Record<string, string> = labels({
  markdown: () => t('Markdown link'),
  'markdown-reference': () => t('Reference link'),
  wiki: () => 'Wikilink',
  path: () => t('Written path'),
  import: () => t('@ import'),
  manifest: () => t('Manifest metadata'),
  declared: () => t('Declared relation'),
  hook: () => t('Hook'),
});
export const statuses: Record<string, string> = labels({
  resolved: () => t('Found'),
  missing: () => t('Missing'),
  external: () => t('Outside open projects'),
  unscanned: () => t('In unread folder'),
  excluded: () => t('In excluded folder'),
  skipped: () => t('Not followed'),
  declared: () => t('Declared outside the package'),
  unverified: () => t('Unverified'),
});

export const outsideInventory = new Set(['missing', 'external', 'declared', 'unverified']);
export const resolutions: Record<string, string> = labels({
  'frontmatter-name': () => t('by the name declared in the frontmatter'),
  skill: () => t("by the Skill's root"),
  root: () => t('by the open project'),
  'root-dot': () => t('by the open project, ./ read from the root'),
  'root-up': () => t('by the open project, ../ read from the root'),
  extension: () => t('by adding the extension'),
  basename: () => t('by unique name'),
  suffix: () => t('by unique suffix'),
  'skill-basename': () => t('by unique name in the Skill itself'),
  'skill-suffix': () => t('by unique suffix in the Skill itself'),
});

function resolutionExplanation(mode: string) {
  switch (mode) {
    case 'frontmatter-name':
      return t(
        'Wikilink without a folder resolved by the only Markdown file that declares that name (name:) in its own frontmatter, before any search by file name: it is the identity declared by the target, not a guess by name.',
      );
    case 'skill':
      return t(
        "The path does not exist from the source file's folder; it was resolved from the folder of the nearest SKILL.md.",
      );
    case 'root':
      return t(
        "The path does not exist from the source file's folder; it was resolved from the open project that contains the source.",
      );
    case 'root-dot':
      return t(
        "A ./ mention that does not exist from the source file's folder; it was resolved from the open project, like a working directory. A ./ Markdown link has no such fallback.",
      );
    case 'root-up':
      return t(
        "A ../ mention that does not exist from the source file's folder; it was resolved from an open project that contains the source, like a working directory. A ../ Markdown link has no such fallback.",
      );
    case 'extension':
      return t(
        'A Markdown link without an extension that does not exist as written; it was resolved by the Markdown file with that name and the .md or .markdown extension, in the same folder.',
      );
    case 'basename':
      return t(
        'The path does not exist from the source nor from the open projects; a single file listed in the root of the source has that name. Check that it is the intended target.',
      );
    case 'suffix':
      return t(
        'The path does not exist from the source nor from the open projects; a single file listed in the root of the source ends with that path. Check that it is the intended target.',
      );
    case 'skill-basename':
      return t(
        'The path does not exist from the source nor from the open projects; a single file with that name exists inside the source Skill itself, even though there are namesakes in other Skills. Check that it is the intended target.',
      );
    case 'skill-suffix':
      return t(
        'The path does not exist from the source nor from the open projects; a single file inside the source Skill itself ends with that path, even though there are others in other Skills. Check that it is the intended target.',
      );
    default:
      return undefined;
  }
}

export function otherProjectNote() {
  return t(
    'The target belongs to another project: the nearest folder with AGENTS.md or CLAUDE.md above it is neither that of the source nor one above or below it.',
  );
}

export function resolutionLabel(mode: string | null | undefined) {
  if (!mode || mode === 'file') return null;
  return Object.hasOwn(resolutions, mode)
    ? resolutions[mode]
    : t('by an unrecognized mode ({mode})', { mode });
}
export function resolutionNote(mode: string) {
  return (
    (Object.hasOwn(resolutions, mode) ? resolutionExplanation(mode) : undefined) ??
    t(
      "Resolution mode not recognized by this version of the interface; the target did not come from the source file's folder. Check that it is the intended target.",
    )
  );
}

export const analyzedExtensions = [
  '.md',
  '.markdown',
  '.mdc',
  '.txt',
  '.json',
  '.yaml',
  '.yml',
  '.toml',
];

export function relationTally(items: Relation[], outgoing: boolean) {
  const others = items.filter((edge) => edge.source !== edge.target);
  return {
    ends: new Set(others.map((edge) => (outgoing ? edge.target : edge.source))).size,
    relations: others.length,
    self: items.length - others.length,
  };
}

export const scopeKinds: Record<ScopeKind, string> = labels({
  runtimeWorkspace: () => t('Generated at runtime'),
  localFiles: () => t('Local file'),
  entries: () => t('Entry'),
  implicitLoads: () => t('Implicit load'),
});

export const isUnresolved = (node: FileNode) => node.kind === 'unresolved';
export const isFile = (node: FileNode) => node.kind !== 'directory' && node.kind !== 'unresolved';
export const isCountedFile = (node: FileNode) => isFile(node) && node.kind !== 'symlink';
export const unresolvedLabels: Record<string, string> = labels({
  missing: () => t('does not exist'),
  declared: () => t('declared outside the package'),
  external: () => t('outside open projects'),
  unscanned: () => t('in unread folder'),
  excluded: () => t('in excluded folder'),
  unverified: () => t('unverified'),
});
export const unresolvedReferenceCodes = new Set([
  'broken',
  'unresolved-name',
  'ambiguous',
  'unverified',
  'outside-root',
]);

export type DeltaFile = {
  path: string;
  relative: string;
  root: string;
  bytes?: number | null;
  basis?: 'sha256' | 'size';
  before?: number | null;
  after?: number | null;
};

export type DeltaRelation = {
  origin: string;
  source: string;
  target: string;
  raw: string;
  kind: string;
  line: number;
  targetStatus: string | null;
  edge?: string;
  evidence?: string;
  resolvedBy?: string | null;
  declared?: { kind: ScopeKind; pattern: string };
};
export type DeltaFinding = {
  id: string;
  code: string;
  severity: string;
  message: string;
  messagePhrase?: ServerPhrase;
  earlier?: boolean;
  class?: 'orphan' | 'island';
  inbound?: number;
  conclusive?: boolean;
  count?: number;
  bytes?: number;
  path?: string;
  line?: number;
  target?: string;
  node: string | null;
};

export type DeltaRoot = {
  path: string;
  name: string;
  referenceAt: string;
  referenceOrigin: 'first-reading' | 'user' | 'persisted';
  referenceSaved: boolean;
  context: 'same' | 'changed' | 'unknown' | 'scope';
};

export type DeltaWarning = {
  root: string;
  roots?: string[];
  code: string;
  message: string;
  messagePhrase?: ServerPhrase;
};
export type Delta = {
  version: number;
  reference: { at: string; uniform: boolean };
  current: { at: string };
  roots: DeltaRoot[];
  warnings: DeltaWarning[];
  limit: number;
  files: {
    added: DeltaFile[];
    removed: DeltaFile[];
    changed: DeltaFile[];
    totals: { added: number; removed: number; changed: number };
    unverified: number;
    uncompared: number;
  };
  relations: {
    added: DeltaRelation[];
    removed: DeltaRelation[];
    totals: { added: number; removed: number };
    uncompared: number;
    unanalysed: number;
  };
  findings: {
    status: string;
    error?: string;
    errorPhrase?: ServerPhrase;
    new: DeltaFinding[];
    resolved: DeltaFinding[];
    persisting: number;
    totals: { new: number; resolved: number };
    uncompared: number;
    unanalysed: number;
    byCode: Record<string, { new: number; resolved: number; persisting: number }>;
    context: {
      code: string;
      severity: string;
      message: string;
      messagePhrase?: ServerPhrase;
      root: string;
      sides?: string[];
      differs?: string[];
      scopeSource?: { before: string | null; after: string | null };
    }[];
  };
};
