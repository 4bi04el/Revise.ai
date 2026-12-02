import { parseArticle } from './article.js';
import type { ComparisonInput } from './critical.js';

export interface RevisionInput extends ComparisonInput { report: string }
export interface RevisedArticle { id: 'c'; label: 'Revisada'; title: string; markdown: string }
export interface EditorialRecord {
  changes: string[];
  fromA: string[];
  fromB: string[];
  appliedRecommendations: string[];
  rejectedRecommendations: { recommendation: string; reason: string }[];
  factCheckPending: string[];
}
export interface RevisionResult { article: RevisedArticle; editorialRecord: EditorialRecord }
export interface RevisionTask {
  state: 'not_started' | 'queued' | 'processing' | 'success' | 'error' | 'cancelled';
  createdAt?: string;
  updatedAt?: string;
  mode?: 'codex' | 'simulated';
  promptVersion?: string;
  result?: RevisionResult;
  error?: string;
}
export const recordListFields = ['changes','fromA','fromB','appliedRecommendations','factCheckPending'] as const;
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Objeto de revisão inválido.');
  return value as Record<string, unknown>;
}
function exactKeys(value: Record<string, unknown>, keys: string[]) {
  if (Object.keys(value).sort().join('|') !== [...keys].sort().join('|')) throw new Error('Campos de revisão inválidos.');
}
function text(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 600) throw new Error('Registro editorial inválido.');
  return value.trim();
}
export function parseEditorialRecord(value: unknown): EditorialRecord {
  const record = object(value);
  exactKeys(record, [...recordListFields, 'rejectedRecommendations']);
  const lists = Object.fromEntries(recordListFields.map(key => {
    const list = record[key];
    if (!Array.isArray(list) || list.length > 10 || (key === 'changes' && list.length === 0)) throw new Error('Lista editorial inválida.');
    return [key, list.map(text)];
  })) as Pick<EditorialRecord, typeof recordListFields[number]>;
  if (!Array.isArray(record.rejectedRecommendations) || record.rejectedRecommendations.length > 10) throw new Error('Recomendações rejeitadas inválidas.');
  const rejectedRecommendations = record.rejectedRecommendations.map(item => {
    const rejection = object(item); exactKeys(rejection, ['recommendation','reason']);
    return { recommendation: text(rejection.recommendation), reason: text(rejection.reason) };
  });
  return { ...lists, rejectedRecommendations };
}
export function parseRevisionOutput(value: unknown): RevisionResult {
  const data = object(value); exactKeys(data, ['title','markdown','editorialRecord']);
  return { article: { id: 'c', label: 'Revisada', ...parseArticle({ title: data.title, markdown: data.markdown }) }, editorialRecord: parseEditorialRecord(data.editorialRecord) };
}
export function parseRevisionResult(value: unknown): RevisionResult {
  const data = object(value); exactKeys(data, ['article','editorialRecord']);
  const article = object(data.article); exactKeys(article, ['id','label','title','markdown']);
  if (article.id !== 'c' || article.label !== 'Revisada') throw new Error('Documento revisado inválido.');
  return parseRevisionOutput({ title: article.title, markdown: article.markdown, editorialRecord: data.editorialRecord });
}
export function parseRevisionTask(value: unknown): RevisionTask {
  const task = object(value);
  if (task.state === 'not_started') {
    exactKeys(task, ['state']); return { state: 'not_started' };
  }
  if (typeof task.state !== 'string' || !['queued','processing','success','error','cancelled'].includes(task.state) || typeof task.createdAt !== 'string' || !Number.isFinite(Date.parse(task.createdAt)) || typeof task.updatedAt !== 'string' || !Number.isFinite(Date.parse(task.updatedAt)) || typeof task.mode !== 'string' || !['codex','simulated'].includes(task.mode) || typeof task.promptVersion !== 'string' || !task.promptVersion || task.promptVersion.length > 60) throw new Error('Estado de revisão inválido.');
  let result: RevisionResult | undefined;
  if (task.state === 'success') {
    if (task.error !== undefined) throw new Error('Revisão concluída com erro.');
    result = parseRevisionResult(task.result);
  } else if (task.result !== undefined) throw new Error('Revisão parcial não pode ser salva como documento.');
  let error: string | undefined;
  if (['error','cancelled'].includes(String(task.state))) {
    if (typeof task.error !== 'string' || !task.error.trim() || task.error.length > 1000) throw new Error('Erro de revisão inválido.');
    error = task.error;
  } else if (task.error !== undefined) throw new Error('Erro inesperado em revisão ativa.');
  return { state: task.state as RevisionTask['state'], createdAt: task.createdAt, updatedAt: task.updatedAt, mode: task.mode as RevisionTask['mode'], promptVersion: task.promptVersion, ...(result ? { result } : {}), ...(error ? { error } : {}) };
}
