import path from 'node:path';
import { RadarStore } from './store.js';
import { collectRadar } from './collector.js';

const store = await RadarStore.open(path.resolve('data', 'radar'));
let exitCode = 0;
try {
  const result = await collectRadar(store);
  console.log(JSON.stringify({
    runId: result.run.id,
    state: result.run.state,
    totals: result.totals,
    sources: result.run.sources.map(source => ({ id: source.sourceId, state: source.state, requests: source.requests, received: source.received, skipped: source.skipped, ...(source.errorCode && { error: source.errorCode }), ...(source.httpStatus && { status: source.httpStatus }) })),
  }, null, 2));
  if (result.run.state === 'failed') exitCode = 1;
} catch {
  console.error('A coleta do Radar falhou antes de concluir; confira data/radar/radar.json para o estado persistido.');
  exitCode = 1;
} finally {
  await store.close();
}
process.exitCode = exitCode;
