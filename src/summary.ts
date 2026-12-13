import { folderSums } from './folderMap';
import type { FolderSums } from './folderMap';
import { nodeIndex, projectOf } from './observations';
import type { FileNode, Model } from './types';
import { isCountedFile, isFile, outsideInventory } from './types';

export const everyProject = '';

function member(model: Model, project: string) {
  const outside = new Set<string>();
  for (const node of model.nodes) if (node.listRoot) outside.add(node.id);
  return (path: string | null | undefined) => {
    if (!path || outside.has(path)) return false;
    const holder = projectOf(model.roots, path);
    return project ? holder?.path === project : !!holder;
  };
}

export function extensionOf(name: string) {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot).toLowerCase() : '';
}

export type ScanFacts = {
  listed: number;
  read: number;
  partlyRead: number;
  otherTypes: number;
  extensions: { extension: string; count: number }[];
  limited: number;
  limitedBy: ('size' | 'budget')[];
  failed: number;
  unlisted: number;
  symlinks: number;
};

export function scanFacts(model: Model, project = everyProject): ScanFacts {
  const inside = member(model, project);
  const facts: ScanFacts = {
    listed: 0,
    read: 0,
    partlyRead: 0,
    otherTypes: 0,
    extensions: [],
    limited: 0,
    limitedBy: [],
    failed: 0,
    unlisted: 0,
    symlinks: 0,
  };
  const extensions = new Map<string, number>();
  const by = new Set<'size' | 'budget'>();
  for (const node of model.nodes) {
    if (!isFile(node) || outsideInventory.has(node.status) || !inside(node.id)) continue;
    if (node.kind === 'symlink') {
      facts.symlinks++;
      continue;
    }
    facts.listed++;
    if (node.analysis === 'parsed' || node.analysis === 'partial') {
      facts.read++;
      if (node.analysis === 'partial') facts.partlyRead++;
    } else if (node.skippedBy === 'unreadable') facts.failed++;
    else if (node.analysis === 'skipped' || node.skippedBy) {
      facts.limited++;
      by.add(node.skippedBy === 'size' ? 'size' : 'budget');
    } else {
      facts.otherTypes++;
      const extension = extensionOf(node.name);
      extensions.set(extension, (extensions.get(extension) ?? 0) + 1);
    }
  }
  facts.extensions = [...extensions]
    .map(([extension, count]) => ({ extension, count }))
    .sort((a, b) => b.count - a.count || a.extension.localeCompare(b.extension));
  facts.limitedBy = (['size', 'budget'] as const).filter((cause) => by.has(cause));
  const nodes = nodeIndex(model);
  facts.unlisted = new Set(
    model.issues
      .filter((issue) => issue.code === 'unreadable' && inside(issue.node))
      .map((issue) => issue.node ?? issue.id)
      .filter((id) => {
        const node = nodes.get(id);
        return !node || !isCountedFile(node);
      }),
  ).size;
  return facts;
}

export function inventoryCut(model: Model, project = everyProject) {
  const inventory = model.stats.inventory;
  if (inventory.complete) return null;
  const omitted =
    !project || model.roots.length === 1
      ? inventory.omitted
      : inventory.byTopLevel
          .filter((item) => item.root === project)
          .reduce((sum, item) => sum + Math.max(0, item.onDisk - item.inventoried), 0);
  return omitted > 0 ? { omitted, atLeast: !inventory.lookupComplete } : null;
}

export function partialProjects(model: Model): string[] {
  const all = model.roots.map((root) => root.path);
  if (model.stats.relations?.complete === false) return all;
  const found = all.filter((project) => {
    const facts = scanFacts(model, project);
    return (
      facts.limited ||
      facts.failed ||
      facts.partlyRead ||
      facts.unlisted ||
      inventoryCut(model, project) !== null
    );
  });
  const placed = model.issues.every(
    (issue) =>
      (issue.code !== 'limit' && issue.code !== 'unreadable') ||
      !!projectOf(model.roots, issue.node),
  );
  return placed && found.length ? found : all;
}

export type ReferenceFacts = {
  written: number;
  bySyntax: { kind: string; count: number }[];
  notFound: number;
  expected: number;
};

export function unresolvedTargets(model: Model, project: string, settled: Set<string>) {
  const inside = member(model, project);
  const nodes = nodeIndex(model);
  const missing = new Set<string>(),
    expected = new Set<string>();
  for (const edge of model.edges)
    if (
      edge.kind !== 'scope' &&
      inside(edge.origin) &&
      nodes.get(edge.target)?.kind === 'unresolved'
    )
      (settled.has(edge.target) ? expected : missing).add(edge.target);
  return { missing, expected };
}

export function referenceFacts(
  model: Model,
  project: string,
  settled: Set<string>,
): ReferenceFacts {
  const inside = member(model, project);
  const kinds = new Map<string, number>();
  let written = 0;
  for (const edge of model.edges) {
    if (edge.kind === 'scope' || !inside(edge.origin)) continue;
    written++;
    kinds.set(edge.kind, (kinds.get(edge.kind) ?? 0) + 1);
  }
  const { missing, expected } = unresolvedTargets(model, project, settled);
  return {
    written,
    bySyntax: [...kinds]
      .map(([kind, count]) => ({ kind, count }))
      .sort((a, b) => b.count - a.count || a.kind.localeCompare(b.kind)),
    notFound: missing.size,
    expected: expected.size,
  };
}

export type FolderFacts = {
  sums: FolderSums;
  folders: number;
  files: number;
  symlinks: number;
};

export function folderFacts(model: Model, folder: string): FolderFacts {
  const sums = folderSums(model, folder);
  let folders = 0,
    files = 0,
    symlinks = 0;
  for (const item of sums.items)
    if (item.folder) folders++;
    else if (item.node.kind === 'symlink') symlinks++;
    else files++;
  return { sums, folders, files, symlinks };
}

export function placeOf(model: Model, path: string, project = everyProject) {
  const root = projectOf(model.roots, path);
  if (!root) return path;
  if (path === root.path) return root.name;
  const relative = path.slice(root.path.length + 1);
  return project && root.path === project ? relative : `${root.name}/${relative}`;
}

export const selectable = (node: FileNode | undefined) =>
  !!node && node.kind !== 'unresolved' && !outsideInventory.has(node.status);
