import { createContext } from 'react';
import type { ReactNode } from 'react';
import type { FileNode } from './types';

export type GitFileStatus = { label: string; description: string };
export type GitDecorations = {
  files: ReadonlyMap<string, GitFileStatus>;
  deletions: ReadonlyMap<string, readonly string[]>;
};
export type ItemDecorations = {
  git?: ReadonlyMap<string, GitDecorations>;
  unsaved?: ReadonlySet<string>;
  savedFiles?: ReadonlySet<string>;
  marker?: (node: FileNode) => ReactNode;
  folderMarker?: (node: FileNode) => ReactNode;
  include?: (node: FileNode) => boolean;
  badge?: (node: FileNode, folder?: string) => ReactNode;
};
export const ItemDecorationsContext = createContext<ItemDecorations>({});
export type InspectorAccess = {
  open: boolean;
  show: () => void;
  shortPath: (path: string) => string;
};
export const InspectorContext = createContext<InspectorAccess | null>(null);
