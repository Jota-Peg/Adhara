import type { FileNode, Model } from './types';
import { plural, t } from './i18n';

export type PartialCause = 'inventory' | 'relations' | 'text' | 'unreadable' | 'depth';

const causeOrder: PartialCause[] = ['inventory', 'text', 'unreadable', 'depth', 'relations'];

function causeWord(cause: PartialCause) {
  switch (cause) {
    case 'inventory':
      return t('item limit');
    case 'text':
      return t('text limit');
    case 'unreadable':
      return t('unreadable file');
    case 'depth':
      return t('JSON beyond the depth read');
    case 'relations':
      return t('relation cap');
  }
}

export type PartialReading = {
  partial: boolean;
  causes: PartialCause[];
};

const listedIds = (model: Model) =>
  new Set(model.nodes.filter((node) => node.listRoot).map((node) => node.id));

export function partialReading(model: Model | undefined): PartialReading {
  if (!model) return { partial: false, causes: [] };
  const causes = new Set<PartialCause>();
  const inventory = model.stats.inventory;
  if (inventory && !inventory.complete) causes.add('inventory');
  if (model.stats.relations?.complete === false) causes.add('relations');
  const listed = listedIds(model);
  for (const node of model.nodes) {
    if (node.listRoot) continue;
    if (node.skippedBy === 'unreadable') causes.add('unreadable');
    else if (node.skippedBy) causes.add('text');
    else if (node.analysis === 'skipped') causes.add('text');
    if (node.analysis === 'partial') causes.add('depth');
  }
  const issues = model.issues.filter((issue) => !issue.node || !listed.has(issue.node));
  if (issues.some((issue) => issue.code === 'unreadable')) causes.add('unreadable');
  const partial =
    causes.size > 0 ||
    issues.some((issue) => issue.code === 'limit' || issue.code === 'unreadable');
  return {
    partial,
    causes: causeOrder.filter((cause) => causes.has(cause)),
  };
}

export function describePartial(reading: PartialReading) {
  const words = causeOrder.filter((cause) => reading.causes.includes(cause)).map(causeWord);
  return words.length ? t('Partial scan ({causes})', { causes: words.join(', ') }) : undefined;
}

export type PartialFact = { cause: PartialCause; text: string; base: string };

export function partialFacts(model: Model | undefined): PartialFact[] {
  const reading = partialReading(model);
  if (!model || !reading.partial) return [];
  const skipped = new Map<string, FileNode['skippedBy']>(),
    unreadable = new Set<string>(),
    depth = new Set<string>();
  const listed = listedIds(model);
  for (const node of model.nodes) {
    if (node.listRoot) continue;
    if (node.skippedBy === 'unreadable') unreadable.add(node.id);
    else if (node.skippedBy || node.analysis === 'skipped') skipped.set(node.id, node.skippedBy);
    if (node.analysis === 'partial') depth.add(node.id);
  }
  for (const issue of model.issues)
    if (issue.code === 'unreadable' && !(issue.node && listed.has(issue.node)))
      unreadable.add(issue.node ?? issue.id);
  const by = new Set(skipped.values());
  const inventory = model.stats.inventory;
  const relations = model.stats.relations;
  const fact = (cause: PartialCause): PartialFact => {
    switch (cause) {
      case 'inventory':
        return {
          cause,
          text: inventory?.lookupComplete
            ? plural(inventory.omitted, '{count} item not listed', '{count} items not listed')
            : plural(
                inventory?.omitted ?? 0,
                'at least {count} item not listed',
                'at least {count} items not listed',
              ),
          base: t('item limit of the scan'),
        };
      case 'text':
        return {
          cause,
          text: plural(skipped.size, '{count} file not read', '{count} files not read'),
          base:
            by.size === 1 && by.has('size')
              ? t('larger than the size limit')
              : by.size === 1 && by.has('budget')
                ? t('beyond the text budget of the scan')
                : t('size limit or text budget'),
        };
      case 'unreadable':
        return {
          cause,
          text: plural(unreadable.size, '{count} read failure', '{count} read failures'),
          base: t('failed to open, list or decode'),
        };
      case 'depth':
        return {
          cause,
          text: plural(depth.size, '{count} file partly read', '{count} files partly read'),
          base: t('JSON beyond the depth read'),
        };
      case 'relations':
        return {
          cause,
          text: plural(
            relations?.omitted ?? 0,
            '{count} relation left out',
            '{count} relations left out',
          ),
          base: t('limit of {max} relations', { max: relations?.max ?? 0 }),
        };
    }
  };
  return reading.causes.map(fact);
}

export function listingCauses(node: FileNode) {
  const by = node.leftOutBy ?? ['limit'];
  return { limit: by.includes('limit'), unreadable: by.includes('unreadable') };
}

export function omittedAtLeast(node: FileNode) {
  return node.omittedMinimum ? t('at least') + ' ' : '';
}
