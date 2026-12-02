// @vitest-environment node
import { mkdir, mkdtemp, readFile, readdir, rename, rm, rmdir, symlink, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../server/app';
import { SimulatedExecutor } from '../server/codex/executor';
import { WorkStore } from '../server/store';
import { WorkService } from '../server/works';
import { initialBatchSettings } from '../shared/batch';
import { formatInstagramCaption } from '../shared/instagram';
import type { WorkEntry } from '../shared/contracts';
import { inject } from './helpers/http';
import { comparedWork } from './helpers/revision-fixtures';
import { instagramDraft, revisedWork } from './helpers/instagram-fixtures';

const summary = ['A primeira frase.', 'A segunda frase.', 'A terceira frase.'];
const resources: { root: string; service?: WorkService }[] = [];
const batchInput = {
  filename: 'assuntos.csv', settings: initialBatchSettings,
  csv: 'titulo_blog,subtitulo_blog\n"Assunto, original","Subtítulo\nem duas linhas"\nSegundo,Outro subtítulo',
};

afterEach(async () => {
  for (const { root, service } of resources.splice(0)) {
    await service?.close();
    await rm(root, { recursive: true, force: true });
  }
});

async function setup(legacy: WorkEntry[] = [], delay = 20) {
  await mkdir('data', { recursive: true });
  const root = await mkdtemp(resolve('data/subject-test-'));
  const json = join(root, 'works.json');
  const directory = join(root, 'assuntos');
  const subject = (id: string) => join(directory, `${id}.md`);
  const resource: typeof resources[number] = { root };
  resources.push(resource);
  if (legacy.length) await writeFile(json, JSON.stringify(legacy));
  const executor = new SimulatedExecutor(delay);
  const start = async () => {
    const store = await WorkStore.open(root);
    const service = await WorkService.open(store, executor);
    resource.service = service;
    return { store, service, app: createApp(false, service) };
  };
  const restart = async () => {
    await resource.service?.close();
    resource.service = undefined;
    return start();
  };
  return { ...await start(), json, directory, subject, restart, executor };
}

describe('Biblioteca editorial', () => {
  it('cria o arquivo do cadastro individual com ID seguro e resumo pendente', async () => {
    const { app, service, subject, directory } = await setup();
    const subjectText = '../../Nome com ~~~ e <script>';
    const response = await inject(app, 'POST', '/api/works', { ...initialBatchSettings, subject: subjectText });
    expect(response.status).toBe(201);
    const { id } = response.body;
    expect(await readdir(directory)).toEqual([`${id}.md`]);
    const markdown = await readFile(subject(id), 'utf8');
    expect(markdown).toContain(`**ID permanente** \`${id}\``);
    expect(markdown).toContain(`~~~~text\n${subjectText}\n~~~~`);
    expect(markdown).toContain('## Subtítulo original\n\nNão informado.');
    expect(markdown).toContain('## Resumo editorial\n\nPendente.');
    await vi.waitFor(() => expect(service.get(id).state).toBe('success'));
    expect(await readFile(subject(id), 'utf8')).toContain('**Status do assunto** Concluído');
    expect(await readdir(directory)).toEqual([`${id}.md`]);
  });

  it('registra títulos e subtítulos originais do CSV, sem chamar o executor', async () => {
    const { service, subject, directory, restart, executor } = await setup();
    const generate = vi.spyOn(executor, 'generate');
    const { works } = await service.importBatch(batchInput);
    expect(await readFile(subject(works[0].id), 'utf8')).toContain('~~~text\nAssunto, original\n~~~');
    expect(await readFile(subject(works[0].id), 'utf8')).toContain('~~~text\nSubtítulo\nem duas linhas\n~~~');
    expect(await readFile(subject(works[0].id), 'utf8')).toContain('**Status do assunto** Aguardando');
    await restart();
    expect((await readdir(directory)).sort()).toEqual(works.map(work => `${work.id}.md`).sort());
    expect(generate).not.toHaveBeenCalled();
  });

  it('abre trabalho legado, grava e edita três frases e aceita limpar o resumo', async () => {
    const legacy = revisedWork();
    const { app, subject, restart } = await setup([legacy]);
    const url = `/api/works/${legacy.id}/editorial-summary`;
    expect(await readFile(subject(legacy.id), 'utf8')).toContain('Pendente.');
    const invalid = await inject(app, 'PUT', url, { summary: ['Uma frase.', '', ''] });
    expect(invalid.status).toBe(400);
    expect((await inject(app, 'PUT', url, { summary: ['Uma\nfrase.', 'Duas.', 'Três.'] })).status).toBe(400);
    const saved = await inject(app, 'PUT', url, { summary: ['  ' + summary[0], summary[1], summary[2]] });
    expect(saved.body.editorialSummary).toEqual(summary);
    expect(saved.body.versions).toEqual(legacy.versions);
    expect(saved.body.revision).toEqual(legacy.revision);
    expect(await readFile(subject(legacy.id), 'utf8')).toContain(summary.join('\n'));
    const edited = ['Primeira revisada.', summary[1], summary[2]];
    expect((await inject(app, 'PUT', url, { summary: edited })).body.editorialSummary).toEqual(edited);
    const next = await restart();
    expect(next.service.get(legacy.id).editorialSummary).toEqual(edited);
    const markdown = await readFile(subject(legacy.id), 'utf8');
    expect(markdown).toContain(edited.join('\n'));
    expect(markdown).not.toContain(summary[0]);
    expect((await inject(next.app, 'PUT', url, { summary: ['', '', ''] })).body.editorialSummary).toBeUndefined();
    expect(await readFile(subject(legacy.id), 'utf8')).toContain('Pendente.');
  });

  it('reconstitui arquivos gerenciados após interrupção e preserva arquivo externo', async () => {
    const legacy = revisedWork();
    const { directory, subject, restart } = await setup([legacy]);
    const orphan = crypto.randomUUID();
    const external = crypto.randomUUID();
    await unlink(subject(legacy.id));
    await writeFile(subject(orphan), `<!-- reviseai-assunto: ${orphan} -->\nInterrompido\n`);
    await writeFile(subject(external), 'Backup externo');
    await restart();
    expect(await readFile(subject(legacy.id), 'utf8')).toContain(legacy.settings.subject);
    expect(await readdir(directory)).toEqual(expect.arrayContaining([`${legacy.id}.md`, `${external}.md`]));
    await expect(readFile(subject(orphan), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(subject(external), 'utf8')).toBe('Backup externo');
  });

  it('preserva o Markdown se o arquivo JSON de trabalhos estiver ausente', async () => {
    const work = revisedWork();
    const { json, subject, restart } = await setup([work]);
    const saved = json + '.teste';
    await rename(json, saved);
    try {
      await expect(restart()).rejects.toThrow('O JSON de trabalhos está ausente');
      expect(await readFile(subject(work.id), 'utf8')).toContain(work.settings.subject);
    } finally { await rename(saved, json); }
    expect((await restart()).service.get(work.id).id).toBe(work.id);
  });
});

describe('Exclusão definitiva', () => {
  it('remove o registro completo, incluindo A/B/C, análise, legenda e Markdown, e mantém o restante após reiniciar', async () => {
    const target = revisedWork();
    target.instagram = {
      state: 'success', workId: target.id, createdAt: target.createdAt, updatedAt: target.updatedAt, mode: 'simulated',
      promptVersion: 'instagram-pt-BR-v1', content: formatInstagramCaption(instagramDraft),
    };
    const other = revisedWork();
    const { app, json, subject, restart } = await setup([target, other]);
    expect((await inject(app, 'DELETE', `/api/works/${target.id}`)).body).toEqual({ id: target.id });
    expect((await inject(app, 'GET', `/api/works/${target.id}`)).status).toBe(404);
    expect((await inject(app, 'DELETE', `/api/works/${target.id}`)).status).toBe(404);
    expect(JSON.parse(await readFile(json, 'utf8'))).toEqual([expect.objectContaining(other)]);
    await expect(readFile(subject(target.id))).rejects.toMatchObject({ code: 'ENOENT' });
    const next = await restart();
    expect(next.service.list()).toEqual([expect.objectContaining(other)]);
    await expect(readFile(subject(target.id))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(subject(other.id), 'utf8')).toContain(other.id);
  });

  it('atualiza quantidade e IDs do lote e elimina o lote vazio', async () => {
    const { service, app, store, restart, subject } = await setup();
    const { batch, works } = await service.importBatch(batchInput);
    const other = await service.importBatch(batchInput);
    await inject(app, 'DELETE', `/api/works/${works[0].id}`);
    expect(store.listBatches()).toEqual([other.batch, { ...batch, count: 1, workIds: [works[1].id] }]);
    expect(service.get(works[1].id).batchId).toBe(batch.id);
    expect(await readFile(subject(works[1].id), 'utf8')).toContain('Outro subtítulo');
    expect((await inject(app, 'DELETE', `/api/works/${works[1].id}`)).status).toBe(200);
    const next = await restart();
    expect(next.store.listBatches()).toEqual([other.batch]);
    expect(next.service.list().map(work => work.id)).toEqual(other.batch.workIds);
  });

  it.each(['generation', 'comparison', 'revision', 'instagram'] as const)('bloqueia exclusão durante %s e permite após encerrar', async task => {
    const legacy = task === 'comparison'
      ? { ...comparedWork(), analysis: undefined } : task === 'revision' ? comparedWork() : revisedWork();
    const { app, service, subject } = await setup([legacy], 500);
    let id = legacy.id;
    if (task === 'generation') id = (await service.create({ ...initialBatchSettings, subject: 'Em andamento' })).id;
    else if (task === 'comparison') await service.compare(id);
    else if (task === 'revision') await service.revise(id);
    else await service.generateInstagram(id);
    const route = `/api/works/${id}`;
    expect((await inject(app, 'DELETE', route)).status).toBe(409);
    expect(await readFile(subject(id), 'utf8')).toContain(id);
    if (task === 'generation') await service.cancel(id);
    else if (task === 'comparison') await service.cancelComparison(id);
    else if (task === 'revision') await service.cancelRevision(id);
    else await service.cancelInstagram(id);
    await vi.waitFor(async () => expect((await inject(app, 'DELETE', route)).status).toBe(200));
  });

  it('restaura Markdown e referências se a substituição do JSON falhar', async () => {
    const { app, service, store, json, subject, restart } = await setup();
    const { works, batch } = await service.importBatch(batchInput);
    const id = works[0].id;
    await service.saveEditorialSummary(id, { summary });
    const before = await readFile(subject(id), 'utf8');
    const saved = json + '.teste';
    await rename(json, saved);
    await mkdir(json);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect((await inject(app, 'DELETE', `/api/works/${id}`)).status).toBe(500);
      expect(log).toHaveBeenCalledWith('Falha ao excluir trabalho no armazenamento local.');
      expect(await readFile(subject(id), 'utf8')).toBe(before);
      expect(service.get(id).editorialSummary).toEqual(summary);
      expect(store.listBatches()).toEqual([batch]);
    } finally {
      await rmdir(json);
      await rename(saved, json);
    }
    const next = await restart();
    expect(next.service.get(id).editorialSummary).toEqual(summary);
    expect(next.store.listBatches()).toEqual([batch]);
  });

  it('rejeita IDs inválidos e não segue symlinks nem apaga dados de outro trabalho', async () => {
    const target = revisedWork();
    const other = revisedWork();
    const { app, service, subject } = await setup([target, other]);
    expect((await inject(app, 'DELETE', `/api/works/${crypto.randomUUID()}`)).status).toBe(404);
    expect((await inject(app, 'DELETE', '/api/works/..%2F..%2Fworks.json')).status).toBe(400);
    expect((await inject(app, 'PUT', '/api/works/..%2Fworks.json/editorial-summary', { summary })).status).toBe(400);
    expect((await inject(app, 'DELETE', `/api/works/${target.id}`, { path: '../../works.json' })).status).toBe(400);
    expect((await inject(app, 'DELETE', `/api/works/${target.id}`, undefined, { origin: 'https://example.org' })).status).toBe(403);
    await unlink(subject(target.id));
    await symlink(subject(other.id), subject(target.id));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await inject(app, 'DELETE', `/api/works/${target.id}`)).status).toBe(500);
    expect(service.list()).toHaveLength(2);
    expect(await readFile(subject(other.id), 'utf8')).toContain(other.id);
  });
});
