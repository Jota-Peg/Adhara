import {
  Bot,
  Braces,
  Brain,
  FileMinus,
  FileSymlink,
  FileText,
  ScrollText,
  Sparkles,
} from 'lucide-react';
import { useI18n } from './i18n';
import type { Translator } from './i18n';
import type { FileNode } from './types';
import { kinds } from './types';

export type FileClass = 'entry' | 'memory' | 'skill' | 'agent' | 'manifest' | 'other';
export type ClassFilter = { only: FileClass | null; observed: boolean };
export const noClassFilter: ClassFilter = { only: null, observed: false };
export const classKeys: FileClass[] = ['entry', 'memory', 'skill', 'agent', 'manifest', 'other'];
export function classLabel(key: FileClass, t: Translator['t']) {
  switch (key) {
    case 'entry':
      return t('Instructions');
    case 'memory':
      return t('Memory');
    case 'skill':
      return t('Skills');
    case 'agent':
      return t('Agents');
    case 'manifest':
      return t('Manifests');
    case 'other':
      return t('Other');
  }
}
const named = new Set<string>(['entry', 'memory', 'skill', 'agent', 'manifest']);
export const classOf = (node: FileNode): FileClass =>
  named.has(node.kind) ? (node.kind as FileClass) : 'other';
export const filterActive = (filter: ClassFilter) => filter.only !== null || filter.observed;

export function DeletedFile({ name }: { name: string }) {
  const { t } = useI18n();
  return (
    <>
      <FileMinus size={15} aria-hidden />
      <del dir="ltr">{name}</del>
      <small>{t('Deleted')}</small>
    </>
  );
}

export function ClassIcon({ node, size = 14 }: { node: FileNode; size?: number }) {
  const { t } = useI18n();
  const Icon =
    node.kind === 'symlink'
      ? FileSymlink
      : {
          entry: ScrollText,
          memory: Brain,
          skill: Sparkles,
          agent: Bot,
          manifest: Braces,
          other: FileText,
        }[classOf(node)];
  return (
    <i className={`file-class kind-${node.kind}`} title={kinds[node.kind] || t('File')}>
      <Icon size={size} aria-hidden="true" />
    </i>
  );
}
