import path from 'node:path';
import { analyzeRadar } from './analyzer.js';
import { RadarStore } from './store.js';

const store = await RadarStore.open(path.resolve('data', 'radar'));
let exitCode = 0;
try {
  const result = await analyzeRadar(store, path.resolve('data', 'works.json'));
  console.log(JSON.stringify({
    runId: result.runId,
    state: result.state,
    spaces: result.spaces,
    storiesEvaluatedBySpace: result.stories,
    evaluations: result.evaluations,
    newEvaluations: result.newEvaluations,
    updatedEvaluations: result.updatedEvaluations,
    cachedEvaluations: result.cachedEvaluations,
    relevance: { high: result.highRelevance, medium: result.mediumRelevance, low: result.lowRelevance },
    possibleNewsRelationships: result.newsRelationships,
    possibleSubjectRelationships: result.subjectRelationships,
    worksWithoutExplicitSpace: result.skippedUnassociatedWorks,
  }, null, 2));
} catch {
  console.error('A análise local falhou. Consulte o último estado em data/radar/radar.json.');
  exitCode = 1;
} finally {
  await store.close();
}
process.exitCode = exitCode;
