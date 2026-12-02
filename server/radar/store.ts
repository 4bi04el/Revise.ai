import type { RadarContentTask } from '../../shared/radar-content.js';
import { open, readFile, mkdir, rename, unlink, stat, readdir } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  initialRadarSnapshot, parseEditorialSpace, parseRadarSnapshot, radarMaxAnalysisRuns, radarMaxAssessments, radarMaxRuns, radarMaxStorageBytes,
  type EditorialSpace, type RadarAnalysisRun, type RadarAssessment, type RadarAssociation, type RadarRun, type RadarSnapshot, type RadarSourceCache,
  type RadarStory, type RadarStoryInput, manualRadarSourceId, regionalSpaceId, isRegionalSpace,
} from '../../shared/radar.js';

export interface RadarCollectedStory extends RadarStoryInput { id: string; spaceIds: string[] }
export interface RadarRunCompletion {
  run: RadarRun;
  stories: RadarCollectedStory[];
  sourceCache: RadarSourceCache[];
}

async function writeFileAtomic(root: string, snapshot: RadarSnapshot) {
  const data = JSON.stringify(snapshot);
  if (Buffer.byteLength(data) > radarMaxStorageBytes) throw new Error('Armazenamento do Radar excede o limite.');
  const temp = path.join(root, `.radar-${randomUUID()}.tmp`);
  try {
    const file = await open(temp, 'wx', 0o600);
    try { await file.writeFile(data); await file.sync(); } finally { await file.close(); }
    await rename(temp, path.join(root, 'radar.json'));
    const directory = await open(root, 'r');
    try { await directory.sync(); } finally { await directory.close(); }
  } finally { await unlink(temp).catch(() => {}); }
}

async function acquire(lock: string) {
  const create = async () => {
    const handle = await open(lock, 'wx', 0o600);
    await handle.writeFile(String(process.pid));
    await handle.sync();
    await handle.close();
  };
  try { await create(); return; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
  const recoveryPath = `${lock}.recovery`;
  let recovery;
  try { recovery = await open(recoveryPath, 'wx', 0o600); }
  catch { throw new Error('O Radar já está em execução ou em recuperação.'); }
  try {
    const pid = Number(await readFile(lock, 'utf8'));
    if (!Number.isSafeInteger(pid) || pid < 1) throw new Error('Lock do Radar inválido; verifique o armazenamento antes de removê-lo.');
    try { process.kill(pid, 0); throw new Error('O Radar já está em execução.'); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error; }
    await unlink(lock);
    await create();
  } finally {
    await recovery.close();
    await unlink(recoveryPath).catch(() => {});
  }
}

export class RadarStore {
  private writes: Promise<unknown> = Promise.resolve();
  private closed = false;
  private snapshot!: RadarSnapshot;
  private constructor(private readonly root: string) {}

  static async open(root: string, now = new Date().toISOString()) {
    await mkdir(root, { recursive: true, mode: 0o700 });
    const store = new RadarStore(root);
    const lock = path.join(root, '.radar.lock');
    await acquire(lock);
    try {
      const file = path.join(root, 'radar.json');
      let needsMigration = false;
      try {
        if ((await stat(file)).size > radarMaxStorageBytes) throw new Error('Armazenamento do Radar excede o limite.');
        const raw: unknown = JSON.parse(await readFile(file, 'utf8'));
        const data = raw as Record<string, unknown>;
        needsMigration = Boolean(data && (data.version === 1 || data.regionalMunicipalities === undefined));
        store.snapshot = parseRadarSnapshot(data);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        store.snapshot = initialRadarSnapshot(now);
        await writeFileAtomic(root, store.snapshot);
      }
      const interruptedSocial=store.snapshot.socialTasks?.some(t=>t.state==='processing');
      const interrupted = store.snapshot.runs.some(run => run.state === 'running');
      const interruptedContent = store.snapshot.contentTasks?.some(t=>t.state==='processing');
      const interruptedAnalysis = store.snapshot.analysisRuns.some(run => run.state === 'running');
      if (needsMigration || interrupted || interruptedAnalysis || interruptedContent || interruptedSocial) {
        const at = new Date(now).toISOString();
        store.snapshot = parseRadarSnapshot({
          ...store.snapshot,
          ...(store.snapshot.socialTasks&&{socialTasks:store.snapshot.socialTasks.map(t=>t.state==='processing'?{...t,state:'interrupted',updatedAt:at}:t)}),
          ...(store.snapshot.contentTasks && {contentTasks:store.snapshot.contentTasks.map(t=>t.state==='processing'?{...t,state:'interrupted',error:'Execução interrompida. Nenhuma tentativa automática.',updatedAt:at}:t)}),
          runs: store.snapshot.runs.map(run => run.state === 'running' ? { ...run, state: 'interrupted', endedAt: at } : run),
          analysisRuns: store.snapshot.analysisRuns.map(run => run.state === 'running' ? { ...run, state: 'interrupted', endedAt: at } : run),
        });
        await writeFileAtomic(root, store.snapshot);
      }
      for (const entry of await readdir(root, { withFileTypes: true })) {
        const id = /^\.radar-([0-9a-f-]{36})\.tmp$/.exec(entry.name)?.[1];
        if (entry.isFile() && id) await unlink(path.join(root, entry.name));
      }
      return store;
    } catch (error) {
      await unlink(lock).catch(() => {});
      throw error;
    }
  }

  saveContent(task: RadarContentTask) { return this.write(snapshot => ({...snapshot, contentTasks:[...(snapshot.contentTasks??[]).filter(t=>t.id!==task.id),task]})); }
  read() { return structuredClone(this.snapshot); }
  listSpaces() { return structuredClone(this.snapshot.spaces); }
  getSpace(id: string) { const space = this.snapshot.spaces.find(item => item.id === id); return space ? structuredClone(space) : undefined; }
  listStories(spaceId: string) {
    const byId = new Map(this.snapshot.stories.map(story => [story.id, story]));
    return this.snapshot.associations.filter(association => association.spaceId === spaceId).map(association => ({ story: structuredClone(byId.get(association.storyId)!), association: structuredClone(association) }));
  }
  addManualStory(story: RadarStory, spaceId = regionalSpaceId) {
    return this.write(snapshot => {
      if (!story.manualEntry || story.sourceReferences.length !== 1 || story.sourceReferences[0].sourceId !== manualRadarSourceId) throw new Error('Entrada manual inválida.');
      if (!snapshot.spaces.some(space => space.id === spaceId && isRegionalSpace(space))) throw new Error('Espaço regional inexistente.');
      if (snapshot.stories.some(item => item.id === story.id)) throw new Error('URL_DUPLICATE');
      const at = story.collectedAt;
      return { ...snapshot, stories: [...snapshot.stories, story], associations: [...snapshot.associations, { spaceId, storyId: story.id, firstSeenAt: at, lastSeenAt: at }] };
    });
  }
  importRegionalRss(sourceId: string, items: Array<RadarStoryInput & {id:string}>, at = new Date().toISOString(), spaceId = regionalSpaceId) {
    let inserted=0, duplicates=0;
    return this.write(snapshot => {
      if (!snapshot.sources.some(source=>source.id===sourceId && source.kind==='rss') || !snapshot.spaces.some(space=>space.id===spaceId && isRegionalSpace(space))) throw new Error('Fonte RSS regional não reconhecida.');
      const stories=new Map(snapshot.stories.map(story=>[story.id,structuredClone(story)]));
      const associations=new Map(snapshot.associations.map(item=>[`${item.spaceId}:${item.storyId}`,structuredClone(item)]));
      inserted=0;duplicates=0;
      for(const item of items){
        if(item.sourceId!==sourceId)throw new Error('Origem de RSS inconsistente.');
        const existing=stories.get(item.id);
        if(!existing){stories.set(item.id,{id:item.id,sourceReferences:[{sourceId:sourceId as RadarStory['sourceReferences'][number]['sourceId'],externalId:item.externalId}],title:item.title,...(item.summary!==undefined&&{summary:item.summary}),...(item.category!==undefined&&{category:item.category}),url:item.url,...(item.publishedAt&&{publishedAt:item.publishedAt}),collectedAt:at,updatedAt:at});inserted++;}
        else {duplicates++;if(!existing.sourceReferences.some(ref=>ref.sourceId===sourceId&&ref.externalId===item.externalId)){existing.sourceReferences.push({sourceId:sourceId as RadarStory['sourceReferences'][number]['sourceId'],externalId:item.externalId});existing.updatedAt=at;}}
        const key=`${spaceId}:${item.id}`;const association=associations.get(key);if(association){association.lastSeenAt=at;}else associations.set(key,{spaceId,storyId:item.id,firstSeenAt:at,lastSeenAt:at});
      }
      return {...snapshot,stories:[...stories.values()],associations:[...associations.values()]};
    }).then(()=>({inserted,duplicates}));
  }
  listRuns(spaceId?: string) { return structuredClone(this.snapshot.runs.filter(run => spaceId === undefined || run.spaceIds.includes(spaceId))); }
  listAssessments(spaceId?: string) { return structuredClone(this.snapshot.assessments.filter(item => spaceId === undefined || item.spaceId === spaceId)); }
  listAnalysisRuns() { return structuredClone(this.snapshot.analysisRuns); }

  decide(spaceId: string, storyId: string, decision: 'unreviewed' | 'saved' | 'ignored') {
    return this.write(snapshot => {
      if (!snapshot.associations.some(item => item.spaceId === spaceId && item.storyId === storyId)) throw new Error('Notícia não pertence ao espaço.');
      return { ...snapshot, associations: snapshot.associations.map(item => item.spaceId === spaceId && item.storyId === storyId ? { ...item, decision, decidedAt: new Date().toISOString() } : item) };
    });
  }

  saveSpace(value: EditorialSpace) {
    const space = parseEditorialSpace(value);
    return this.write(snapshot => {
      if (snapshot.spaces.some(item => item.id !== space.id && item.name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase() === space.name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase())) throw new Error('Já existe um espaço com esse nome.');
      const index = snapshot.spaces.findIndex(item => item.id === space.id);
      const spaces = [...snapshot.spaces];
      if (index < 0) spaces.push(space); else spaces[index] = { ...space, createdAt: spaces[index].createdAt };
      return { ...snapshot, spaces };
    });
  }

  async startRun(run: RadarRun) {
    await this.write(snapshot => {
      if (snapshot.runs.some(item => item.state === 'running') || snapshot.analysisRuns.some(item => item.state === 'running')) throw new Error('Há uma execução do Radar em andamento.');
      const activeSpaces = snapshot.spaces.filter(space => space.active && space.sourceIds.length>0);
      if (run.spaceIds.join('\0') !== activeSpaces.map(space => space.id).join('\0')) throw new Error('Os espaços ativos mudaram; recarregue a configuração.');
      return { ...snapshot, runs: [...snapshot.runs, run].slice(-radarMaxRuns) };
    });
  }

  async recordSourceResult(runId: string, source: RadarRun['sources'][number]) {
    await this.write(snapshot => {
      const run = snapshot.runs.find(item => item.id === runId && item.state === 'running');
      if (!run || !run.sourceIds.includes(source.sourceId) || run.sources.some(item => item.sourceId === source.sourceId)) throw new Error('Coleta ativa ou fonte não encontrada.');
      return { ...snapshot, runs: snapshot.runs.map(item => item.id === runId ? { ...run, sources: [...run.sources, source] } : item) };
    });
  }

  async finishRun(completion: RadarRunCompletion) {
    await this.write(snapshot => {
      const active = snapshot.runs.find(run => run.id === completion.run.id && run.state === 'running');
      if (!active || completion.run.state === 'running') throw new Error('Coleta ativa não encontrada.');
      const spaces = new Map(snapshot.spaces.map(space => [space.id, space]));
      const storyMap = new Map(snapshot.stories.map(story => [story.id, structuredClone(story)]));
      const associationMap = new Map(snapshot.associations.map(item => [`${item.spaceId}:${item.storyId}`, structuredClone(item)]));
      const at = completion.run.endedAt!;
      for (const incoming of completion.stories) {
        const { spaceIds, ...record } = incoming;
        const existing = storyMap.get(record.id);
        if (!existing) storyMap.set(record.id, { id: record.id, sourceReferences: [{ sourceId: record.sourceId, externalId: record.externalId }], title: record.title, ...(record.summary !== undefined && { summary: record.summary }), ...(record.category !== undefined && { category:record.category }), url: record.url, ...(record.publishedAt && { publishedAt: record.publishedAt }), collectedAt: at, updatedAt: at });
        else {
          const refKey = `${record.sourceId}:${record.externalId}`;
          if (!existing.sourceReferences.some(ref => `${ref.sourceId}:${ref.externalId}` === refKey)) {
            existing.sourceReferences.push({ sourceId: record.sourceId, externalId: record.externalId });
            existing.updatedAt = at;
          }
        }
        for (const spaceId of spaceIds) {
          if (!spaces.get(spaceId)?.active || !spaces.get(spaceId)?.sourceIds.includes(record.sourceId)) continue;
          const key = `${spaceId}:${record.id}`;
          const association = associationMap.get(key);
          if (association) association.lastSeenAt = at;
          else associationMap.set(key, { spaceId, storyId: record.id, firstSeenAt: at, lastSeenAt: at });
        }
      }
      const sourceCache = new Map(snapshot.sourceCache.map(item => [item.sourceId, item]));
      for (const incoming of completion.sourceCache) sourceCache.set(incoming.sourceId, incoming);
      const next = parseRadarSnapshot({
        ...snapshot,
        stories: [...storyMap.values()], associations: [...associationMap.values()],
        sourceCache: [...sourceCache.values()],
        runs: snapshot.runs.map(run => run.id === completion.run.id ? completion.run : run),
      });
      return next;
    });
  }

  async associateWork(spaceId: string, workId: string, knownWorkIds: ReadonlySet<string>, linkedAt = new Date().toISOString()) {
    if (!knownWorkIds.has(workId)) throw new Error('O trabalho não existe na biblioteca editorial.');
    await this.write(snapshot => {
      if (!snapshot.spaces.some(space => space.id === spaceId)) throw new Error('Espaço editorial inexistente.');
      const links = snapshot.workSpaceAssociations.some(link => link.spaceId === spaceId && link.workId === workId)
        ? snapshot.workSpaceAssociations
        : [...snapshot.workSpaceAssociations, { spaceId, workId, linkedAt }];
      return { ...snapshot, workSpaceAssociations: links };
    });
  }

  async startAnalysisRun(run: RadarAnalysisRun) {
    await this.write(snapshot => {
      if (snapshot.analysisRuns.some(item => item.state === 'running') || snapshot.runs.some(item => item.state === 'running')) throw new Error('Há outra execução do Radar em andamento.');
      return { ...snapshot, analysisRuns: [...snapshot.analysisRuns, run].slice(-radarMaxAnalysisRuns) };
    });
  }

  async finishAnalysisRun(runId: string, result: Omit<RadarAnalysisRun, 'id' | 'startedAt' | 'algorithmVersion'>, assessments: RadarAssessment[]) {
    await this.write(snapshot => {
      const active = snapshot.analysisRuns.find(run => run.id === runId && run.state === 'running');
      if (!active || result.state === 'running') throw new Error('Análise ativa não encontrada.');
      const incomingIds = new Set(assessments.map(item => item.id));
      if (assessments.length + snapshot.assessments.filter(item => !incomingIds.has(item.id)).length > radarMaxAssessments) throw new Error('Limite de avaliações excedido.');
      const next = [...snapshot.assessments.filter(item => !incomingIds.has(item.id)), ...assessments];
      if (assessments.some(item => item.runId !== runId || !snapshot.stories.some(story => story.id === item.storyId) || !snapshot.spaces.some(space => space.id === item.spaceId))) throw new Error('Resultado de análise fora do escopo do Radar.');
      const run: RadarAnalysisRun = { ...active, ...result };
      const parsed = parseRadarSnapshot({
        ...snapshot,
        assessments: next,
        analysisRuns: [...snapshot.analysisRuns.filter(item => item.id !== runId), run].slice(-radarMaxAnalysisRuns),
      });
      return parsed;
    });
  }

  update(change: (snapshot: RadarSnapshot) => RadarSnapshot) { return this.write(change); }
  private write(change: (snapshot: RadarSnapshot) => RadarSnapshot) {
    const task = this.writes.then(async () => {
      if (this.closed) throw new Error('Armazenamento do Radar fechado.');
      const next = parseRadarSnapshot(change(structuredClone(this.snapshot)));
      await writeFileAtomic(this.root, next);
      this.snapshot = next;
    });
    this.writes = task.catch(() => {});
    return task;
  }

  async close() {
    await this.writes;
    if (this.closed) return;
    this.closed = true;
    await unlink(path.join(this.root, '.radar.lock'));
  }
}
