import { randomUUID } from 'node:crypto';
import { parseArticle, parseSettings, uuidV4, type WorkEntry } from '../shared/contracts.js';
import { blogSettings } from '../shared/editorial.js';
import { GenerationError, type Executor } from './codex/executor.js';
import { batchPromptVersion, promptVersion } from './codex/prompt.js';
import { WorkStore } from './store.js';
import { validateCriticalMarkdown, type ComparisonInput, type CriticalAnalysis } from '../shared/critical.js';
import { comparisonPromptVersion } from './codex/comparison-prompt.js';
import { parseRevisionResult, type RevisionInput, type RevisionTask } from '../shared/revision.js';
import { revisionPromptVersion } from './codex/revision-prompt.js';
import { formatInstagramCaption, type InstagramInput, type InstagramTask } from '../shared/instagram.js';
import { articleSubtitle, instagramPromptVersion } from './codex/instagram-prompt.js';
import { parseBatchImport, type Batch } from '../shared/batch.js';
import { csvFileError, validateBatchRows } from '../shared/batch-csv.js';
import { readCsvRows } from './csv.js';
import { parseEditorialSummary, workHasActiveTask } from '../shared/subject.js';
import { BatchQueueService } from './batch-queue.js';
import { activeBatchStates, type BatchStep } from '../shared/batch-queue.js';
import { parseBatchExportOptions } from '../shared/batch-export.js';
import { prepareBatchExport } from './batch-export.js';
import { createExportZip, ExportError } from './export-zip.js';

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export class WorkService {
  private operations: Promise<unknown> = Promise.resolve();
  private active?: { id: string; kind: 'generation' | 'comparison' | 'revision' | 'instagram' | 'radar'; batchId?: string; controller: AbortController; task?: Promise<void> };
  private stopping = false;
  private exporting = false;
  readonly batchQueue: BatchQueueService;
  private constructor(private readonly store: WorkStore, public readonly executor: Executor) {
    this.batchQueue = new BatchQueueService(store, {
      serial: action => this.serial(action), busy: () => !!this.active, stopping: () => this.stopping, mode: executor.mode,
      prepare: (work, step) => this.prepareBatchStep(work, step),
      execute: step => this.executeBatchStep(step),
      abort: id => { if (this.active?.id === id && this.active.batchId) this.active.controller.abort(); },
      fatal: () => { this.stopping = true; },
    });
  }
  static async open(store: WorkStore, executor: Executor) {
    const service = new WorkService(store, executor);
    await store.update(works => works.map(w => {
      const now = new Date().toISOString();
      if (w.instagram?.state === 'queued' || w.instagram?.state === 'processing') {
        return { ...w, updatedAt: now, instagram: { ...w.instagram, state: 'cancelled', updatedAt: now, error: 'Geração de legenda interrompida pelo encerramento do servidor.' } };
      }
      if (w.revision && ['queued','processing'].includes(w.revision.state)) return { ...w, updatedAt: now, revision: { ...w.revision, state: 'cancelled', updatedAt: now, error: 'Revisão interrompida pelo encerramento do servidor. Nenhuma chamada será reiniciada automaticamente.' } };
      if (w.analysis && ['queued','processing'].includes(w.analysis.state)) return { ...w, updatedAt: now, analysis: { ...w.analysis, state: 'cancelled', updatedAt: now, error: 'Comparação interrompida pelo encerramento do servidor. Nenhuma chamada será reiniciada automaticamente.' } };
      return ['queued','processing'].includes(w.state) ? { ...w, state: 'interrupted', updatedAt: now, error: 'Servidor interrompido. As versões salvas foram preservadas; nenhuma chamada será reiniciada automaticamente.' } : w;
    }));
    await service.batchQueue.recover();
    return service;
  }
  private serial<T>(action: () => Promise<T>): Promise<T> {
    const task = this.operations.then(action);
    this.operations = task.catch(() => {});
    return task;
  }
  list() { return this.store.list(); }
  get(id: string) {
    const work = this.list().find(w => w.id === id);
    if (!work) throw new HttpError(404, 'Trabalho não encontrado.');
    return work;
  }
  private prepareExport(id: string, input: unknown) {
    let options: ReturnType<typeof parseBatchExportOptions>;
    try { options = parseBatchExportOptions(input); }
    catch (error) { throw new HttpError(400, (error as Error).message); }
    return this.serial(async () => {
      const batch = this.batchQueue.get(id);
      const allWorks = this.store.list();
      const byId = new Map(allWorks.map(work => [work.id, work]));
      const works = batch.workIds.map(id => byId.get(id)!);
      const subjects = new Map<string, Awaited<ReturnType<WorkStore['readSubjectForExport']>>>();
      for (const work of works) subjects.set(work.id, await this.store.readSubjectForExport(work));
      return prepareBatchExport({ batch, works, subjects }, options, new Date().toISOString());
    });
  }
  async previewExport(id: string, input: unknown) { return (await this.prepareExport(id, input)).preview; }
  async exportBatch(id: string, input: unknown) {
    if (this.exporting) throw new HttpError(409, 'Há uma exportação em andamento. Aguarde a conclusão.');
    this.exporting = true;
    try {
      const prepared = await this.prepareExport(id, input);
      let buffer: Buffer;
      try { buffer = await createExportZip(prepared.files); }
      catch (error) {
        if (error instanceof ExportError) throw error;
        throw new HttpError(503, 'Não foi possível montar o ZIP local. Confira o Python 3 e tente novamente.');
      }
      return { buffer, filename: `reviseai-lote-${id}.zip` };
    } finally { this.exporting = false; }
  }
  saveEditorialSummary(id: string, input: unknown) {
    return this.serial(async () => {
      if (this.stopping) throw new HttpError(503, 'Servidor encerrando.');
      if (!uuidV4.test(id)) throw new HttpError(400, 'Identificador de trabalho inválido.');
      this.get(id);
      if (!input || typeof input !== 'object' || Object.keys(input).length !== 1 || !Object.hasOwn(input, 'summary')) {
        throw new HttpError(400, 'Envie as três frases do resumo editorial.');
      }
      let summary: ReturnType<typeof parseEditorialSummary>;
      try { summary = parseEditorialSummary((input as { summary: unknown }).summary); }
      catch (error) { throw new HttpError(400, (error as Error).message); }
      await this.change(id, work => ({ ...work, editorialSummary: summary }));
      return this.get(id);
    });
  }
  deleteWork(id: string) {
    return this.serial(async () => {
      if (this.stopping) throw new HttpError(503, 'Servidor encerrando.');
      if (!uuidV4.test(id)) throw new HttpError(400, 'Identificador de trabalho inválido.');
      const work = this.get(id);
      if (work.batchId && this.store.listBatches().some(batch => batch.id === work.batchId && activeBatchStates.includes(batch.state))) {
        throw new HttpError(409, 'Pause ou cancele o lote antes de excluir seus trabalhos.');
      }
      if (this.active?.id === id || workHasActiveTask(work)) {
        throw new HttpError(409, 'Cancele o processamento deste trabalho e aguarde o encerramento antes de excluir.');
      }
      try { await this.store.removeWork(id); }
      catch {
        console.error('Falha ao excluir trabalho no armazenamento local.');
        throw new HttpError(500, 'Não foi possível concluir a exclusão. Confira o histórico antes de tentar novamente.');
      }
      return { id };
    });
  }
  runRadar(id: string, run: (signal: AbortSignal) => Promise<void>, prepare: () => Promise<void>) {
    return this.serial(async () => {
      if (this.stopping || this.active || this.batchQueue.busy) throw new HttpError(409, 'Há um processamento ativo. Aguarde ou cancele antes de usar IA.');
      const active = {id, kind:'radar' as const, controller:new AbortController(), task:undefined as Promise<void>|undefined};
      this.active=active;
      try { await prepare(); } catch(error) { this.active=undefined; throw error; }
      active.task=new Promise<void>(resolve=>setTimeout(resolve,0)).then(()=>run(active.controller.signal)).finally(()=>{if(this.active===active)this.active=undefined;});
      // Consumers persist their own errors; always observe rejected shutdown tasks.
      void active.task.catch(()=>{});
    });
  }
  cancelRadar(id:string) { if(this.active?.kind==='radar' && this.active.id===id)this.active.controller.abort(); }
  async radarIdle() { if(this.active?.kind==='radar')await this.active.task; }
  createRadarDraft(id:string,input:unknown,summary:unknown) {
    const settings=parseSettings(input);const editorialSummary=parseEditorialSummary(summary);
    return this.serial(async()=>{ const previous=this.list().find(w=>w.id===id);if(previous)return previous;
      const now=new Date().toISOString();const work:WorkEntry={id,settings,editorialSummary,createdAt:now,updatedAt:now,mode:this.executor.mode,state:'draft',stage:'queued',versions:[],promptVersion:batchPromptVersion};
      await this.store.update(works=>[work,...works]);return work;
    });
  }
  startRadarDraft(id:string,preset:unknown) {
    if(!['short','standard','in_depth'].includes(String(preset)))throw new HttpError(400,'Extensão inválida.');
    return this.serial(async()=>{const work=this.get(id);if(work.state!=='draft')throw new HttpError(409,'O trabalho já foi iniciado.');
      if(this.stopping||this.active||this.batchQueue.busy)throw new HttpError(409,'Há um processamento ativo.');
      await this.change(id,w=>({...w,state:'queued',settings:{...w.settings,editorial:blogSettings(preset as 'standard')}}));
      const active={id,kind:'generation' as const,controller:new AbortController(),task:undefined as Promise<void>|undefined};this.active=active;
      active.task=new Promise<void>(resolve=>setTimeout(resolve,0)).then(()=>this.run(active));return this.get(id);
    });
  }
  create(input: unknown) {
    let settings: ReturnType<typeof parseSettings>;
    try { settings = parseSettings(input); } catch (error) { throw new HttpError(400, (error as Error).message); }
    if (settings.blogSubtitle !== undefined) throw new HttpError(400, 'Campo não permitido.');
    settings = { ...settings, editorial: settings.editorial ?? blogSettings() };
    return this.serial(async () => {
      if (this.stopping) throw new HttpError(503, 'Servidor encerrando.');
      if (this.active || this.batchQueue.busy) throw new HttpError(409, 'Há um trabalho ativo. Aguarde ou cancele antes de solicitar outro.');
      const now = new Date().toISOString();
      const work: WorkEntry = { id: randomUUID(), createdAt: now, updatedAt: now, mode: this.executor.mode, settings, state: 'queued', stage: 'queued', versions: [], promptVersion };
      await this.store.update(works => [work, ...works]);
      const active = { id: work.id, kind: 'generation' as const, controller: new AbortController(), task: undefined as Promise<void> | undefined };
      this.active = active;
      // Defer work until creation has been durably acknowledged.
      active.task = new Promise<void>(resolve => setTimeout(resolve, 0)).then(() => this.run(active));
      return work;
    });
  }
  async importBatch(input: unknown) {
    let request: ReturnType<typeof parseBatchImport>;
    try { request = parseBatchImport(input); } catch (error) { throw new HttpError(400, (error as Error).message); }
    const preview = validateBatchRows(await this.previewBatch(request.csv));
    const invalid = preview.records.filter(record => record.errors.length);
    if (preview.errors.length || invalid.length) {
      const issues = invalid.map(record => `Registro ${record.number}: ${record.errors.join(' ')}`);
      throw new HttpError(400, [...preview.errors, ...issues].join(' '));
    }
    return this.serial(async () => {
      if (this.stopping) throw new HttpError(503, 'Servidor encerrando.');
      const { filename, settings } = request;
      const id = randomUUID();
      const now = new Date().toISOString();
      const works: WorkEntry[] = preview.records.map(({ title, subtitle }) => ({
        id: randomUUID(), batchId: id, createdAt: now, updatedAt: now, mode: this.executor.mode,
        settings: { ...structuredClone(settings), subject: title, blogSubtitle: subtitle },
        state: 'waiting', stage: 'queued', versions: [], promptVersion: batchPromptVersion,
      }));
      const batch: Batch = { id, importedAt: now, filename, count: works.length, settings, workIds: works.map(work => work.id), state: 'waiting' };
      await this.store.addBatch(batch, works);
      return { batch, works };
    });
  }
  async previewBatch(csv: unknown) {
    if (typeof csv !== 'string') throw new HttpError(400, 'Envie o conteúdo do arquivo CSV.');
    const error = csvFileError(csv);
    if (error) throw new HttpError(400, error);
    try { return await readCsvRows(csv); }
    catch { throw new HttpError(503, 'Não foi possível ler o CSV. Confira a disponibilidade do Python 3 no servidor local.'); }
  }
  private async change(id: string, change: (work: WorkEntry) => WorkEntry) {
    await this.store.update(works => works.map(w => w.id === id ? { ...change(w), updatedAt: new Date().toISOString() } : w));
  }
  private async run(active: NonNullable<WorkService['active']>, versions: readonly ('a' | 'b')[] = ['a', 'b']) {
    try {
      for (const id of versions) {
        if (active.controller.signal.aborted) return;
        await this.serial(async () => {
          if (!active.controller.signal.aborted) await this.change(active.id, w => ({ ...w, state: 'processing', stage: id }));
        });
        if (active.controller.signal.aborted) return;
        // No previous version or session is passed into the independent executor invocation.
        const article = parseArticle(await this.executor.generate(this.get(active.id).settings, active.controller.signal));
        await this.serial(async () => {
          if (!active.controller.signal.aborted) await this.change(active.id, w => ({ ...w, versions: [...w.versions, { id, label: 'Redação independente', ...article }], ...(id === 'a' ? { stage: 'b' as const, ...(active.batchId && { state: 'waiting' as const }) } : { state: 'success' as const, stage: 'done' as const }) }));
        });
      }
    } catch (error) {
      try {
        await this.serial(async () => {
          if (!active.controller.signal.aborted) await this.change(active.id, w => ({ ...w, state: 'error', error: error instanceof GenerationError ? error.message : 'Falha local de processamento ou armazenamento. As versões já salvas foram preservadas.' }));
        });
      } catch { this.stopping = true; /* Fail closed on storage errors; do not start another call. */ }
    } finally { if (this.active === active) this.active = undefined; }
  }
  cancel(id: string) {
    return this.serial(async () => {
      this.guardIndividualCancel(id);
      const work = this.get(id);
      if (!['queued','processing'].includes(work.state)) return work;
      if (this.active?.id === id && this.active.kind === 'generation') this.active.controller.abort();
      try { await this.change(id, w => ({ ...w, state: 'cancelled', error: 'Processamento cancelado. As versões concluídas foram preservadas.' })); }
      catch (error) { this.stopping = true; throw error; }
      return this.get(id);
    });
  }
  compare(id: string) {
    return this.serial(async () => {
      if (this.stopping) throw new HttpError(503, 'Servidor encerrando.');
      const work = this.get(id);
      if (work.state !== 'success' || work.versions.length !== 2) throw new HttpError(409, 'Conclua as duas versões antes de comparar.');
      const state = work.analysis?.state ?? 'not_started';
      if (['queued','processing','success'].includes(state)) return work;
      if (state !== 'not_started') throw new HttpError(409, 'Esta comparação já foi solicitada. Não haverá outra chamada automática ou regeneração neste marco.');
      if (this.active || this.batchQueue.busy) throw new HttpError(409, 'Há um processamento ativo. Aguarde ou cancele antes de comparar.');
      if (!this.executor.compare) throw new HttpError(503, 'Comparador indisponível.');
      const now = new Date().toISOString();
      const analysis: CriticalAnalysis = { state: 'queued', createdAt: now, updatedAt: now, mode: this.executor.mode, promptVersion: comparisonPromptVersion };
      await this.change(id, w => ({ ...w, analysis }));
      const active = { id, kind: 'comparison' as const, controller: new AbortController(), task: undefined as Promise<void> | undefined };
      this.active = active;
      active.task = new Promise<void>(resolve => setTimeout(resolve, 0)).then(() => this.runComparison(active));
      return this.get(id);
    });
  }
  private async runComparison(active: NonNullable<WorkService['active']>) {
    try {
      await this.serial(async () => {
        if (!active.controller.signal.aborted) await this.change(active.id, w => ({ ...w, analysis: { ...w.analysis!, state: 'processing', updatedAt: new Date().toISOString() } }));
      });
      if (active.controller.signal.aborted) return;
      const work = this.get(active.id);
      const input: ComparisonInput = { settings: work.settings, versions: [work.versions[0], work.versions[1]] };
      const report = validateCriticalMarkdown(await this.executor.compare!(input, active.controller.signal));
      await this.serial(async () => {
        if (!active.controller.signal.aborted) await this.change(active.id, w => ({ ...w, analysis: { ...w.analysis!, state: 'success', updatedAt: new Date().toISOString(), report } }));
      });
    } catch (error) {
      try {
        await this.serial(async () => {
          if (!active.controller.signal.aborted) await this.change(active.id, w => ({ ...w, analysis: { ...w.analysis!, state: 'error', updatedAt: new Date().toISOString(), error: error instanceof GenerationError ? error.message : 'O comparador não entregou um relatório completo ou houve falha local. As versões originais foram preservadas.' } }));
        });
      } catch { this.stopping = true; }
    } finally { if (this.active === active) this.active = undefined; }
  }
  cancelComparison(id: string) {
    return this.serial(async () => {
      this.guardIndividualCancel(id);
      const work = this.get(id);
      if (!work.analysis || !['queued','processing'].includes(work.analysis.state)) return work;
      if (this.active?.id === id && this.active.kind === 'comparison') this.active.controller.abort();
      try { await this.change(id, w => ({ ...w, analysis: { ...w.analysis!, state: 'cancelled', updatedAt: new Date().toISOString(), error: 'Comparação cancelada. As versões originais foram preservadas.' } })); }
      catch (error) { this.stopping = true; throw error; }
      return this.get(id);
    });
  }
  revise(id: string) {
    return this.serial(async () => {
      if (this.stopping) throw new HttpError(503, 'Servidor encerrando.');
      const work = this.get(id);
      if (work.state !== 'success' || work.versions.length !== 2 || work.analysis?.state !== 'success' || !work.analysis.report) throw new HttpError(409, 'Conclua as versões A/B e a comparação crítica antes de gerar a versão revisada.');
      const state = work.revision?.state ?? 'not_started';
      if (['queued','processing','success'].includes(state)) return work;
      if (state !== 'not_started') throw new HttpError(409, 'Esta revisão já foi solicitada. Não há regeneração da Versão C neste marco.');
      if (this.active || this.batchQueue.busy) throw new HttpError(409, 'Há um processamento ativo. Aguarde ou cancele antes de revisar.');
      if (!this.executor.revise) throw new HttpError(503, 'Revisor indisponível.');
      const now = new Date().toISOString();
      const revision: RevisionTask = { state: 'queued', createdAt: now, updatedAt: now, mode: this.executor.mode, promptVersion: revisionPromptVersion };
      await this.change(id, w => ({ ...w, revision }));
      const active = { id, kind: 'revision' as const, controller: new AbortController(), task: undefined as Promise<void> | undefined };
      this.active = active;
      active.task = new Promise<void>(resolve => setTimeout(resolve, 0)).then(() => this.runRevision(active));
      return this.get(id);
    });
  }
  private async runRevision(active: NonNullable<WorkService['active']>) {
    try {
      await this.serial(async () => {
        if (!active.controller.signal.aborted) await this.change(active.id, w => ({ ...w, revision: { ...w.revision!, state: 'processing', updatedAt: new Date().toISOString() } }));
      });
      if (active.controller.signal.aborted) return;
      const work = this.get(active.id);
      const input: RevisionInput = { settings: work.settings, versions: [work.versions[0], work.versions[1]], report: work.analysis!.report! };
      const result = parseRevisionResult(await this.executor.revise!(input, active.controller.signal));
      await this.serial(async () => {
        if (!active.controller.signal.aborted) await this.change(active.id, w => ({ ...w, revision: { ...w.revision!, state: 'success', updatedAt: new Date().toISOString(), result } }));
      });
    } catch (error) {
      try {
        await this.serial(async () => {
          if (!active.controller.signal.aborted) await this.change(active.id, w => ({ ...w, revision: { ...w.revision!, state: 'error', updatedAt: new Date().toISOString(), error: error instanceof GenerationError ? error.message : 'O revisor não entregou artigo e registro editorial completos ou houve falha local. A/B e a análise foram preservadas.' } }));
        });
      } catch { this.stopping = true; }
    } finally { if (this.active === active) this.active = undefined; }
  }
  cancelRevision(id: string) {
    return this.serial(async () => {
      this.guardIndividualCancel(id);
      const work = this.get(id);
      if (!work.revision || !['queued','processing'].includes(work.revision.state)) return work;
      if (this.active?.id === id && this.active.kind === 'revision') this.active.controller.abort();
      try { await this.change(id, w => ({ ...w, revision: { ...w.revision!, state: 'cancelled', updatedAt: new Date().toISOString(), error: 'Revisão cancelada. A/B e a análise crítica foram preservadas.' } })); }
      catch (error) { this.stopping = true; throw error; }
      return this.get(id);
    });
  }
  generateInstagram(id: string) {
    return this.serial(async () => {
      if (this.stopping) throw new HttpError(503, 'Servidor encerrando.');
      const work = this.get(id);
      const article = work.revision?.result?.article;
      if (work.revision?.state !== 'success' || !article) throw new HttpError(409, 'Conclua a Versão C antes de gerar a legenda.');
      if (work.instagram && ['queued', 'processing', 'success'].includes(work.instagram.state)) return work;
      if (this.active || this.batchQueue.busy) throw new HttpError(409, 'Há um processamento ativo. Aguarde ou cancele antes de gerar a legenda.');
      const generate = this.executor.caption?.bind(this.executor);
      if (!generate) throw new HttpError(503, 'Gerador de legenda indisponível.');

      const now = new Date().toISOString();
      const instagram: InstagramTask = { state: 'queued', workId: id, createdAt: now, updatedAt: now, mode: this.executor.mode, promptVersion: instagramPromptVersion };
      await this.change(id, w => ({ ...w, instagram }));
      const active = { id, kind: 'instagram' as const, controller: new AbortController(), task: undefined as Promise<void> | undefined };
      this.active = active;
      active.task = new Promise<void>(resolve => setTimeout(resolve, 0)).then(() => this.runInstagram(active, instagram, work.settings, article, generate));
      return this.get(id);
    });
  }
  private async runInstagram(
    active: NonNullable<WorkService['active']>,
    instagram: InstagramTask,
    settings: InstagramInput['settings'],
    article: Pick<InstagramInput['article'], 'title' | 'markdown'>,
    generate: NonNullable<Executor['caption']>,
  ) {
    const { signal } = active.controller;
    const save = (next: InstagramTask) => this.serial(async () => {
      if (!signal.aborted) await this.change(active.id, w => ({ ...w, instagram: { ...next, updatedAt: new Date().toISOString() } }));
    });
    try {
      await save({ ...instagram, state: 'processing' });
      if (signal.aborted) return;
      const input = { settings, article: { title: article.title, subtitle: articleSubtitle(article.markdown), markdown: article.markdown } };
      const content = formatInstagramCaption(await generate(input, signal));
      await save({ ...instagram, state: 'success', content });
    } catch (error) {
      const message = error instanceof GenerationError ? error.message : 'A legenda está incompleta ou houve falha local. A Versão C foi preservada.';
      try { await save({ ...instagram, state: 'error', error: message }); }
      catch { this.stopping = true; }
    } finally {
      if (this.active === active) this.active = undefined;
    }
  }
  cancelInstagram(id: string) {
    return this.serial(async () => {
      this.guardIndividualCancel(id);
      const work = this.get(id);
      const task = work.instagram;
      if (task?.state !== 'queued' && task?.state !== 'processing') return work;
      if (this.active?.id === id && this.active.kind === 'instagram') this.active.controller.abort();
      try {
        await this.change(id, w => ({
          ...w, instagram: { ...task, state: 'cancelled', updatedAt: new Date().toISOString(), error: 'Geração de legenda cancelada.' },
        }));
      } catch (error) { this.stopping = true; throw error; }
      return this.get(id);
    });
  }
  private guardIndividualCancel(id: string) {
    const work = this.get(id);
    if (work.batchId && this.store.listBatches().some(batch => batch.id === work.batchId && activeBatchStates.includes(batch.state))) {
      throw new HttpError(409, 'Use os controles do lote para interromper esta execução.');
    }
  }
  private prepareBatchStep(work: WorkEntry, step: BatchStep): WorkEntry {
    const now = new Date().toISOString();
    const metadata = { createdAt: now, updatedAt: now, mode: this.executor.mode };
    if (step.stage === 'a' || step.stage === 'b') {
      return { ...work, mode: this.executor.mode, state: 'processing', stage: step.stage, error: undefined, updatedAt: now };
    }
    if (step.stage === 'comparison') {
      if (!this.executor.compare) throw new Error('Comparador indisponível.');
      return { ...work, analysis: { ...metadata, state: 'queued', promptVersion: comparisonPromptVersion } };
    }
    if (step.stage === 'revision') {
      if (!this.executor.revise) throw new Error('Revisor indisponível.');
      return { ...work, revision: { ...metadata, state: 'queued', promptVersion: revisionPromptVersion } };
    }
    if (!this.executor.caption) throw new Error('Gerador de legenda indisponível.');
    return { ...work, instagram: { ...metadata, state: 'queued', workId: work.id, promptVersion: instagramPromptVersion } };
  }
  private async executeBatchStep(step: BatchStep) {
    const work = this.get(step.workId);
    if (this.stopping || this.batchQueue.get(work.batchId!).state === 'cancelling') return;
    const active = {
      id: step.workId, batchId: work.batchId, controller: new AbortController(),
      kind: step.stage === 'a' || step.stage === 'b' ? 'generation' as const : step.stage,
    };
    this.active = active;
    if (step.stage === 'a' || step.stage === 'b') await this.run(active, [step.stage]);
    else if (step.stage === 'comparison') await this.runComparison(active);
    else if (step.stage === 'revision') await this.runRevision(active);
    else await this.runInstagram(active, work.instagram!, work.settings, work.revision!.result!.article, this.executor.caption!.bind(this.executor));
  }
  async close() {
    this.stopping = true;
    await this.operations;
    this.active?.controller.abort();
    await this.active?.task;
    await this.batchQueue.close();
    await this.operations;
    await this.store.close();
  }
}
