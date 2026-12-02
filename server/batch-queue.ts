import { createHash, randomUUID } from 'node:crypto';
import type { WorkStore } from './store.js';
import type { Batch } from '../shared/batch.js';
import { uuidV4, type WorkEntry } from '../shared/contracts.js';
import {
  activeBatchStates, batchLevels, batchProgress, sameStep, stageComplete, stageState,
  type BatchLevel, type BatchPlan, type BatchStep,
} from '../shared/batch-queue.js';
import { workHasActiveTask } from '../shared/subject.js';

export class QueueError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
interface QueueHooks {
  serial<T>(action: () => Promise<T>): Promise<T>;
  busy(): boolean;
  stopping(): boolean;
  mode: 'codex' | 'simulated';
  prepare(work: WorkEntry, step: BatchStep): WorkEntry;
  execute(step: BatchStep): Promise<void>;
  abort(workId: string): void;
  fatal(): void;
}

function stageError(work: WorkEntry, step: BatchStep) {
  if (step.stage === 'a' || step.stage === 'b') return work.error;
  if (step.stage === 'comparison') return work.analysis?.error;
  if (step.stage === 'revision') return work.revision?.error;
  return work.instagram && 'error' in work.instagram ? work.instagram.error : undefined;
}

function cancelStep(work: WorkEntry, step: BatchStep, message: string): WorkEntry {
  if (stageComplete(work, step.stage)) return work;
  const updatedAt = new Date().toISOString();
  if (step.stage === 'a' || step.stage === 'b') return { ...work, state: 'cancelled', updatedAt, error: message };
  if (step.stage === 'comparison') return { ...work, analysis: { ...work.analysis!, state: 'cancelled', updatedAt, error: message } };
  if (step.stage === 'revision') return { ...work, revision: { ...work.revision!, state: 'cancelled', updatedAt, error: message } };
  return { ...work, instagram: { ...work.instagram!, state: 'cancelled', updatedAt, error: message } };
}

export class BatchQueueService {
  private running?: { id: string; task?: Promise<void> };
  constructor(private readonly store: WorkStore, private readonly hooks: QueueHooks) {}
  get busy() {
    const batch = this.list().find(batch => batch.id === this.running?.id);
    return !!batch && activeBatchStates.includes(batch.state);
  }
  list() { return this.store.listBatches(); }
  get(id: string) {
    if (!uuidV4.test(id)) throw new QueueError(400, 'Identificador de lote inválido.');
    const batch = this.list().find(batch => batch.id === id);
    if (!batch) throw new QueueError(404, 'Lote não encontrado.');
    return batch;
  }
  async recover() {
    await this.store.updateState(snapshot => ({
      ...snapshot,
      batches: snapshot.batches.map(batch => {
        if (!activeBatchStates.includes(batch.state)) return batch;
        const current = batch.queue!.current;
        const work = snapshot.works.find(work => work.id === current?.workId);
        const uncertain = current && work && !stageComplete(work, current.stage) ? current : undefined;
        return {
          ...batch, state: 'interrupted',
          queue: { ...batch.queue!, current: undefined, uncertain, approvedRetries: [], updatedAt: new Date().toISOString(), endedAt: new Date().toISOString(), error: 'Fila interrompida pelo encerramento do servidor. Confira as etapas e confirme a retomada.' },
        };
      }),
    }));
  }
  plan(id: string, level: unknown): BatchPlan {
    const batch = this.get(id);
    if (typeof level !== 'string' || !Object.hasOwn(batchLevels, level)) throw new QueueError(400, 'Nível de processamento inválido.');
    if (activeBatchStates.includes(batch.state)) throw new QueueError(409, 'O lote já está em execução.');
    if (batch.queue && batch.queue.level !== level) throw new QueueError(409, 'Retome com o nível salvo neste lote.');
    const works = this.store.list().filter(work => batch.workIds.includes(work.id));
    const progress = batchProgress(batch.workIds, works, level as BatchLevel);
    if (works.some(workHasActiveTask)) throw new QueueError(409, 'Aguarde ou cancele o processamento individual antes de planejar o lote.');
    const uncertainSteps = [...progress.uncertainSteps];
    if (batch.queue?.uncertain && !uncertainSteps.some(step => sameStep(step, batch.queue!.uncertain!))) {
      const work = works.find(work => work.id === batch.queue!.uncertain!.workId)!;
      if (!stageComplete(work, batch.queue.uncertain.stage)) uncertainSteps.push(batch.queue.uncertain);
    }
    const plan = { batchId: id, level: level as BatchLevel, workCount: batch.count, maxCalls: progress.missing.length, uncertainSteps };
    const fingerprint = { plan, batch, works: works.map(work => [work.id, work.updatedAt, work.state, work.analysis?.state, work.revision?.state, work.instagram?.state]) };
    return { ...plan, id: createHash('sha256').update(JSON.stringify(fingerprint)).digest('hex') };
  }
  start(id: string, input: unknown, resume: boolean) {
    return this.hooks.serial(async () => {
      if (this.hooks.stopping()) throw new QueueError(503, 'Servidor encerrando.');
      const data = input as { level?: unknown; planId?: unknown; confirmed?: unknown; retryUncertain?: unknown } | null;
      if (!data || typeof data !== 'object' || Array.isArray(data) || Object.keys(data).some(key => !['level', 'planId', 'confirmed', 'retryUncertain'].includes(key))
          || data.confirmed !== true || typeof data.planId !== 'string' || typeof data.retryUncertain !== 'boolean') throw new QueueError(400, 'Confirme o plano de processamento antes de iniciar.');
      const batch = this.get(id);
      if (batch.queue?.authorizationId === data.planId && batch.queue.level === data.level) return batch;
      if (this.busy || this.hooks.busy()) throw new QueueError(409, 'Há um processamento ativo no aplicativo.');
      if (resume ? !['paused', 'cancelled', 'error', 'interrupted'].includes(batch.state) : batch.state !== 'waiting') {
        throw new QueueError(409, 'O estado atual não permite esta operação.');
      }
      const plan = this.plan(id, data.level);
      if (data.planId !== plan.id) throw new QueueError(409, 'O plano mudou. Confira e confirme novamente.');
      if (plan.uncertainSteps.length && !data.retryUncertain) throw new QueueError(409, 'Autorize explicitamente uma nova tentativa para as etapas com resultado incerto.');
      const now = new Date().toISOString();
      const queue = {
        level: plan.level, mode: this.hooks.mode, attemptId: randomUUID(), authorizationId: plan.id, remainingCalls: plan.maxCalls,
        startedAt: batch.queue?.startedAt ?? now, updatedAt: now, ...(resume && { resumedAt: now }),
        ...(batch.queue?.pausedAt && { pausedAt: batch.queue.pausedAt }),
        ...(batch.queue?.endedAt && { endedAt: batch.queue.endedAt }),
        completed: batchProgress(batch.workIds, this.store.list(), plan.level).completed,
        approvedRetries: plan.uncertainSteps,
      };
      await this.store.updateState(snapshot => ({ ...snapshot, batches: snapshot.batches.map(item => item.id === id ? { ...item, state: 'running', queue } : item) }));
      const running = { id, task: undefined as Promise<void> | undefined };
      this.running = running;
      running.task = new Promise<void>(resolve => setTimeout(resolve, 0)).then(() => this.run(id, queue.attemptId)).finally(() => {
        if (this.running === running) this.running = undefined;
      });
      return this.get(id);
    });
  }
  pause(id: string) {
    return this.hooks.serial(async () => {
      const batch = this.get(id);
      if (batch.state === 'paused' || batch.state === 'pausing') return batch;
      if (batch.state !== 'running') throw new QueueError(409, 'Este lote não está em execução.');
      await this.change(id, item => ({
        ...item, state: item.queue!.current ? 'pausing' : 'paused',
        queue: { ...item.queue!, updatedAt: new Date().toISOString(), pausedAt: new Date().toISOString() },
      }));
      return this.get(id);
    });
  }
  cancel(id: string, input: unknown) {
    return this.hooks.serial(async () => {
      if (!input || typeof input !== 'object' || Object.keys(input).length !== 1 || (input as { confirmed: unknown }).confirmed !== true) throw new QueueError(400, 'Confirme o cancelamento do lote.');
      const batch = this.get(id);
      if (batch.state === 'cancelled' || batch.state === 'cancelling') return batch;
      if (!batch.queue || batch.state === 'success') throw new QueueError(409, 'Este lote não pode ser cancelado.');
      const current = batch.queue.current;
      await this.change(id, item => ({
        ...item, state: current ? 'cancelling' : 'cancelled',
        queue: { ...item.queue!, updatedAt: new Date().toISOString(), endedAt: new Date().toISOString(), error: 'Lote cancelado pelo usuário.' },
      }));
      if (current) this.hooks.abort(current.workId);
      return this.get(id);
    });
  }
  private change(id: string, change: (batch: Batch) => Batch) {
    return this.store.updateState(snapshot => ({ ...snapshot, batches: snapshot.batches.map(batch => batch.id === id ? change(batch) : batch) }));
  }
  private async next(id: string, attemptId: string): Promise<BatchStep | undefined> {
    return this.hooks.serial(async () => {
      const batch = this.list().find(batch => batch.id === id);
      if (!batch || this.hooks.stopping() || batch.state !== 'running' || batch.queue?.attemptId !== attemptId) return;
      const progress = batchProgress(batch.workIds, this.store.list(), batch.queue!.level);
      const step = progress.missing[0];
      if (!step) {
        await this.change(id, item => ({ ...item, state: 'success', queue: { ...item.queue!, current: undefined, completed: progress.completed, approvedRetries: [], updatedAt: new Date().toISOString(), endedAt: new Date().toISOString() } }));
        return;
      }
      const work = this.store.list().find(work => work.id === step.workId)!;
      const requiresDecision = ['error', 'cancelled', 'interrupted'].includes(stageState(work, step.stage) ?? '');
      if (batch.queue!.remainingCalls === 0 || (requiresDecision && !batch.queue!.approvedRetries.some(approved => sameStep(approved, step)))) {
        throw new QueueError(409, 'Confirme um novo plano antes de executar esta etapa.');
      }
      await this.store.updateState(snapshot => ({
        works: snapshot.works.map(work => work.id === step.workId ? this.hooks.prepare(work, step) : work),
        batches: snapshot.batches.map(item => item.id === id ? {
          ...item, queue: {
            ...item.queue!, current: step, completed: progress.completed, uncertain: undefined,
            remainingCalls: item.queue!.remainingCalls - 1,
            approvedRetries: item.queue!.approvedRetries.filter(approved => !sameStep(approved, step)), updatedAt: new Date().toISOString(),
          },
        } : item),
      }));
      return step;
    });
  }
  private async finish(id: string, step: BatchStep) {
    await this.hooks.serial(async () => {
      await this.store.updateState(snapshot => {
        const batch = snapshot.batches.find(batch => batch.id === id)!;
        const work = snapshot.works.find(work => work.id === step.workId)!;
        const complete = stageComplete(work, step.stage);
        const cancelled = batch.state === 'cancelling';
        const interrupted = this.hooks.stopping();
        const now = new Date().toISOString();
        const message = cancelled ? 'Lote cancelado pelo usuário.' : interrupted ? 'Servidor interrompido. Confirme a retomada.' : stageError(work, step) ?? 'A etapa não entregou um resultado completo. Confira a execução antes de tentar novamente.';
        const state = interrupted ? 'interrupted' : cancelled ? 'cancelled' : !complete ? 'error' : batch.state === 'pausing' ? 'paused' : 'running';
        const works = cancelled && !complete ? snapshot.works.map(item => item.id === work.id ? cancelStep(item, step, message) : item) : snapshot.works;
        return {
          works,
          batches: snapshot.batches.map(item => item.id === id ? {
            ...item, state,
            queue: {
              ...item.queue!, current: undefined, uncertain: complete ? undefined : step,
              completed: batchProgress(item.workIds, works, item.queue!.level).completed,
              updatedAt: now, ...(['error', 'cancelled', 'interrupted'].includes(state) && { error: message, endedAt: now, approvedRetries: [] }),
              ...(state === 'paused' && { pausedAt: now }),
            },
          } : item),
        };
      });
    });
  }
  private async run(id: string, attemptId: string) {
    try {
      let step: BatchStep | undefined;
      while ((step = await this.next(id, attemptId))) {
        await this.hooks.execute(step);
        await this.finish(id, step);
      }
    } catch {
      this.hooks.fatal();
      try {
        await this.hooks.serial(() => this.store.updateState(snapshot => ({
          ...snapshot,
          batches: snapshot.batches.map(batch => {
            if (batch.id !== id || batch.queue?.attemptId !== attemptId) return batch;
            const current = batch.queue.current;
            const work = snapshot.works.find(work => work.id === current?.workId);
            return {
              ...batch, state: 'interrupted',
              queue: {
                ...batch.queue, current: undefined,
                uncertain: current && work && !stageComplete(work, current.stage) ? current : batch.queue.uncertain,
                updatedAt: new Date().toISOString(), endedAt: new Date().toISOString(), approvedRetries: [],
                error: 'Fila interrompida por falha local. Reinicie o servidor antes de confirmar a retomada.',
              },
            };
          }),
        })));
      } catch { /* The committed state will be recovered when storage is available again. */ }
      console.error('Fila interrompida por falha local. Reinicie o servidor para recuperar o estado persistido.');
    }
  }
  async close() { await this.running?.task; }
}
