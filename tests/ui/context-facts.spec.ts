import { expect, test } from '@playwright/test';
import { factsText, reasonText } from '../../src/context';
import { getLanguage, setLanguage } from '../../src/i18n';
import type { ContextEntry } from '../../src/types';

const before = getLanguage();
test.beforeAll(() => setLanguage('en'));
test.afterAll(() => setLanguage(before));

const topic = (extra: Partial<ContextEntry>): ContextEntry => ({
  id: 'memory-topics:/m/notes.md',
  path: '/m/notes.md',
  node: '/m/notes.md',
  rule: 'memory-topics',
  kind: 'memory',
  origin: 'memory',
  load: 'demand',
  grade: 'observed',
  source: 'test:claude-code:T5',
  bytes: 10,
  lines: 1,
  trigger: { kind: 'model-decision' },
  ...extra,
});

test.describe('facts of a configuration file', () => {
  test('what the settings decide of the servers of a .mcp.json, one line each', () => {
    expect(
      factsText({
        mcpServers: ['db', 'web', 'docs', 'shell'],
        mcpRejected: ['shell'],
        mcpApproved: ['db'],
        mcpApprovedIfTrusted: ['web'],
        mcpPending: ['docs'],
        mcpApproval: 'unknown',
      }),
    ).toEqual([
      'rejected in the settings: shell',
      'approved in the settings: db',
      'approved by the project, once the folder is trusted: web',
      'asked for at the start: docs',
      'the settings that approve servers were not all read',
    ]);
  });
  test('the servers turned off', () => {
    expect(factsText({ mcpServers: ['db', 'old'], mcpOff: ['old'] })).toEqual(['turned off: old']);
  });
  test('the hooks of events the harness does not run, counted', () => {
    expect(factsText({ hooksLeftOut: { count: 1, events: ['Notification'] } })).toEqual([
      '1 hook of an event the harness does not run: Notification',
    ]);
    expect(
      factsText({ hooksLeftOut: { count: 3, events: ['Notification', 'PermissionRequest'] } }),
    ).toEqual(['3 hooks of events the harness does not run: Notification, PermissionRequest']);
  });
  test('a key of the file still reads as written', () => {
    expect(factsText({ disableAllHooks: true, enabledMcpjsonServers: ['db'] })).toEqual([
      'disableAllHooks: true',
      'enabledMcpjsonServers: db',
    ]);
  });
});

test.describe('a memory topic on demand', () => {
  test('says why MEMORY.md does not lead to it', () => {
    expect(reasonText(topic({ reason: 'no-trigger' }))).toBe('not cited in MEMORY.md');
    expect(reasonText(topic({ reason: 'cited-past-cut' }))).toBe(
      'cited in MEMORY.md only past the cut',
    );
  });
  test('one the index cites in the lines that come in has no reason', () => {
    expect(
      reasonText(topic({ trigger: { kind: 'listed', by: '/m/MEMORY.md' }, reason: undefined })),
    ).toBe('');
  });
});
