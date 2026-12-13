import { createContext } from 'react';
import type { ReactNode } from 'react';
import type { FileNode } from './types';

export type ItemDecorations = {
  marker?: (node: FileNode) => ReactNode;
  folderMarker?: (node: FileNode) => ReactNode;
  include?: (node: FileNode) => boolean;
  badge?: (node: FileNode) => ReactNode;
};
export const ItemDecorationsContext = createContext<ItemDecorations>({});
export type InspectorAccess = { open: boolean; show: () => void };
export const InspectorContext = createContext<InspectorAccess | null>(null);
