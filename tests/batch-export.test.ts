// @vitest-environment node
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../server/app';
import { WorkStore } from '../server/store';
import { WorkService } from '../server/works';
import { SimulatedExecutor } from '../server/codex/executor';
import { prepareBatchExport, exportFilename } from '../server/batch-export';
import { createExportZip } from '../server/export-zip';
import { defaultBatchExportOptions, maxExportContentBytes } from '../shared/batch-export';
import { initialBatchSettings, type Batch } from '../shared/batch';
import { formatInstagramCaption } from '../shared/instagram';
import { revisedWork, instagramDraft } from './helpers/instagram-fixtures';
import { inject } from './helpers/http';
import { readExportZip as unzip } from './helpers/export-zip';
import * as zipModule from '../server/export-zip';
import { readCsvRows } from '../server/csv';

const options = defaultBatchExportOptions;
const resources: { root: string; service: WorkService }[] = [];
afterEach(async () => {
  for (const { root, service } of resources.splice(0)) {
    await service.close();
    await rm(root, { recursive: true, force: true });
  }
});

function seed() {
  const works = [revisedWork(), revisedWork()];
  const id = crypto.randomUUID();
  for (const work of works) {
    work.batchId = id;
    work.settings = { ...initialBatchSettings, subject: 'Acentos, "aspas"; e ação', blogSubtitle: 'Subtítulo\ncom quebra' };
    work.editorialSummary = ['Primeira frase.', 'Segunda frase.', 'Terceira frase.'];
    work.instagram = {
      state: 'success', workId: work.id, createdAt: work.createdAt, updatedAt: work.updatedAt,
      mode: 'simulated', promptVersion: 'instagram-pt-BR-v1', content: formatInstagramCaption(instagramDraft),
    };
  }
  const batch: Batch = { id, importedAt: works[0].createdAt, filename: 'artigos.csv', count: works.length, workIds: works.map(work => work.id), settings: initialBatchSettings, state: 'waiting' };
  return { works, batch };
}
async function setup(partial = false) {
  await mkdir('data', { recursive: true });
  const root = await mkdtemp(resolve('data/export-test-'));
  const store = await WorkStore.open(root);
  const { works, batch } = seed();
  if (partial) {
    works[1].revision = undefined;
    works[1].instagram = undefined;
    works[1].editorialSummary = undefined;
  }
  await store.addBatch(batch, works);
  const executor = new SimulatedExecutor();
  const spies = [vi.spyOn(executor, 'generate'), vi.spyOn(executor, 'compare'), vi.spyOn(executor, 'revise'), vi.spyOn(executor, 'caption')];
  const service = await WorkService.open(store, executor);
  resources.push({ root, service });
  const subject = (id: string) => join(root, 'assuntos', id + '.md');
  return { root, store, service, batch, works, spies, subject, app: createApp(false, service) };
}

describe('Marco 5.2 — exportação local de materiais', () => {
  it('exporta o lote completo, preserva conteúdo, ordem e fontes e não chama IA', async () => {
    const { app, service, batch, works, subject, root, spies } = await setup();
    const before = await readFile(join(root, 'works.json'));
    const markdownBefore = await Promise.all(works.map(work => readFile(subject(work.id), 'utf8')));
    const response = await inject(app, 'POST', `/api/batches/${batch.id}/export`, options);
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('application/zip');
    expect(response.headers['content-disposition']).toContain(`reviseai-lote-${batch.id}.zip`);
    const files = await unzip(response.body);
    const manifest = JSON.parse(files['manifesto.json']);
    expect(manifest).toMatchObject({ formatVersion: '1.0', batch: { id: batch.id, name: 'artigos.csv' }, workCount: 2, options, warnings: [] });
    expect(manifest.works.map((work: { id: string }) => work.id)).toEqual(batch.workIds);
    for (const [index, work] of works.entries()) {
      const entry = manifest.works[index];
      expect(entry.articleVersion).toBe('c');
      expect(entry.article.status).toBe('included');
      expect(entry.article.path).toContain(`artigos/finais/${String(index + 1).padStart(2, '0')}-`);
      expect(files[entry.article.path]).toBe(`# ${work.revision!.result!.article.title}\n\n${work.revision!.result!.article.markdown}`);
      expect(files[entry.instagram.path]).toBe(work.instagram!.state === 'success' ? work.instagram!.content : '');
      expect(files[entry.subject.path]).toBe(markdownBefore[index]);
    }
    expect(new Set(Object.keys(files)).size).toBe(Object.keys(files).length);
    expect(files['canva/conteudos.csv']).toContain('"Acentos, ""aspas""; e ação"');
    expect(files['canva/conteudos.csv']).toContain('"Subtítulo\ncom quebra"');
    expect(files['canva/conteudos.csv'].charCodeAt(0)).toBe(0xfeff);
    const csv = await readCsvRows(files['canva/conteudos.csv']);
    expect(csv.header).toEqual(['titulo_blog', 'subtitulo_blog', 'resumo_editorial', 'status_artigo', 'status_instagram']);
    expect(csv.rows[0]).toEqual([works[0].settings.subject, works[0].settings.blogSubtitle, works[0].editorialSummary!.join('\n'), 'final', 'disponivel']);
    expect(await readFile(join(root, 'works.json'))).toEqual(before);
    expect(await Promise.all(works.map(work => readFile(subject(work.id), 'utf8')))).toEqual(markdownBefore);
    expect(service.list()).toHaveLength(2);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    expect((await readdir(root)).filter(name => name.endsWith('.tmp'))).toEqual([]);
  });

  it('informa ausências em lote parcial e mantém resumo pendente', async () => {
    const { service, batch, works } = await setup(true);
    const preview = await service.previewExport(batch.id, options);
    expect(preview).toMatchObject({ count: 2, available: { articles: 1, instagram: 1, summaries: 1, subjects: 2 }, missingItems: 2 });
    const files = await unzip((await service.exportBatch(batch.id, options)).buffer);
    const missing = JSON.parse(files['manifesto.json']).works[1];
    expect(missing).toMatchObject({ id: works[1].id, articleVersion: null, article: { status: 'missing' }, instagram: { status: 'missing' }, subject: { status: 'included', summary: 'pending' } });
    expect(missing.article.path).toBeUndefined();
    expect(files[missing.subject.path]).toContain('Pendente.');
    expect(files['canva/conteudos.csv']).toContain('"","ausente","ausente"');
  });

  it.each(['a', 'b'] as const)('inclui somente o rascunho %s escolhido quando C está ausente', async draft => {
    const { service, batch, works } = await setup(true);
    const files = await unzip((await service.exportBatch(batch.id, { ...options, draft })).buffer);
    const entry = JSON.parse(files['manifesto.json']).works[1];
    expect(entry.articleVersion).toBe(draft);
    expect(entry.article.path).toContain('/rascunhos/');
    expect(entry.article.path).toContain(`-rascunho-${draft}.md`);
    const version = works[1].versions.find(version => version.id === draft)!;
    expect(files[entry.article.path]).toBe(`# ${version.title}\n\n${version.markdown}`);
    expect(entry.warnings).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'final_missing' })]));
  });

  it('inclui só as opções escolhidas e sempre produz manifesto', async () => {
    const { service, batch } = await setup();
    const files = await unzip((await service.exportBatch(batch.id, { articles: false, instagram: false, subjects: false, canva: false, draft: 'none' })).buffer);
    expect(Object.keys(files)).toEqual(['artigos/', 'instagram/', 'assuntos/', 'canva/', 'manifesto.json']);
    expect(JSON.parse(files['manifesto.json']).works[0]).toMatchObject({ article: { status: 'not_selected' }, instagram: { status: 'not_selected' }, subject: { status: 'not_selected' } });
  });

  it('omite documento ausente, inconsistente ou symlink sem recriar seu conteúdo', async () => {
    const { service, batch, works, subject } = await setup();
    await unlink(subject(works[0].id));
    await writeFile(subject(works[1].id), 'Conteúdo alterado externamente.');
    let files = await unzip((await service.exportBatch(batch.id, options)).buffer);
    let manifest = JSON.parse(files['manifesto.json']);
    expect(manifest.works.map((entry: { subject: { status: string } }) => entry.subject.status)).toEqual(['missing', 'inconsistent']);
    expect(Object.keys(files).filter(path => path.startsWith('assuntos/') && path.endsWith('.md'))).toEqual([]);
    await expect(readFile(subject(works[0].id))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(subject(works[1].id), 'utf8')).toBe('Conteúdo alterado externamente.');
    await symlink(subject(works[1].id), subject(works[0].id));
    files = await unzip((await service.exportBatch(batch.id, options)).buffer);
    manifest = JSON.parse(files['manifesto.json']);
    expect(manifest.works[0].subject.status).toBe('inconsistent');
  });

  it('valida ID, lote inexistente, opções e origem', async () => {
    const { app, batch } = await setup();
    for (const value of [{}, { ...options, draft: ['a'] }, { ...options, draft: 'c' }, { ...options, articles: 'yes' }, { ...options, articles: false, draft: 'a' }, { ...options, path: '/tmp/arquivo' }]) {
      expect((await inject(app, 'POST', `/api/batches/${batch.id}/export`, value)).status).toBe(400);
    }
    expect((await inject(app, 'POST', `/api/batches/${crypto.randomUUID()}/export`, options)).status).toBe(404);
    expect((await inject(app, 'POST', '/api/batches/..%2F..%2Fetc/export', options)).status).toBe(400);
    expect((await inject(app, 'POST', `/api/batches/${batch.id}/export`, options, { origin: 'https://example.org' })).status).toBe(403);
  });
  it('limita a uma montagem por vez e libera a exportação após falha do compactador', async () => {
    const { service, app, batch, root } = await setup();
    const first = service.exportBatch(batch.id, options);
    await expect(service.exportBatch(batch.id, options)).rejects.toMatchObject({ status: 409 });
    await first;
    vi.spyOn(zipModule, 'createExportZip').mockRejectedValueOnce(new Error('/caminho/privado erro interno'));
    const failure = await inject(app, 'POST', `/api/batches/${batch.id}/export`, options);
    expect(failure.status).toBe(503);
    expect(JSON.stringify(failure.body)).not.toContain('/caminho/privado');
    expect((await service.exportBatch(batch.id, options)).buffer.subarray(0, 2).toString()).toBe('PK');
    expect((await readdir(root)).filter(name => name.endsWith('.tmp'))).toEqual([]);
  });
  it('registra falha de leitura editorial no manifesto', async () => {
    const { service, store, batch } = await setup();
    vi.spyOn(store, 'readSubjectForExport').mockResolvedValueOnce({ status: 'unreadable' });
    const files = await unzip((await service.exportBatch(batch.id, options)).buffer);
    expect(JSON.parse(files['manifesto.json']).works[0].subject).toMatchObject({ status: 'unreadable', summary: 'available' });
  });
});

describe('CSV e pacote determinísticos', () => {
  function snapshot() {
    const { works, batch } = seed();
    return { works, batch, subjects: new Map(works.map(work => [work.id, { status: 'available' as const, content: 'Documento de teste.' }])) };
  }
  it('neutraliza fórmulas, preserva o texto original e escapa aspas e quebras', async () => {
    const data = snapshot();
    data.works[0].settings.subject = '=HYPERLINK("arquivo")';
    data.works[0].settings.blogSubtitle = '\t+Comando';
    data.works[0].editorialSummary = ['@Uma frase.', 'A segunda; com vírgula,', 'A terceira "com aspas".'];
    const original = structuredClone(data.works);
    const result = prepareBatchExport(data, options, '2026-11-11T00:00:00Z');
    const csv = result.files.find(file => file.path === 'canva/conteudos.csv')!.content;
    expect(csv).toContain(`"'=HYPERLINK(""arquivo"")"`);
    expect(csv).toContain(`"'\t+Comando"`);
    expect(csv).toContain(`"'@Uma frase.\nA segunda; com vírgula,\nA terceira ""com aspas""."`);
    expect(data.works).toEqual(original);
    expect(result.manifest.works[0].warnings.filter(warning => warning.code === 'csv_formula_protected')).toHaveLength(3);
    const first = await createExportZip(result.files);
    const second = await createExportZip(prepareBatchExport(data, options, '2026-11-11T00:00:00Z').files);
    expect(first).toEqual(second);
  });
  it('sanitiza caminhos, evita colisões e não inclui dados alheios nem caminhos locais', () => {
    const data = snapshot();
    data.batch.filename = '/fixture-only/private/lote.csv';
    data.works.forEach(work => { work.settings.subject = '../../Ação\\mesmo título'; });
    const extra = revisedWork();
    data.works.push(extra);
    const result = prepareBatchExport(data, options, '2026-11-11T00:00:00Z');
    expect(result.manifest.batch.name).toBe('lote.csv');
    expect(JSON.stringify(result.manifest)).not.toContain('/fixture-only/');
    expect(JSON.stringify(result.manifest)).not.toContain(extra.id);
    expect(result.files.every(file => !file.path.includes('..') && !file.path.includes('\\') && !file.path.startsWith('/'))).toBe(true);
    expect(result.manifest.works.map(work => work.order)).toEqual([1, 2]);
    expect(result.manifest.works[0].article.path).not.toBe(result.manifest.works[1].article.path);
    expect(() => exportFilename(1, 'Título', '../arquivo')).toThrow();
    expect(() => createExportZip([{ path: '../../arquivo', content: 'x' }])).toThrow();
  });
  it('rejeita lote vazio, excesso de conteúdo e excesso de arquivos', () => {
    const data = snapshot();
    expect(() => prepareBatchExport({ ...data, batch: { ...data.batch, count: 0, workIds: [] } }, options, '2026-11-11T00:00:00Z')).toThrow('1 a 30');
    data.works[0].revision!.result!.article.markdown = 'x'.repeat(maxExportContentBytes + 1);
    expect(() => prepareBatchExport(data, options, '2026-11-11T00:00:00Z')).toThrow('limite de tamanho');
    expect(() => createExportZip(Array.from({ length: 97 }, () => ({ path: 'artigos/', content: '' })))).toThrow();
  });
});
