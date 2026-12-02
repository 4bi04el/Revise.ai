// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { WorkStore } from '../server/store';
import { WorkService } from '../server/works';
import { GenerationError, SimulatedExecutor, type Executor, type Article } from '../server/codex/executor';
import { editorialPrompt } from '../server/codex/prompt';
import { parseSettings, type WritingSettings } from '../shared/contracts';
import { blogSettings } from '../shared/editorial';
import { createApp } from '../server/app';
import { inject } from './helpers/http';

export const settings: WritingSettings = { subject: 'Escrita', context: '', tone: 'Analítico', customTone: '', formality: 'Acessível', depth: 'Breve', audience: '', language: 'pt-BR' };
const article: Article = { title: 'Um título', markdown: '## Um texto completo\n\nUm desenvolvimento de teste com conteúdo suficiente para validar o fluxo editorial.' };
class Controlled implements Executor {
  readonly mode = 'simulated' as const;
  requests: { settings: WritingSettings; resolve: (value: Article) => void; reject: (error: Error) => void }[] = [];
  generate(input: WritingSettings, signal: AbortSignal) {
    return new Promise<Article>((resolve, reject) => {
      this.requests.push({ settings: structuredClone(input), resolve, reject });
      signal.addEventListener('abort', () => reject(new GenerationError('cancelled')), { once: true });
      if (signal.aborted) reject(new GenerationError('cancelled'));
    });
  }
}
const resources: { root: string; store: WorkStore; service?: WorkService }[] = [];
afterEach(async () => {
  for (const item of resources.splice(0)) { if (item.service) await item.service.close(); else await item.store.close(); await rm(item.root, { recursive: true, force: true }); }
});
async function setup(executor: Executor = new Controlled()) {
  await mkdir('data', { recursive: true });
  const root = await mkdtemp(path.resolve('data/test-'));
  const store = await WorkStore.open(root);
  const item = { root, store, service: await WorkService.open(store, executor) }; resources.push(item);
  return { ...item, executor: executor as Controlled };
}
const wait = async (predicate: () => boolean) => { await vi.waitFor(() => expect(predicate()).toBe(true)); };

describe('Marco 2 — orquestração e persistência sem IA', () => {
  it('valida tipos, tamanhos, enums, campos extras e comandos como dados', () => {
    for (const bad of [null, {}, { ...settings, subject: 12 }, { ...settings, subject: ' ' }, { ...settings, context: 'x'.repeat(10001) }, { ...settings, tone: 'outro' }, { ...settings, language: 'en' }, { ...settings, command: 'ls' }, { ...settings, tone: 'Personalizado' }]) expect(() => parseSettings(bad)).toThrow();
    expect(parseSettings({ ...settings, subject: '$(touch arquivo); rm -rf /' }).subject).toContain('$(touch');
  });
  it('persiste antes de executar, gera A e B sequencialmente com prompts independentes', async () => {
    const { root, store, service, executor } = await setup();
    const editorial = blogSettings('short');
    const work = await service.create({ ...settings, editorial });
    expect(work.state).toBe('queued');
    expect(JSON.parse(await readFile(path.join(root, 'works.json'), 'utf8'))[0].id).toBe(work.id);
    await wait(() => executor.requests.length === 1);
    await expect(service.create(settings)).rejects.toMatchObject({ status: 409 });
    executor.requests[0].resolve(article);
    await wait(() => executor.requests.length === 2);
    expect(store.list()[0].versions).toHaveLength(1);
    expect(JSON.parse(await readFile(path.join(root, 'works.json'), 'utf8'))[0].versions[0].id).toBe('a');
    expect(executor.requests[1].settings).toEqual(executor.requests[0].settings);
    expect(executor.requests[1].settings.editorial).toEqual(editorial);
    const prompt = editorialPrompt(executor.requests[1].settings);
    expect(prompt).toEqual(editorialPrompt({ ...settings, editorial }));
    expect(prompt).toContain('500 a 800 palavras');
    expect(prompt).toContain('registre a limitação editorial');
    expect(prompt).not.toContain(article.markdown);
    expect(prompt).not.toContain('Versão A');
    executor.requests[1].resolve({ ...article, title: 'Outro título' });
    await wait(() => service.get(work.id).state === 'success');
    expect(service.get(work.id).versions.map(v => v.id)).toEqual(['a','b']);
    expect(executor.requests).toHaveLength(2);
  });
  it.each(['auth','process','incomplete'] as const)('trata erro %s sem resultado falso ou novas tentativas', async code => {
    const { service, executor } = await setup(); const work = await service.create(settings);
    await wait(() => executor.requests.length === 1);
    executor.requests[0].reject(new GenerationError(code));
    await wait(() => service.get(work.id).state === 'error');
    expect(service.get(work.id).versions).toHaveLength(0);
    expect(executor.requests).toHaveLength(1);
  });
  it('rejeita retorno incompleto mesmo que o executor prometa sucesso', async () => {
    const { service, executor } = await setup(); const work = await service.create(settings);
    await wait(() => executor.requests.length === 1);
    executor.requests[0].resolve({ title: '', markdown: '' });
    await wait(() => service.get(work.id).state === 'error');
    expect(service.get(work.id).versions).toHaveLength(0);
  });
  it('preserva A quando B falha', async () => {
    const { service, executor } = await setup(); const work = await service.create(settings);
    await wait(() => executor.requests.length === 1); executor.requests[0].resolve(article);
    await wait(() => executor.requests.length === 2); executor.requests[1].reject(new GenerationError('auth'));
    await wait(() => service.get(work.id).state === 'error');
    expect(service.get(work.id).versions[0].markdown).toBe(article.markdown);
    expect(service.get(work.id).error).toContain('autenticado');
  });
  it('cancela a execução ativa e mantém A, sem iniciar outra chamada', async () => {
    const { service, executor } = await setup(); const work = await service.create(settings);
    await wait(() => executor.requests.length === 1); executor.requests[0].resolve(article);
    await wait(() => executor.requests.length === 2);
    await service.cancel(work.id);
    await wait(() => service.get(work.id).state === 'cancelled');
    expect(service.get(work.id).versions).toHaveLength(1);
    expect(executor.requests).toHaveLength(2);
    expect((await service.cancel(work.id)).state).toBe('cancelled');
  });
  it('cancela na fila antes de executar', async () => {
    const { service, executor } = await setup(); const work = await service.create(settings);
    await service.cancel(work.id); await new Promise(r => setTimeout(r, 10));
    expect(service.get(work.id).state).toBe('cancelled'); expect(executor.requests).toHaveLength(0);
  });
  it('recupera interrupção após reinício, sem repetir chamadas e preservando A', async () => {
    const item = await setup(); const work = await item.service.create(settings);
    await wait(() => item.executor.requests.length === 1); item.executor.requests[0].resolve(article);
    await wait(() => item.executor.requests.length === 2);
    await item.service.close();
    const reopened = await WorkStore.open(item.root); const next = new Controlled();
    const service = await WorkService.open(reopened, next);
    const tracked = resources.find(r => r.root === item.root)!; tracked.store = reopened; tracked.service = service;
    expect(service.get(work.id).state).toBe('interrupted'); expect(service.get(work.id).versions).toHaveLength(1);
    expect(next.requests).toHaveLength(0);
  });
  it('preserva trabalhos concluídos após reinício e funciona com executor simulado', async () => {
    const editorial = blogSettings('in_depth');
    const item = await setup(new SimulatedExecutor(1)); const work = await item.service.create({ ...settings, editorial });
    await wait(() => item.service.get(work.id).state === 'success'); await item.service.close();
    const reopened = await WorkStore.open(item.root); const next = new Controlled(); const service = await WorkService.open(reopened, next);
    const tracked = resources.find(r => r.root === item.root)!; tracked.store = reopened; tracked.service = service;
    expect(service.get(work.id).versions).toHaveLength(2); expect(next.requests).toHaveLength(0);
    expect(service.get(work.id).settings.editorial).toEqual(editorial);
  });
  it('serializa solicitações concorrentes e impede dois servidores no mesmo armazenamento', async () => {
    const { service, root } = await setup();
    const results = await Promise.allSettled([service.create(settings), service.create(settings)]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(service.list()).toHaveLength(1);
    await expect(WorkStore.open(root)).rejects.toThrow('Outro servidor');
  });
  it('não sobrescreve arquivo corrompido e libera o lock de inicialização', async () => {
    const item = await setup(); await item.service.close();
    await writeFile(path.join(item.root, 'works.json'), '{corrompido');
    await expect(WorkStore.open(item.root)).rejects.toThrow();
    expect(await readFile(path.join(item.root, 'works.json'), 'utf8')).toBe('{corrompido');
  });
  it('recupera lock deixado por processo inexistente', async () => {
    const item = await setup(); await item.service.close();
    await writeFile(path.join(item.root, 'server.lock'), '2147483647');
    const reopened = await WorkStore.open(item.root);
    const tracked = resources.find(r => r.root === item.root)!; tracked.store = reopened; tracked.service = undefined;
    expect(reopened.list()).toEqual([]);
  });
  it('gravações concorrentes não perdem atualizações', async () => {
    const { store, service } = await setup(); const work = await service.create(settings); await service.cancel(work.id);
    await Promise.all(Array.from({ length: 10 }, () => store.update(works => works.map(w => ({ ...w, settings: { ...w.settings, context: w.settings.context + 'x' } })))));
    expect(store.list()[0].settings.context).toBe('x'.repeat(10));
  });
});

describe('Endpoints Express com streams HTTP reais, sem portas TCP', () => {
  it('cria, lista, consulta e cancela; bloqueia execução arbitrária e path traversal', async () => {
    const { service } = await setup(); const app = createApp(false, service);
    const invalid = await inject(app, 'POST', '/api/works', { ...settings, command: 'ls' }); expect(invalid.status).toBe(400);
    const created = await inject(app, 'POST', '/api/works', settings); expect(created.status).toBe(201);
    expect(created.body.settings.editorial).toEqual(blogSettings());
    expect((await inject(app, 'GET', '/api/works')).body[0].id).toBe(created.body.id);
    expect((await inject(app, 'GET', `/api/works/${created.body.id}`)).status).toBe(200);
    expect((await inject(app, 'POST', `/api/works/${created.body.id}/cancel`, {})).body.state).toBe('cancelled');
    expect((await inject(app, 'GET', '/api/works/..%2F..%2Fetc%2Fpasswd')).status).toBe(404);
    expect((await inject(app, 'POST', '/api/generate', { command: 'ls' })).status).toBe(404);
  });
  it('bloqueia origem externa, DNS rebinding e corpos grandes', async () => {
    const { service } = await setup(); const app = createApp(false, service);
    expect((await inject(app, 'POST', '/api/works', settings, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await inject(app, 'GET', '/api/works', undefined, { host: 'evil.example:3001' })).status).toBe(403);
    expect((await inject(app, 'POST', '/api/works', settings, { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect((await inject(app, 'POST', '/api/works', { ...settings, context: 'x'.repeat(60000) })).status).toBe(413);
    expect(service.list()).toHaveLength(0);
  });
  it('recusa solicitação se o modo exibido pela interface não corresponde ao executor', async () => {
    const { service } = await setup();
    const response = await inject(createApp(false, service), 'POST', '/api/works', settings, { 'x-revise-executor': 'codex' });
    expect(response.status).toBe(409);
    expect(response.body.error).toContain('modo do servidor mudou');
    expect(service.list()).toHaveLength(0);
  });
});
