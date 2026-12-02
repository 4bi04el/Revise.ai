// @vitest-environment node
import { mkdir, mkdtemp, readFile, rename, rmdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../server/app';
import type { Executor } from '../server/codex/executor';
import { batchPromptVersion, editorialPrompt } from '../server/codex/prompt';
import { WorkStore } from '../server/store';
import { WorkService } from '../server/works';
import { initialBatchSettings, maxCsvBytes } from '../shared/batch';
import { blogSettings } from '../shared/editorial';
import { inject } from './helpers/http';
import { revisedWork } from './helpers/instagram-fixtures';

const resources: { root: string; service?: WorkService }[] = [];
const csv = 'titulo_blog;subtitulo_blog\n"Título repetido";"Subtítulo com\nquebra de linha"\nTítulo repetido;=SOMA(1)';
const request = { filename: 'artigos.csv', csv, settings: initialBatchSettings };

afterEach(async () => {
  for (const { root, service } of resources.splice(0)) {
    await service?.close();
    await rm(root, { recursive: true, force: true });
  }
});

async function setup() {
  await mkdir('data', { recursive: true });
  const root = await mkdtemp(resolve('data/batch-test-'));
  const file = join(root, 'works.json');
  const legacy = revisedWork();
  await writeFile(file, JSON.stringify([legacy]));
  const resource: typeof resources[number] = { root };
  resources.push(resource);
  const executor = {
    mode: 'codex', generate: vi.fn(), compare: vi.fn(), revise: vi.fn(), caption: vi.fn(),
  } satisfies Executor;
  const store = await WorkStore.open(root);
  const service = await WorkService.open(store, executor);
  resource.service = service;
  const restart = async () => {
    await resource.service?.close();
    resource.service = undefined;
    const reopened = await WorkStore.open(root);
    resource.service = await WorkService.open(reopened, executor);
    return { store: reopened, service: resource.service };
  };
  return { store, service, app: createApp(false, service), executor, legacy, file, restart };
}

describe('Importação atômica de trabalhos em lote', () => {
  it('cria trabalhos sem IA e mantém título, subtítulo, preferências e vínculo após reinício', async () => {
    const { app, service, executor, legacy, file, restart } = await setup();
    const settings = {
      ...initialBatchSettings, editorial: blogSettings('in_depth'), tone: 'Personalizado',
      customTone: 'Sóbrio', formality: 'Técnica', audience: 'Estudantes', context: 'Inclua exemplos.',
    };
    const response = await inject(app, 'POST', '/api/batches', { ...request, filename: '../../origem.csv', settings });
    expect(response.status).toBe(201);
    const { batch, works } = response.body;
    expect(batch).toMatchObject({ filename: '../../origem.csv', count: 2, settings, state: 'waiting', importedAt: expect.any(String) });
    expect(batch.workIds).toEqual(works.map((work: { id: string }) => work.id));
    expect(new Set(batch.workIds).size).toBe(2);
    expect(works).toHaveLength(2);
    expect(works[0]).toMatchObject({ batchId: batch.id, state: 'waiting', stage: 'queued', versions: [], settings: { ...settings, subject: 'Título repetido', blogSubtitle: 'Subtítulo com\nquebra de linha' } });
    expect(works[1]).toMatchObject({ batchId: batch.id, state: 'waiting', settings: { ...settings, subject: 'Título repetido', blogSubtitle: '=SOMA(1)' } });
    expect((await inject(app, 'GET', '/api/works')).body).toHaveLength(3);
    expect(service.get(legacy.id)).toMatchObject(legacy);
    const disk = JSON.parse(await readFile(file, 'utf8'));
    expect(disk).toMatchObject({ version: 1, batches: [batch] });
    expect(disk.works.map((work: { id: string }) => work.id)).toEqual([...batch.workIds, legacy.id]);

    const next = await restart();
    expect(next.store.listBatches()).toEqual([batch]);
    for (const work of works) {
      const saved = next.service.get(work.id);
      expect(saved).toMatchObject(work);
      expect(saved.promptVersion).toBe(batchPromptVersion);
      expect(editorialPrompt(saved.settings)).toContain(JSON.stringify(saved.settings.blogSubtitle));
      expect(editorialPrompt(saved.settings)).toContain('blogSubtitle como direcionamento editorial');
    }
    expect((await next.service.cancel(works[0].id)).state).toBe('waiting');
    expect(next.service.get(legacy.id)).toMatchObject(legacy);
    for (const method of [executor.generate, executor.compare, executor.revise, executor.caption]) expect(method).not.toHaveBeenCalled();
  });

  it('persiste cópias independentes das configurações dos trabalhos', async () => {
    const { service, store } = await setup();
    const { batch, works } = await service.importBatch(request);
    expect(works[0].settings.editorial).not.toBe(works[1].settings.editorial);
    expect(works[0].settings.editorial).not.toBe(batch.settings.editorial);
    works[0].settings.editorial!.minWords = 42;
    expect(service.get(works[0].id).settings.editorial).toEqual(blogSettings());
    expect(works[1].settings.editorial).toEqual(blogSettings());
    expect(store.listBatches()[0].settings.editorial).toEqual(blogSettings());
  });

  it('revalida o CSV e bloqueia qualquer erro sem persistir trabalhos parciais', async () => {
    const { app, service, executor, file } = await setup();
    const before = await readFile(file, 'utf8');
    const preview = await inject(app, 'POST', '/api/batches/preview', { csv });
    expect(preview.status).toBe(200);
    expect(preview.body.count).toBe(2);
    expect(await readFile(file, 'utf8')).toBe(before);
    const invalid = await inject(app, 'POST', '/api/batches', { ...request, csv: csv + '\nOutro título;' });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error).toContain('Registro 3: Informe o subtítulo.');
    expect((await inject(app, 'POST', '/api/batches', { ...request, csv: 'á'.repeat(maxCsvBytes / 2 + 1) })).status).toBe(400);
    expect((await inject(app, 'POST', '/api/batches', { ...request, settings: { ...request.settings, subject: 'Injeção' } })).status).toBe(400);
    expect((await inject(app, 'POST', '/api/batches', request, { origin: 'https://example.org' })).status).toBe(403);
    expect(service.list()).toHaveLength(1);
    expect(await readFile(file, 'utf8')).toBe(before);
    expect(executor.generate).not.toHaveBeenCalled();
  });

  it('deixa lote e trabalhos de fora quando a troca atômica falha', async () => {
    const { app, service, store, legacy, file, restart } = await setup();
    const before = await readFile(file, 'utf8');
    const backup = file + '.teste';
    await rename(file, backup);
    await mkdir(file);
    try {
      expect((await inject(app, 'POST', '/api/batches', request)).status).toBe(500);
      expect(service.list().map(work => work.id)).toEqual([legacy.id]);
      expect(store.listBatches()).toEqual([]);
      expect(await readFile(backup, 'utf8')).toBe(before);
    } finally {
      await rmdir(file);
      await rename(backup, file);
    }
    const next = await restart();
    expect(next.service.list().map(work => work.id)).toEqual([legacy.id]);
    expect(next.store.listBatches()).toEqual([]);
  });

  it('serializa importações simultâneas sem sobrescrever trabalhos ou lotes', async () => {
    const { service, store } = await setup();
    const imported = await Promise.all([service.importBatch(request), service.importBatch(request)]);
    expect(new Set(store.listBatches().map(batch => batch.id))).toEqual(new Set(imported.map(item => item.batch.id)));
    expect(new Set(service.list().map(work => work.id)).size).toBe(5);
  });

  it('mantém o lote ao gerar um trabalho individual pelo fluxo anterior', async () => {
    const { service, executor, restart } = await setup();
    const { batch } = await service.importBatch(request);
    executor.generate.mockResolvedValue({ title: 'Artigo individual', markdown: '## Uma seção\n\nCorpo completo para verificar as duas gerações do trabalho individual.' });
    const work = await service.create({ ...initialBatchSettings, subject: 'Trabalho individual' });
    await vi.waitFor(() => expect(service.get(work.id).state).toBe('success'));
    expect(executor.generate).toHaveBeenCalledTimes(2);
    const next = await restart();
    expect(next.store.listBatches()).toEqual([batch]);
    expect(batch.workIds.map(id => next.service.get(id).state)).toEqual(['waiting', 'waiting']);
    expect(next.service.get(work.id).batchId).toBeUndefined();
  });
});
