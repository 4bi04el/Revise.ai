import { RadarStore } from './radar/store.js';
import { createApp } from './app.js';
import path from 'node:path';
import { WorkStore } from './store.js';
import { WorkService } from './works.js';
import { CodexExecutor } from './codex/real.js';
import { SimulatedExecutor } from './codex/executor.js';
const production = process.argv[1]?.endsWith('.js') ?? false;
const mode = process.env.REVISE_EXECUTOR ?? 'simulated';
if (!['simulated', 'codex'].includes(mode)) throw new Error('REVISE_EXECUTOR deve ser simulated ou codex.');
const root = path.resolve('data');
const store = await WorkStore.open(root);
const service = await WorkService.open(store, mode === 'codex' ? new CodexExecutor(path.join(root, 'writer')) : new SimulatedExecutor());
const radar = await RadarStore.open(path.join(root, 'radar'));
const app = createApp(production, service, { store: radar, worksPath: path.join(root, 'works.json') });
const server = app.listen(3001, '127.0.0.1', () => {
  console.log(`Revise.ai local: http://127.0.0.1:3001 — executor ${mode}.`);
});
let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  server.close();
  await service.close();
  await app.locals.radarIdle();
  await radar.close();
}
server.on('error', (error: NodeJS.ErrnoException) => { console.error(`Não foi possível abrir o servidor local (${error.code ?? 'erro desconhecido'}).`); void close().then(() => { process.exitCode = 1; }); });
for (const signal of ['SIGINT','SIGTERM'] as const) process.on(signal, () => { void close(); });
