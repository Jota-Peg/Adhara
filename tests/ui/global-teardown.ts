import { existsSync, rmSync } from 'node:fs';
import { basename } from 'node:path';

export default function teardown() {
  const run = process.env.AAE_UI_RUN_DIR;
  if (!run || !basename(run).startsWith('aae-ui-run-')) return;
  try {
    rmSync(run, { recursive: true, force: true });
  } catch (error) {
    throw new Error(
      `A rodada não apagou o diretório temporário ${run}: ${(error as Error).message}`,
    );
  }
  if (existsSync(run)) throw new Error(`A rodada não apagou o diretório temporário ${run}.`);
}
