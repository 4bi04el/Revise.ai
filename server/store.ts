import { open, readFile, mkdir, rename, unlink, stat, readdir } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { parseWork, uuidV4, type WorkEntry } from '../shared/contracts.js';
import { parseBatch, type Batch } from '../shared/batch.js';
import { SubjectLibrary, subjectChanges, type SubjectChange } from './subjects.js';
import { activeBatchStates, batchProgress, stageComplete } from '../shared/batch-queue.js';

const maxBytes = 32 * 1024 * 1024;
type Snapshot = { works: WorkEntry[]; batches: Batch[] };

function parseSnapshot(data: unknown): Snapshot {
  const snapshot = Array.isArray(data) ? { version: 1, works: data, batches: [] } : data as { version?: number; works?: unknown[]; batches?: unknown[] } | null;
  if (snapshot?.version !== 1 || !Array.isArray(snapshot.works) || !Array.isArray(snapshot.batches)
      || snapshot.works.length > 1000 || snapshot.batches.length > snapshot.works.length) throw new Error('Armazenamento inválido.');
  const works = snapshot.works.map(parseWork);
  const batches = snapshot.batches.map(parseBatch);
  const workById = new Map(works.map(work => [work.id, work]));
  const batchById = new Map(batches.map(batch => [batch.id, new Set(batch.workIds)]));
  if (workById.size !== works.length || batchById.size !== batches.length) throw new Error('Identificadores duplicados.');
  if (batches.filter(batch => activeBatchStates.includes(batch.state)).length > 1) throw new Error('Mais de um lote ativo.');
  for (const batch of batches) {
    if (batch.workIds.some(id => workById.get(id)?.batchId !== batch.id || !workById.get(id)?.settings.blogSubtitle)) throw new Error('Trabalhos de lote inconsistentes.');
    if (batch.queue?.completed.some(step => !stageComplete(workById.get(step.workId)!, step.stage))) throw new Error('Etapa concluída sem resultado.');
    if (batch.state === 'success' && batchProgress(batch.workIds, works, batch.queue!.level).missing.length) throw new Error('Lote concluído com etapas pendentes.');
  }
  for (const work of works) {
    const members = work.batchId ? batchById.get(work.batchId) : undefined;
    if ((members && !members.has(work.id)) || (work.batchId && work.settings.blogSubtitle && !members)) throw new Error('Vínculo de lote inconsistente.');
  }
  return { works, batches };
}

export class WorkStore {
  private snapshot: Snapshot = { works: [], batches: [] };
  private writes: Promise<unknown> = Promise.resolve();
  private closed = false;
  private needsRecovery = false;
  private readonly subjects: SubjectLibrary;
  private constructor(private readonly root: string) {
    this.subjects = new SubjectLibrary(root);
  }
  static async open(root: string): Promise<WorkStore> {
    await mkdir(root, { recursive: true, mode: 0o700 });
    const lock = path.join(root, 'server.lock');
    try {
      const handle = await open(lock, 'wx', 0o600);
      await handle.writeFile(String(process.pid)); await handle.close();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      // Only one contender may reclaim a dead process's lock. Others fail closed.
      let recovery;
      try { recovery = await open(`${lock}.recovery`, 'wx', 0o600); }
      catch { throw new Error('Armazenamento ocupado ou recuperação em andamento.'); }
      try {
        const pid = Number(await readFile(lock, 'utf8'));
        if (!Number.isInteger(pid) || pid < 1) throw new Error('Lock inválido. Verifique o armazenamento sem apagar dados.');
        try { process.kill(pid, 0); throw new Error('Outro servidor já utiliza este armazenamento.'); }
        catch (failure) { if ((failure as NodeJS.ErrnoException).code !== 'ESRCH') throw failure; }
        await unlink(lock);
        const handle = await open(lock, 'wx', 0o600);
        await handle.writeFile(String(process.pid)); await handle.close();
      } finally { await recovery.close(); await unlink(`${lock}.recovery`); }
    }
    const store = new WorkStore(root);
    try {
      const file = path.join(root, 'works.json');
      let hasSnapshot = false;
      try {
        if ((await stat(file)).size > maxBytes) throw new Error('Armazenamento excede o limite.');
        const data: unknown = JSON.parse(await readFile(file, 'utf8'));
        store.snapshot = parseSnapshot(data);
        hasSnapshot = true;
      } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
      await store.subjects.reconcile(hasSnapshot ? store.snapshot.works : undefined);
      for (const entry of await readdir(root, { withFileTypes: true })) {
        const id = /^\.works-(.+)\.tmp$/.exec(entry.name)?.[1];
        if (entry.isFile() && id && uuidV4.test(id)) await unlink(path.join(root, entry.name));
      }
      return store;
    } catch (error) { await store.close(); throw error; }
  }
  list() { return structuredClone(this.snapshot.works); }
  listBatches() { return structuredClone(this.snapshot.batches); }
  readSubjectForExport(work: WorkEntry) { return this.subjects.readForExport(work); }
  update(change: (works: WorkEntry[]) => WorkEntry[]) {
    return this.write(snapshot => ({ ...snapshot, works: change(snapshot.works) }));
  }
  updateState(change: (snapshot: Snapshot) => Snapshot) { return this.write(change); }
  addBatch(batch: Batch, works: WorkEntry[]) {
    return this.write(snapshot => ({ works: [...works, ...snapshot.works], batches: [batch, ...snapshot.batches] }));
  }
  removeWork(id: string) {
    return this.write(snapshot => {
      const work = snapshot.works.find(work => work.id === id);
      if (!work) throw new Error('Trabalho não encontrado no armazenamento.');
      return {
        works: snapshot.works.filter(work => work.id !== id),
        batches: snapshot.batches.flatMap(batch => {
          if (batch.id !== work.batchId) return [batch];
          const workIds = batch.workIds.filter(workId => workId !== id);
          if (!workIds.length) return [];
          const queue = batch.queue && {
            ...batch.queue,
            completed: batch.queue.completed.filter(step => step.workId !== id),
            approvedRetries: batch.queue.approvedRetries.filter(step => step.workId !== id),
            uncertain: batch.queue.uncertain?.workId === id ? undefined : batch.queue.uncertain,
          };
          return [{ ...batch, workIds, count: workIds.length, ...(queue && { queue }) }];
        }),
      };
    });
  }
  private write(change: (snapshot: Snapshot) => Snapshot) {
    const task = this.writes.then(async () => {
      if (this.closed) throw new Error('Armazenamento fechado.');
      if (this.needsRecovery) throw new Error('Reinicie o servidor para recuperar a biblioteca editorial.');
      const next = parseSnapshot({ ...change(structuredClone(this.snapshot)), version: 1 });
      const json = JSON.stringify(next.batches.length ? { version: 1, ...next } : next.works);
      if (Buffer.byteLength(json) > maxBytes) throw new Error('Limite do armazenamento excedido.');
      const temp = path.join(this.root, `.works-${randomUUID()}.tmp`);
      const applied: SubjectChange[] = [];
      let committed = false;
      try {
        const handle = await open(temp, 'wx', 0o600);
        try { await handle.writeFile(json); await handle.sync(); } finally { await handle.close(); }
        for (const subject of subjectChanges(this.snapshot.works, next.works)) {
          await this.subjects.replace(subject.id, subject.after);
          applied.push(subject);
        }
        if (applied.length) await this.subjects.sync();
        await rename(temp, path.join(this.root, 'works.json'));
        committed = true;
        this.snapshot = next;
        const directory = await open(this.root, 'r');
        try { await directory.sync(); } finally { await directory.close(); }
      } catch (error) {
        if (!committed && applied.length) {
          try {
            for (const subject of applied.reverse()) await this.subjects.replace(subject.id, subject.before);
            await this.subjects.sync();
          } catch {
            this.needsRecovery = true;
            console.error('Falha ao restaurar a biblioteca editorial. Reinicie o servidor para recuperar os arquivos.');
          }
        }
        throw error;
      } finally { await unlink(temp).catch(() => {}); }
    });
    this.writes = task.catch(() => {});
    return task;
  }
  async close() {
    await this.writes;
    if (this.closed) return;
    this.closed = true;
    await unlink(path.join(this.root, 'server.lock'));
  }
}
