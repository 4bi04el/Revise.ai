// @vitest-environment node
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../server/app';
import { WorkStore } from '../server/store';
import { WorkService } from '../server/works';
import { GenerationError, SimulatedExecutor, type Article } from '../server/codex/executor';
import type { WritingSettings } from '../shared/contracts';
import { initialBatchSettings } from '../shared/batch';
import { batchProgress, type BatchLevel } from '../shared/batch-queue';
import type { ComparisonInput } from '../shared/critical';
import type { RevisionInput, RevisionResult } from '../shared/revision';
import type { InstagramDraft, InstagramInput } from '../shared/instagram';
import { criticalReport, completedWork } from './helpers/critical-fixtures';
import { revisionResult } from './helpers/revision-fixtures';
import { instagramDraft } from './helpers/instagram-fixtures';
import { formatInstagramCaption } from '../shared/instagram';
import { inject } from './helpers/http';

const article: Article = { title: 'Artigo', markdown: '## Desenvolvimento\n\nUm argumento completo com conteúdo suficiente para conferir o fluxo editorial.' };
type Output = Article | string | RevisionResult | InstagramDraft;
class Controlled extends SimulatedExecutor {
  calls: { kind: string; input: unknown; signal: AbortSignal; finish: (value?: Output) => void; fail: (error: Error) => void }[] = [];
  active = 0;
  maximum = 0;
  private call(kind: string, input: unknown, signal: AbortSignal, result: Output) {
    this.active++;
    this.maximum = Math.max(this.maximum, this.active);
    return new Promise<Output>((resolve, reject) => {
      this.calls.push({ kind, input: structuredClone(input), signal, finish: value => resolve(value ?? structuredClone(result)), fail: reject });
      signal.addEventListener('abort', () => reject(new GenerationError('cancelled')), { once: true });
    }).finally(() => { this.active--; });
  }
  override generate(input: WritingSettings, signal: AbortSignal) { return this.call('generate', input, signal, article) as Promise<Article>; }
  override compare(input: ComparisonInput, signal: AbortSignal) { return this.call('comparison', input, signal, criticalReport) as Promise<string>; }
  override revise(input: RevisionInput, signal: AbortSignal) { return this.call('revision', input, signal, revisionResult) as Promise<RevisionResult>; }
  override caption(input: InstagramInput, signal: AbortSignal) { return this.call('instagram', input, signal, instagramDraft) as Promise<InstagramDraft>; }
}
const resources: { root: string; service?: WorkService }[] = [];
afterEach(async () => {
  for (const resource of resources.splice(0)) {
    await resource.service?.close();
    await rm(resource.root, { recursive: true, force: true });
  }
});
const wait = async (check: () => unknown) => { await vi.waitFor(check, { timeout: 3000 }); };
async function setup() {
  await mkdir('data', { recursive: true });
  const root = await mkdtemp(resolve('data/queue-test-'));
  const resource: typeof resources[number] = { root };
  resources.push(resource);
  const executor = new Controlled();
  const store = await WorkStore.open(root);
  const service = await WorkService.open(store, executor);
  resource.service = service;
  const imported = await service.importBatch({
    filename: 'lote.csv', csv: 'titulo_blog,subtitulo_blog\nPrimeiro,Um subtítulo\nSegundo,Outro subtítulo', settings: initialBatchSettings,
  });
  const restart = async () => {
    await resource.service?.close();
    const executor = new Controlled();
    const store = await WorkStore.open(root);
    const service = await WorkService.open(store, executor);
    resource.service = service;
    return { store, service, executor };
  };
  const start = async (level: BatchLevel = 'ab', resume = false, retryUncertain = false) => {
    const plan = service.batchQueue.plan(imported.batch.id, level);
    return service.batchQueue.start(imported.batch.id, { level, planId: plan.id, confirmed: true, retryUncertain }, resume);
  };
  return { root, service, store, executor, ...imported, start, restart };
}

describe('Marco 5.1 — fila sequencial e autorização', () => {
  it('importa e planeja sem chamar IA e exige confirmação válida e modo confirmado', async () => {
    const { service, executor, batch } = await setup();
    const app = createApp(false, service);
    expect((await inject(app, 'GET', '/api/batches')).body[0].state).toBe('waiting');
    const plan = await inject(app, 'POST', `/api/batches/${batch.id}/plan`, { level: 'ab' });
    expect(plan.body).toMatchObject({ workCount: 2, maxCalls: 4, uncertainSteps: [] });
    expect((await inject(app, 'POST', `/api/batches/${batch.id}/start`, { level: 'ab' })).status).toBe(400);
    expect((await inject(app, 'POST', `/api/batches/${batch.id}/start`, { confirmed: true, level: 'ab', planId: 'x', retryUncertain: false })).status).toBe(409);
    expect(executor.calls).toHaveLength(0);
    expect(service.batchQueue.get(batch.id).state).toBe('waiting');
    const authorization = { level: 'ab', planId: plan.body.id, confirmed: true, retryUncertain: false };
    expect((await inject(app, 'POST', `/api/batches/${batch.id}/start`, authorization, { 'x-revise-executor': 'codex' })).status).toBe(409);
    expect((await inject(app, 'POST', `/api/batches/${batch.id}/start`, authorization)).status).toBe(200);
    expect((await inject(app, 'POST', `/api/batches/${batch.id}/start`, authorization)).status).toBe(200);
    await wait(() => expect(executor.calls).toHaveLength(1));
    expect((await inject(app, 'POST', `/api/batches/${batch.id}/cancel`, { confirmed: true })).status).toBe(200);
    await wait(() => expect(service.batchQueue.get(batch.id).state).toBe('cancelled'));
  });

  it.each([['ab', 4], ['comparison', 6], ['revision', 8], ['complete', 10]] as const)('executa o nível %s com %i chamadas, em ordem e com A/B independentes', async (level, count) => {
    const { service, executor, batch, works, start, root } = await setup();
    await service.saveEditorialSummary(works[0].id, { summary: ['Uma frase.', 'Outra frase.', 'Uma conclusão.'] });
    const originals = works.map(work => work.settings);
    await start(level);
    const expected = level === 'ab' ? ['generate', 'generate'] : level === 'comparison' ? ['generate', 'generate', 'comparison'] : level === 'revision' ? ['generate', 'generate', 'comparison', 'revision'] : ['generate', 'generate', 'comparison', 'revision', 'instagram'];
    for (let index = 0; index < count; index++) {
      await wait(() => expect(executor.calls).toHaveLength(index + 1));
      expect(executor.calls[index].kind).toBe(expected[index % expected.length]);
      const persisted = JSON.parse(await readFile(join(root, 'works.json'), 'utf8'));
      expect(persisted.batches[0].queue.current).toBeDefined();
      const snapshotProgress = batchProgress(batch.workIds, service.list(), level);
      expect(snapshotProgress.completed).toHaveLength(index);
      executor.calls[index].finish();
    }
    await wait(() => expect(service.batchQueue.get(batch.id).state).toBe('success'));
    expect(executor.maximum).toBe(1);
    expect(service.batchQueue.get(batch.id).queue!.completed).toHaveLength(count);
    expect(executor.calls[0].input).toEqual(originals[0]);
    expect(executor.calls[1].input).toEqual(originals[0]);
    expect(JSON.stringify(executor.calls[1].input)).not.toContain(article.markdown);
    expect(service.get(works[0].id).editorialSummary).toEqual(['Uma frase.', 'Outra frase.', 'Uma conclusão.']);
    expect(await readFile(join(root, 'assuntos', works[0].id + '.md'), 'utf8')).toContain('Concluído');
  });

  it('persiste A antes da pausa, não aborta a chamada e retoma em B sem repetir A', async () => {
    const { service, executor, batch, works, start } = await setup();
    await start();
    await wait(() => expect(executor.calls).toHaveLength(1));
    await service.batchQueue.pause(batch.id);
    expect(service.batchQueue.get(batch.id).state).toBe('pausing');
    expect(executor.calls[0].signal.aborted).toBe(false);
    executor.calls[0].finish();
    await wait(() => expect(service.batchQueue.get(batch.id).state).toBe('paused'));
    expect(service.get(works[0].id).state).toBe('waiting');
    expect(service.get(works[0].id).versions).toHaveLength(1);
    expect(executor.calls).toHaveLength(1);
    const plan = service.batchQueue.plan(batch.id, 'ab');
    expect(plan.maxCalls).toBe(3);
    expect(plan.uncertainSteps).toEqual([]);
    await start('ab', true);
    for (let index = 1; index < 4; index++) {
      await wait(() => expect(executor.calls).toHaveLength(index + 1));
      executor.calls[index].finish();
    }
    await wait(() => expect(service.batchQueue.get(batch.id).state).toBe('success'));
    expect(service.batchQueue.get(batch.id).queue!.pausedAt).toBeDefined();
    expect(service.batchQueue.get(batch.id).queue!.resumedAt).toBeDefined();
  });

  it('deduplica início e impede dois lotes, chamada individual e exclusão de qualquer integrante', async () => {
    const { service, store, executor, batch, works } = await setup();
    const plan = service.batchQueue.plan(batch.id, 'ab');
    const input = { level: 'ab', planId: plan.id, confirmed: true, retryUncertain: false };
    await Promise.all(Array.from({ length: 5 }, () => service.batchQueue.start(batch.id, input, false)));
    await wait(() => expect(executor.calls).toHaveLength(1));
    const other = await service.importBatch({ filename: 'outro.csv', csv: 'titulo_blog,subtitulo_blog\nOutro,Texto', settings: initialBatchSettings });
    const otherPlan = service.batchQueue.plan(other.batch.id, 'ab');
    await expect(service.batchQueue.start(other.batch.id, { ...input, planId: otherPlan.id }, false)).rejects.toMatchObject({ status: 409 });
    await expect(service.create({ ...initialBatchSettings, subject: 'Individual' })).rejects.toMatchObject({ status: 409 });
    const independent = completedWork();
    await store.update(works => [...works, independent]);
    await expect(service.compare(independent.id)).rejects.toMatchObject({ status: 409 });
    await expect(service.deleteWork(works[1].id)).rejects.toMatchObject({ status: 409 });
    await expect(service.cancel(works[0].id)).rejects.toMatchObject({ status: 409 });
    expect(executor.maximum).toBe(1);
  });

  it('bloqueia início do lote durante uma execução individual', async () => {
    const { service, executor, batch } = await setup();
    const plan = service.batchQueue.plan(batch.id, 'ab');
    await service.create({ ...initialBatchSettings, subject: 'Individual' });
    await wait(() => expect(executor.calls).toHaveLength(1));
    await expect(service.batchQueue.start(batch.id, { level: 'ab', planId: plan.id, confirmed: true, retryUncertain: false }, false)).rejects.toMatchObject({ status: 409 });
  });

  it.each(['auth', 'quota', 'network', 'incomplete'] as const)('interrompe em %s e exige nova autorização para a tentativa incerta', async code => {
    const { service, executor, batch, start } = await setup();
    await start();
    await wait(() => expect(executor.calls).toHaveLength(1));
    await service.batchQueue.pause(batch.id);
    if (code === 'incomplete') executor.calls[0].finish({ title: '', markdown: '' });
    else executor.calls[0].fail(new GenerationError(code));
    await wait(() => expect(service.batchQueue.get(batch.id).state).toBe('error'));
    expect(executor.calls).toHaveLength(1);
    expect(service.batchQueue.get(batch.id).queue!.uncertain?.stage).toBe('a');
    await expect(start('ab', true)).rejects.toMatchObject({ status: 409 });
    await start('ab', true, true);
    await wait(() => expect(executor.calls).toHaveLength(2));
    expect(executor.calls[1].kind).toBe('generate');
  });

  it('cancela com confirmação, preserva A e mantém os documentos do lote', async () => {
    const { service, executor, batch, works, start, root } = await setup();
    await start('complete');
    await wait(() => expect(executor.calls).toHaveLength(1));
    executor.calls[0].finish();
    await wait(() => expect(executor.calls).toHaveLength(2));
    await expect(service.batchQueue.cancel(batch.id, {})).rejects.toMatchObject({ status: 400 });
    await service.batchQueue.cancel(batch.id, { confirmed: true });
    expect(executor.calls[1].signal.aborted).toBe(true);
    await wait(() => expect(service.batchQueue.get(batch.id).state).toBe('cancelled'));
    expect(service.get(works[0].id).versions).toHaveLength(1);
    expect(service.get(works[1].id).state).toBe('waiting');
    expect(await readFile(join(root, 'assuntos', works[0].id + '.md'), 'utf8')).toContain(works[0].id);
    expect(executor.calls).toHaveLength(2);
  });

  it('cancela antes da primeira chamada e reinicia uma fila ainda não executada sem consumo', async () => {
    const { service, executor, batch, start, restart } = await setup();
    await start();
    await service.batchQueue.cancel(batch.id, { confirmed: true });
    expect(service.batchQueue.get(batch.id).state).toBe('cancelled');
    expect(executor.calls).toHaveLength(0);
    await start('ab', true);
    const next = await restart();
    expect(executor.calls).toHaveLength(0);
    expect(next.executor.calls).toHaveLength(0);
    expect(next.service.batchQueue.get(batch.id).state).toBe('interrupted');
    expect(next.service.batchQueue.plan(batch.id, 'ab')).toMatchObject({ maxCalls: 4, uncertainSteps: [] });
  });

  it('para na comparação falha e reaproveita A/B na nova tentativa autorizada', async () => {
    const { service, executor, batch, works, start } = await setup();
    await start('complete');
    for (let index = 0; index < 2; index++) {
      await wait(() => expect(executor.calls).toHaveLength(index + 1));
      executor.calls[index].finish();
    }
    await wait(() => expect(executor.calls).toHaveLength(3));
    const versions = service.get(works[0].id).versions;
    executor.calls[2].fail(new GenerationError('network'));
    await wait(() => expect(service.batchQueue.get(batch.id).state).toBe('error'));
    expect(service.batchQueue.plan(batch.id, 'complete')).toMatchObject({
      maxCalls: 8, uncertainSteps: [{ workId: works[0].id, stage: 'comparison' }],
    });
    await start('complete', true, true);
    await wait(() => expect(executor.calls).toHaveLength(4));
    expect(executor.calls[3].kind).toBe('comparison');
    expect(service.get(works[0].id).versions).toEqual(versions);
  });

  it('recupera interrupção sem executar chamadas e só repete B após decisão explícita', async () => {
    const { service, executor, batch, works, start, restart } = await setup();
    await start();
    await wait(() => expect(executor.calls).toHaveLength(1));
    executor.calls[0].finish();
    await wait(() => expect(executor.calls).toHaveLength(2));
    const next = await restart();
    expect(next.executor.calls).toHaveLength(0);
    expect(next.service.batchQueue.get(batch.id).state).toBe('interrupted');
    expect(next.service.get(works[0].id).versions).toHaveLength(1);
    const plan = next.service.batchQueue.plan(batch.id, 'ab');
    expect(plan.maxCalls).toBe(3);
    expect(plan.uncertainSteps).toEqual([{ workId: works[0].id, stage: 'b' }]);
    await expect(next.service.batchQueue.start(batch.id, { level: 'ab', planId: plan.id, confirmed: true, retryUncertain: false }, true)).rejects.toMatchObject({ status: 409 });
    await next.service.batchQueue.start(batch.id, { level: 'ab', planId: plan.id, confirmed: true, retryUncertain: true }, true);
    await wait(() => expect(next.executor.calls).toHaveLength(1));
    expect(next.service.get(works[0].id).stage).toBe('b');
  });

  it('reaproveita resultados e rejeita uma confirmação cujo plano mudou', async () => {
    const { service, store, executor, batch, works, start } = await setup();
    const seeded = completedWork();
    await store.update(entries => entries.map(work => work.id === works[0].id ? { ...seeded, id: work.id, batchId: batch.id, settings: work.settings } : work));
    const plan = service.batchQueue.plan(batch.id, 'ab');
    expect(plan.maxCalls).toBe(2);
    await service.saveEditorialSummary(works[1].id, { summary: ['Uma.', 'Duas.', 'Três.'] });
    await expect(service.batchQueue.start(batch.id, { level: 'ab', planId: plan.id, confirmed: true, retryUncertain: false }, false)).rejects.toMatchObject({ status: 409 });
    await start();
    for (let index = 0; index < 2; index++) {
      await wait(() => expect(executor.calls).toHaveLength(index + 1));
      expect(executor.calls[index].input).toEqual(works[1].settings);
      executor.calls[index].finish();
    }
    await wait(() => expect(service.batchQueue.get(batch.id).state).toBe('success'));
    expect(service.get(works[0].id).versions).toEqual(seeded.versions);
  });

  it('reutiliza análise, C e legenda concluídas e contabiliza somente as etapas restantes', async () => {
    const { service, store, executor, batch, works, start } = await setup();
    await store.update(entries => entries.map(work => {
      if (work.id !== works[0].id) return work;
      return {
        ...work, state: 'success', stage: 'done', versions: completedWork().versions,
        analysis: { state: 'success', report: criticalReport, createdAt: work.createdAt, updatedAt: work.updatedAt, mode: 'simulated', promptVersion: 'comparador-pt-BR-v3' },
        revision: { state: 'success', result: revisionResult, createdAt: work.createdAt, updatedAt: work.updatedAt, mode: 'simulated', promptVersion: 'revisor-pt-BR-v2' },
        instagram: { state: 'success', content: formatInstagramCaption(instagramDraft), workId: work.id, createdAt: work.createdAt, updatedAt: work.updatedAt, mode: 'simulated', promptVersion: 'instagram-pt-BR-v1' },
      };
    }));
    const before = service.get(works[0].id);
    expect(service.batchQueue.plan(batch.id, 'complete').maxCalls).toBe(5);
    await start('complete');
    for (let index = 0; index < 5; index++) {
      await wait(() => expect(executor.calls).toHaveLength(index + 1));
      executor.calls[index].finish();
    }
    await wait(() => expect(service.batchQueue.get(batch.id).state).toBe('success'));
    expect(service.get(works[0].id)).toEqual(before);
  });

  it('reconhece resultado já persistido em uma interrupção e coordena exclusão no lote pausado', async () => {
    const { service, store, executor, batch, works, start, restart } = await setup();
    await start();
    await wait(() => expect(executor.calls).toHaveLength(1));
    await service.batchQueue.pause(batch.id);
    executor.calls[0].finish();
    await wait(() => expect(service.batchQueue.get(batch.id).state).toBe('paused'));
    await service.deleteWork(works[1].id);
    expect(store.listBatches()[0].count).toBe(1);
    await store.updateState(snapshot => ({
      ...snapshot, batches: snapshot.batches.map(item => ({
        ...item, state: 'running', queue: { ...item.queue!, current: { workId: works[0].id, stage: 'a' } },
      })),
    }));
    const next = await restart();
    expect(next.executor.calls).toHaveLength(0);
    const plan = next.service.batchQueue.plan(batch.id, 'ab');
    expect(plan).toMatchObject({ workCount: 1, maxCalls: 1, uncertainSteps: [] });
    await next.service.batchQueue.start(batch.id, { level: 'ab', planId: plan.id, confirmed: true, retryUncertain: false }, true);
    await wait(() => expect(next.executor.calls).toHaveLength(1));
    next.executor.calls[0].finish();
    await wait(() => expect(next.service.batchQueue.get(batch.id).state).toBe('success'));
  });

  it('interrompe em falha local de persistência e preserva o resultado já salvo', async () => {
    const { service, store, executor, batch, works, start, restart } = await setup();
    await start();
    await wait(() => expect(executor.calls).toHaveLength(1));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(store, 'updateState').mockRejectedValueOnce(new Error('Falha local de teste'));
    executor.calls[0].finish();
    await wait(() => expect(service.batchQueue.get(batch.id).state).toBe('interrupted'));
    expect(service.get(works[0].id).versions).toHaveLength(1);
    expect(executor.calls).toHaveLength(1);
    expect(service.batchQueue.get(batch.id).queue!.error).toContain('Reinicie o servidor');
    const next = await restart();
    expect(next.executor.calls).toHaveLength(0);
    expect(next.service.batchQueue.plan(batch.id, 'ab')).toMatchObject({ maxCalls: 3, uncertainSteps: [] });
  });
});
