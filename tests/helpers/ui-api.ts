import { vi } from 'vitest';
import type { WorkEntry, WritingSettings } from '../../shared/contracts';
import { revisionResult } from './revision-fixtures';
import { criticalReport } from './critical-fixtures';
import { createDemoWork } from '../../src/data/demo';
import { parseBatchImport, type Batch } from '../../shared/batch';
import { validateBatchRows } from '../../shared/batch-csv';
import { readCsvRows } from '../../server/csv';
import { parseEditorialSummary, workHasActiveTask } from '../../shared/subject';

export function mockApi(autoComplete = true) {
  let works: WorkEntry[] = [];
  let batches: Batch[] = [];
  let failPost = false;
  const response = (data: unknown, status = 200) => ({ ok: status < 400, status, json: async () => structuredClone(data) }) as Response;
  const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const route = String(url);
    if (route === '/api/health') return response({ mode: 'simulated' });
    if (route === '/api/batches' && init?.method !== 'POST') return response(batches);
    if (init?.method === 'PUT' && route.endsWith('/editorial-summary')) {
      const id = route.split('/')[3];
      const summary = parseEditorialSummary(JSON.parse(String(init.body)).summary);
      works = works.map(work => work.id === id ? { ...work, editorialSummary: summary } : work);
      return response(works.find(work => work.id === id));
    }
    if (init?.method === 'DELETE') {
      const id = route.split('/')[3];
      const work = works.find(work => work.id === id);
      if (!work) return response({ error: 'Trabalho não encontrado.' }, 404);
      if (workHasActiveTask(work)) return response({ error: 'Cancele o processamento antes de excluir.' }, 409);
      works = works.filter(work => work.id !== id);
      return response({ id });
    }
    if (route === '/api/batches/preview' && init?.method === 'POST') {
      return response(await readCsvRows(JSON.parse(String(init.body)).csv));
    }
    if (route === '/api/batches' && init?.method === 'POST') {
      const { filename, csv, settings } = parseBatchImport(JSON.parse(String(init.body)));
      const { records } = validateBatchRows(await readCsvRows(csv));
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      const imported: WorkEntry[] = records.map(record => ({
        id: crypto.randomUUID(), batchId: id, createdAt: now, updatedAt: now, mode: 'simulated',
        state: 'waiting', stage: 'queued', versions: [], promptVersion: 'editor-pt-BR-v3',
        settings: { ...settings, subject: record.title, blogSubtitle: record.subtitle },
      }));
      works = [...imported, ...works];
      const batch: Batch = { id, importedAt: now, count: imported.length, filename, settings, workIds: imported.map(work => work.id), state: 'waiting' };
      batches = [batch, ...batches];
      return response({ batch, works: imported }, 201);
    }
    if (route.includes('/instagram')) {
      const id = route.split('/')[3];
      const work = works.find(w => w.id === id);
      if (!work || work.revision?.state !== 'success') return response({ error: 'Conclua a Versão C antes de gerar a legenda.' }, 409);
      const now = new Date().toISOString();
      works = works.map(w => {
        if (w.id !== id) return w;
        if (route.endsWith('/cancel') && w.instagram) {
          return { ...w, instagram: { ...w.instagram, state: 'cancelled', updatedAt: now, error: 'Geração de legenda cancelada.' } };
        }
        return { ...w, instagram: { state: 'queued', workId: id, createdAt: now, updatedAt: now, mode: 'simulated', promptVersion: 'instagram-pt-BR-v1' } };
      });
      return response(works.find(w => w.id === id));
    }
    if (route.includes('/revision')) {
      const id = route.split('/')[3];
      const work = works.find(w => w.id === id);
      if (!work || work.analysis?.state !== 'success') return response({ error: 'Conclua a comparação crítica antes de revisar.' }, 409);
      const now = new Date().toISOString();
      works = works.map(w => {
        if (w.id !== id) return w;
        if (route.endsWith('/cancel')) return { ...w, revision: { ...w.revision!, state: 'cancelled', updatedAt: now, error: 'Revisão cancelada.' } };
        if (w.revision && w.revision.state !== 'not_started') return w;
        return { ...w, revision: { state: 'queued', createdAt: now, updatedAt: now, mode: 'simulated', promptVersion: 'revisor-pt-BR-v1' } };
      });
      if (autoComplete && !route.endsWith('/cancel')) setTimeout(() => { works = works.map(w => w.id === id ? { ...w, revision: { ...w.revision!, state: 'success', updatedAt: new Date().toISOString(), result: revisionResult } } : w); }, 25);
      return response(works.find(w => w.id === id));
    }
    if (route.includes('/comparison')) {
      const id = route.split('/')[3];
      const now = new Date().toISOString();
      works = works.map(w => {
        if (w.id !== id) return w;
        if (route.endsWith('/cancel')) return { ...w, analysis: { ...w.analysis!, state: 'cancelled', updatedAt: now, error: 'Comparação cancelada.' } };
        if (w.analysis && w.analysis.state !== 'not_started') return w;
        return { ...w, analysis: { state: 'queued', createdAt: now, updatedAt: now, mode: 'simulated', promptVersion: 'comparador-pt-BR-v1' } };
      });
      if (autoComplete && !route.endsWith('/cancel')) setTimeout(() => { works = works.map(w => w.id === id ? { ...w, analysis: { ...w.analysis!, state: 'success', updatedAt: new Date().toISOString(), report: criticalReport } } : w); }, 25);
      return response(works.find(w => w.id === id));
    }
    if (route.endsWith('/cancel')) {
      const id = route.split('/')[3];
      works = works.map(w => w.id === id ? { ...w, state: 'cancelled', error: 'Processamento cancelado.' } : w);
      return response(works.find(w => w.id === id));
    }
    if (init?.method === 'POST') {
      if (failPost) return response({ error: 'Falha ao salvar a solicitação.' }, 500);
      const settings = JSON.parse(String(init.body)) as WritingSettings;
      const now = new Date().toISOString();
      const work: WorkEntry = { id: crypto.randomUUID(), createdAt: now, updatedAt: now, settings, mode: 'simulated', state: 'queued', stage: 'queued', versions: [], promptVersion: 'editor-pt-BR-v1' };
      works.unshift(work);
      if (autoComplete) setTimeout(() => { works = works.map(w => w.id === work.id ? { ...w, versions: createDemoWork(w.settings).versions, state: 'success', stage: 'done' } : w); }, 25);
      return response(work, 201);
    }
    return response(works);
  });
  vi.stubGlobal('fetch', fetch);
  return {
    fetch,
    get works() { return works; },
    get batches() { return batches; },
    setBatches(next: Batch[]) { batches = next; },
    setWorks(next: WorkEntry[]) { works = next; },
    failPost() { failPost = true; },
    update(change: Partial<WorkEntry>) { works = works.map(w => ({ ...w, ...change })); },
  };
}
