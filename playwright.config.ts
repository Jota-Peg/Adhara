import { defineConfig } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setLanguage } from './src/i18n';

// Keep the workers and browser storageState in Portuguese until the UI assertions switch to English.
setLanguage('pt');

const timeZone = 'America/Sao_Paulo';
process.env.TZ = timeZone;

if (process.env.TEST_WORKER_INDEX === undefined)
  process.env.AAE_UI_RUN_DIR = mkdtempSync(join(tmpdir(), 'aae-ui-run-'));
const run = process.env.AAE_UI_RUN_DIR!;
process.env.TMPDIR = run;
const state = join(run, 'state');
const home = join(run, 'home');
for (const name of ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'CLAUDE_CODE_PROJECT_DIR_NAME'])
  delete process.env[name];
if (process.env.TEST_WORKER_INDEX === undefined) {
  mkdirSync(home, { recursive: true });
  mkdirSync(state, { recursive: true });
  const entries = execFileSync(
    'python3',
    [
      '-B',
      '-c',
      'import sys; sys.path.insert(0, sys.argv[1]); import protected; print("\\n".join(str(entry) for source in protected.sources({}) for entry in source.entries))',
      fileURLToPath(new URL('./server', import.meta.url)),
    ],
    { encoding: 'utf8' },
  ).trim();
  if (entries) writeFileSync(join(state, 'protected-paths.txt'), entries + '\n');
}
const executablePath =
  process.env.AAE_CHROMIUM || ['/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
const quote = (path: string) => "'" + path.replaceAll("'", "'\\''") + "'";
const port = Number(process.env.AAE_UI_PORT) || 47839;
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './tests/ui',
  timeout: 60000,
  workers: 1,
  retries: process.env.CI ? 2 : 0,
  outputDir: './test-results',
  globalTeardown: './tests/ui/global-teardown.ts',
  use: {
    baseURL,
    storageState: {
      cookies: [],
      origins: [
        {
          origin: baseURL,
          localStorage: [
            { name: 'aae-lang', value: 'pt' },
            { name: 'aae-tour', value: 'seen' },
          ],
        },
      ],
    },
    timezoneId: timeZone,
    viewport: { width: 1536, height: 960 },
    launchOptions: { executablePath, args: ['--no-sandbox'] },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `HOME=${quote(home)} python3 server/main.py --port ${port} --state-dir ${quote(state)}`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 30000,
  },
});
