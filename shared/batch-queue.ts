import { uuidV4, type WorkEntry } from './contracts.js';

export const batchLevels = {
  ab: { label: 'Somente A e B', stages: ['a', 'b'] },
  comparison: { label: 'A/B + comparação crítica', stages: ['a', 'b', 'comparison'] },
  revision: { label: 'A/B + comparação + Versão C', stages: ['a', 'b', 'comparison', 'revision'] },
  complete: { label: 'Fluxo completo', stages: ['a', 'b', 'comparison', 'revision', 'instagram'] },
} as const;
export type BatchLevel = keyof typeof batchLevels;
export type BatchStage = 'a' | 'b' | 'comparison' | 'revision' | 'instagram';
export const batchStageLabels: Record<BatchStage, string> = {
  a: 'Versão A', b: 'Versão B', comparison: 'Comparação crítica', revision: 'Versão C', instagram: 'Instagram',
};
export type BatchState = 'waiting' | 'running' | 'pausing' | 'paused' | 'cancelling' | 'cancelled' | 'interrupted' | 'error' | 'success';
export interface BatchStep { workId: string; stage: BatchStage }
export interface BatchQueue {
  level: BatchLevel;
  mode: 'codex' | 'simulated';
  attemptId: string;
  authorizationId: string;
  remainingCalls: number;
  startedAt: string;
  updatedAt: string;
  pausedAt?: string;
  resumedAt?: string;
  endedAt?: string;
  current?: BatchStep;
  completed: BatchStep[];
  approvedRetries: BatchStep[];
  uncertain?: BatchStep;
  error?: string;
}
export interface BatchPlan {
  id: string;
  batchId: string;
  level: BatchLevel;
  workCount: number;
  maxCalls: number;
  uncertainSteps: BatchStep[];
}
export const activeBatchStates: BatchState[] = ['running', 'pausing', 'cancelling'];
export function sameStep(a: BatchStep, b: BatchStep) { return a.workId === b.workId && a.stage === b.stage; }

export function stageComplete(work: WorkEntry, stage: BatchStage) {
  if (stage === 'a' || stage === 'b') return work.versions.some(version => version.id === stage);
  if (stage === 'comparison') return work.analysis?.state === 'success';
  if (stage === 'revision') return work.revision?.state === 'success';
  return work.instagram?.state === 'success';
}

export function stageState(work: WorkEntry, stage: BatchStage) {
  if (stage === 'a' || stage === 'b') return work.state;
  if (stage === 'comparison') return work.analysis?.state;
  if (stage === 'revision') return work.revision?.state;
  return work.instagram?.state;
}

export function batchProgress(workIds: string[], works: WorkEntry[], level: BatchLevel) {
  const stages: readonly BatchStage[] = batchLevels[level].stages;
  const byId = new Map(works.map(work => [work.id, work]));
  const completed: BatchStep[] = [];
  const missing: BatchStep[] = [];
  const uncertainSteps: BatchStep[] = [];
  let done = 0, errors = 0;
  for (const workId of workIds) {
    const work = byId.get(workId);
    if (!work) throw new Error('Trabalho do lote não encontrado.');
    const pending = stages.filter(stage => !stageComplete(work, stage));
    if (!pending.length) done++;
    else if (['error', 'cancelled', 'interrupted'].includes(stageState(work, pending[0]) ?? '')) {
      errors++;
      uncertainSteps.push({ workId, stage: pending[0] });
    }
    for (const stage of stages) (stageComplete(work, stage) ? completed : missing).push({ workId, stage });
  }
  return { completed, missing, uncertainSteps, done, errors, pending: workIds.length - done - errors, total: workIds.length * stages.length };
}

export function parseBatchQueue(value: unknown, workIds: string[], state: BatchState): BatchQueue {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Fila de lote inválida.');
  const queue = value as BatchQueue;
  if (!Object.hasOwn(batchLevels, queue.level) || !['codex', 'simulated'].includes(queue.mode)
      || !uuidV4.test(queue.attemptId) || !/^[0-9a-f]{64}$/.test(queue.authorizationId)
      || !Number.isInteger(queue.remainingCalls) || queue.remainingCalls < 0 || queue.remainingCalls > 150) throw new Error('Configuração da fila inválida.');
  const date = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value));
  if (!date(queue.startedAt) || !date(queue.updatedAt) || ['pausedAt', 'resumedAt', 'endedAt'].some(key => {
    const value = queue[key as keyof BatchQueue];
    return value !== undefined && !date(value);
  })) throw new Error('Datas de fila inválidas.');
  const parseStep = (value: unknown): BatchStep => {
    if (!value || typeof value !== 'object') throw new Error('Etapa inválida.');
    const step = value as BatchStep;
    if (!workIds.includes(step.workId) || !(batchLevels[queue.level].stages as readonly string[]).includes(step.stage)) throw new Error('Etapa fora do lote.');
    return { workId: step.workId, stage: step.stage };
  };
  const parseSteps = (values: unknown) => {
    if (!Array.isArray(values) || values.length > workIds.length * 5) throw new Error('Lista de etapas inválida.');
    const steps = values.map(parseStep);
    if (new Set(steps.map(step => step.workId + step.stage)).size !== steps.length) throw new Error('Etapas duplicadas.');
    return steps;
  };
  if (queue.error !== undefined && (typeof queue.error !== 'string' || !queue.error.trim() || queue.error.length > 1000)) throw new Error('Erro de fila inválido.');
  const current = queue.current === undefined ? undefined : parseStep(queue.current);
  if (current && !activeBatchStates.includes(state)) throw new Error('Etapa ativa em fila parada.');
  const uncertain = queue.uncertain === undefined ? undefined : parseStep(queue.uncertain);
  return {
    level: queue.level, mode: queue.mode, attemptId: queue.attemptId, authorizationId: queue.authorizationId, remainingCalls: queue.remainingCalls,
    startedAt: queue.startedAt, updatedAt: queue.updatedAt,
    ...Object.fromEntries(['pausedAt', 'resumedAt', 'endedAt'].filter(key => queue[key as keyof BatchQueue] !== undefined).map(key => [key, queue[key as keyof BatchQueue]])),
    completed: parseSteps(queue.completed), approvedRetries: parseSteps(queue.approvedRetries),
    ...(current && { current }), ...(uncertain && { uncertain }), ...(queue.error && { error: queue.error }),
  };
}
