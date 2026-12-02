import path from 'node:path';
import { uuidV4 } from '../../shared/contracts.js';
import { readEditorialWorks } from './library.js';
import { RadarStore } from './store.js';

const [spaceId, workId, ...extra] = process.argv.slice(2);
if (!spaceId || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(spaceId) || !workId || !uuidV4.test(workId) || extra.length) {
  console.error('Uso: npm run radar:associate-work -- <id-do-espaço> <uuid-do-trabalho>');
  process.exitCode = 2;
} else {
  const store = await RadarStore.open(path.resolve('data', 'radar'));
  try {
    const space = store.getSpace(spaceId);
    if (!space) throw new Error('Espaço editorial não encontrado.');
    const works = await readEditorialWorks(path.resolve('data', 'works.json'));
    await store.associateWork(spaceId, workId, new Set(works.map(work => work.id)));
    console.log(JSON.stringify({ state: 'associated', spaceId, workId }));
  } catch {
    console.error('Não foi possível associar o trabalho; confira os IDs e a biblioteca local.');
    process.exitCode = 1;
  } finally {
    await store.close();
  }
}
