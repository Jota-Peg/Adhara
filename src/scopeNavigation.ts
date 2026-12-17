import type { Model } from './types';

export type ViewMode = 'structure' | 'map' | 'context';

export type ScopeView = {
  path: string;
  selected: string;
  mode?: ViewMode;
  // A tree selection can keep an ancestor's map open while reading a descendant.
  folderMap?: true | string;
  contextFolder?: string;
};

export type Visit = { selected: string; views: ScopeView[]; held?: string };
export const within = (path: string, directory: string) =>
  path === directory || path.startsWith(directory.endsWith('/') ? directory : directory + '/');
export const dirname = (path: string) =>
  path === '/' ? '' : path.slice(0, path.lastIndexOf('/')) || '/';
export function scopePaths(model: Model): string[] {
  return [
    ...new Set([
      ...model.roots.map((root) => root.path),
      ...model.nodes
        .filter((node) => node.kind === 'entry' && node.status === 'resolved')
        .map((node) => dirname(node.path)),
    ]),
  ].sort((a, b) => a.length - b.length || a.localeCompare(b));
}
const scopeIndexes = new WeakMap<string[], Set<string>>();
export function scopeFor(path: string, paths: string[]) {
  let index = scopeIndexes.get(paths);
  if (!index) {
    index = new Set(paths);
    scopeIndexes.set(paths, index);
  }
  for (let candidate = path; candidate; candidate = dirname(candidate))
    if (index.has(candidate)) return candidate;
  return undefined;
}

export function viewMode(model: Model, view: ScopeView): ViewMode {
  return (
    view.mode ??
    (model.nodes.find((node) => node.id === view.selected)?.kind === 'directory'
      ? 'structure'
      : 'map')
  );
}

export function viewFolder(model: Model, view: ScopeView): string {
  const folders = new Set(
    model.nodes.filter((item) => item.kind === 'directory').map((item) => item.id),
  );
  if (folders.has(view.selected)) return view.selected;
  let path = dirname(view.selected);
  while (path && path !== view.path && within(path, view.path) && !folders.has(path))
    path = dirname(path);
  return path && within(path, view.path) ? path : view.path;
}

export function mappedItem(folder: string, path: string) {
  const offset = folder === '/' ? 1 : folder.length + 1;
  const slash = path.indexOf('/', offset);
  return slash < 0 ? path : path.slice(0, slash);
}

export function contextFolder(model: Model, view: ScopeView): string {
  const folders = new Set(
    model.nodes.filter((item) => item.kind === 'directory').map((item) => item.id),
  );
  if (folders.has(view.selected)) return view.selected;
  if (view.contextFolder && folders.has(view.contextFolder)) return view.contextFolder;
  return viewFolder(model, view);
}

export function viewFor(path: string, views: ScopeView[]): ScopeView | undefined {
  let found: ScopeView | undefined;
  for (const view of views)
    if (within(path, view.path) && (!found || view.path.length > found.path.length)) found = view;
  return found;
}

export function linkedMemoryRoot(model: Model, project: string) {
  return model.external?.find(
    (root) =>
      root.role === 'memory' &&
      root.harness.includes('claude-code') &&
      root.linkedTo.includes(project),
  );
}

export function visit(
  model: Model | undefined,
  previous: Visit,
  selected: string,
  inherit?: ViewMode,
): Visit {
  if (!selected || !model) return { selected, views: [] };
  const roots = model.roots.map((root) => root.path);
  if (!roots.some((root) => within(selected, root))) {
    const listed = model.nodes.find((node) => node.id === selected && node.listRoot);
    const held = listed
      ? (previous.held ?? viewFor(previous.selected, previous.views)?.path)
      : undefined;
    // The memory card belongs to the project overview, outside any file's focus map.
    if (held && listed?.listRoot && linkedMemoryRoot(model, held)?.path === listed.listRoot) {
      const views = previous.views.map(
        (view): ScopeView =>
          view.path === held && view.selected !== held && viewMode(model, view) === 'map'
            ? { path: held, selected: held, mode: 'map' }
            : view,
      );
      return { selected, views, held };
    }
    return { selected, views: previous.views, ...(held && { held }) };
  }
  const ids = new Set(model.nodes.map((node) => node.id));
  const folders = new Set(
    model.nodes.filter((node) => node.kind === 'directory').map((node) => node.id),
  );
  const kept = previous.views.filter((view) => roots.includes(view.path));
  const known = new Set(kept.map((view) => view.path));
  for (const path of roots) if (!known.has(path)) kept.push({ path, selected: path });
  const owner = (path: string) => viewFor(path, kept)?.path;
  const views = kept.map((view) => {
    if (ids.has(view.selected) && owner(view.selected) === view.path) return view;
    let path =
      ids.has(view.selected) && within(view.selected, view.path) ? view.selected : view.path;
    while (path !== view.path && (owner(path) !== view.path || !folders.has(path)))
      path = dirname(path);
    return { path: view.path, selected: path, ...(view.mode && { mode: view.mode }) };
  });
  const active = owner(selected);
  return {
    selected,
    views: views.map((view) => {
      if (view.path !== active) return view;
      if (known.has(view.path) && view.selected === selected) return view;
      const mode = known.has(view.path) ? viewMode(model, view) : inherit;
      if (mode === 'context') {
        const folder = folders.has(selected)
          ? selected
          : known.has(view.path)
            ? contextFolder(model, view)
            : undefined;
        return { path: view.path, selected, mode, ...(folder && { contextFolder: folder }) };
      }
      return mode ? { path: view.path, selected, mode } : { path: view.path, selected };
    }),
  };
}

export function activeMode(model: Model | undefined, entry: Visit): ViewMode | undefined {
  if (!model || !entry.selected) return undefined;
  const view = shownView(entry);
  return view && viewMode(model, view);
}

export function shownView(entry: Visit): ScopeView | undefined {
  return (
    viewFor(entry.selected, entry.views) ??
    (entry.held ? entry.views.find((view) => view.path === entry.held) : undefined)
  );
}

export function withMode(entry: Visit, path: string, mode: ViewMode, folder?: string): Visit {
  return {
    ...entry,
    views: entry.views.map((view) => {
      if (view.path !== path) return view;
      const { folderMap: _shown, contextFolder: _opened, ...rest } = view;
      // A session can start in a subfolder while the map shows its parent.
      // A new selection in Context drops that map in visit().
      const previousMap = typeof view.folderMap === 'string' ? view.folderMap : undefined;
      if (mode === 'context')
        return {
          ...rest,
          mode,
          ...(folder && { contextFolder: folder }),
          ...(previousMap && { folderMap: previousMap }),
        };
      return mode === 'map'
        ? {
            ...rest,
            mode,
            folderMap: folder ?? (view.mode === 'context' ? previousMap : undefined) ?? true,
          }
        : { ...rest, mode };
    }),
  };
}

export function withFileContext(entry: Visit, path: string): Visit {
  return {
    ...entry,
    views: entry.views.map((view) => {
      if (view.path !== path) return view;
      const { folderMap: _shown, contextFolder: _opened, ...rest } = view;
      return rest;
    }),
  };
}
