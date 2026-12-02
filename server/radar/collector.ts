import { makeRadarRun, type RadarSourceCache, type RadarSourceId, type RadarSourceRun } from '../../shared/radar.js';
import { collectSource, RadarFetchError, type ConnectorResult } from './connectors.js';
import { RadarStore, type RadarCollectedStory } from './store.js';

function errorResult(sourceId: RadarSourceId, error: unknown): RadarSourceRun {
  if (error instanceof RadarFetchError) return {
    sourceId, state: 'failed', requests: error.requests, received: 0, skipped: 0, errorCode: error.code,
    ...(error.status && { httpStatus: error.status }),
  };
  return { sourceId, state: 'failed', requests: 0, received: 0, skipped: 0, errorCode: 'network' };
}

export async function collectRadar(store: RadarStore, fetcher: typeof fetch = fetch, now = () => new Date().toISOString()) {
  const snapshot = store.read();
  const spaces = snapshot.spaces.filter(space => space.active && space.sourceIds.length>0);
  const spaceIds = spaces.map(space => space.id);
  const sourceIds = [...new Set(spaces.flatMap(space => space.sourceIds))];
  const startedAt = now();
  const run = makeRadarRun(spaceIds, sourceIds, startedAt);
  await store.startRun(run);

  const sourceResults: RadarSourceRun[] = [];
  const sourceCacheUpdates: RadarSourceCache[] = [];
  const incoming: RadarCollectedStory[] = [];
  for (const sourceId of sourceIds) {
    const source = snapshot.sources.find(item => item.id === sourceId)!;
    if (!source.enabled) {
      const result = { sourceId, state: 'disabled' as const, requests: 0, received: 0, skipped: 0 };
      sourceResults.push(result);
      await store.recordSourceResult(run.id, result);
      continue;
    }
    let result: ConnectorResult | undefined;
    let failure: unknown;
    try { result = await collectSource(source, snapshot.sourceCache.find(item => item.sourceId === sourceId), fetcher); }
    catch (error) { failure = error; }
    if (result) {
      const sourceResult = { sourceId, state: result.notModified ? 'not_modified' as const : 'success' as const, requests: result.requests, received: result.items.length, skipped: result.skipped };
      sourceResults.push(sourceResult);
      await store.recordSourceResult(run.id, sourceResult);
      const checkedAt = now();
      if (result.notModified || result.etag || result.lastModified) sourceCacheUpdates.push({ sourceId, ...(result.etag && { etag: result.etag }), ...(result.lastModified && { lastModified: result.lastModified }), checkedAt });
      for (const item of result.items) incoming.push({ ...item, spaceIds: spaces.filter(space => space.sourceIds.includes(sourceId)).map(space => space.id) });
    } else {
      const sourceResult = errorResult(sourceId, failure);
      sourceResults.push(sourceResult);
      await store.recordSourceResult(run.id, sourceResult);
    }
  }

  const existingIds = new Set(snapshot.stories.map(story => story.id));
  const nextIds = new Set<string>();
  const associationPairs = new Set(snapshot.associations.map(item => `${item.spaceId}:${item.storyId}`));
  const newAssociationPairs = new Set<string>();
  let duplicateStories = 0;
  let newStories = 0;
  for (const item of incoming) {
    if (nextIds.has(item.id) || existingIds.has(item.id)) duplicateStories++;
    else { nextIds.add(item.id); newStories++; }
    for (const spaceId of item.spaceIds) {
      const key = `${spaceId}:${item.id}`;
      if (!associationPairs.has(key)) newAssociationPairs.add(key);
    }
  }
  const successful = sourceResults.filter(source => source.state === 'success' || source.state === 'not_modified').length;
  const failed = sourceResults.filter(source => source.state === 'failed').length;
  const state = sourceIds.length === 0 || successful === 0 ? 'failed'
    : failed ? 'partial' : 'success';
  const endedAt = now();
  const finishedRun = {
    ...run, endedAt, state, sources: sourceResults,
    fetched: incoming.length, newStories, duplicateStories, newAssociations: newAssociationPairs.size,
  } as const;
  await store.finishRun({ run: finishedRun, stories: incoming, sourceCache: sourceCacheUpdates });
  return {
    run: structuredClone(finishedRun),
    totals: { spaces: spaceIds.length, sources: sourceIds.length, fetched: incoming.length, newStories, duplicateStories, newAssociations: newAssociationPairs.size },
  };
}
