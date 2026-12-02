import { parseSettings, uuidV4, type WritingSettings } from './contracts.js';
import { blogSettings, type EditorialSettings } from './editorial.js';
import { parseBatchQueue, type BatchQueue, type BatchState } from './batch-queue.js';

export const maxBatchRecords = 30;
export const maxCsvBytes = 128 * 1024;
export const maxBatchFilename = 255;

export type BatchSettings = Omit<WritingSettings, 'subject' | 'blogSubtitle' | 'depth' | 'editorial'> & {
  editorial: EditorialSettings;
};

export const initialBatchSettings: BatchSettings = {
  context: '', tone: 'Analítico', customTone: '', formality: 'Acessível', audience: '', language: 'pt-BR', editorial: blogSettings(),
};

export interface BatchImport {
  filename: string;
  csv: string;
  settings: BatchSettings;
}

export interface Batch {
  id: string;
  importedAt: string;
  filename: string;
  count: number;
  settings: BatchSettings;
  workIds: string[];
  state: BatchState;
  queue?: BatchQueue;
}

function object(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Dados do lote inválidos.');
  return value as Record<string, unknown>;
}

export function parseBatchSettings(value: unknown): BatchSettings {
  const data = object(value);
  if (Object.keys(data).some(key => !Object.hasOwn(initialBatchSettings, key))) throw new Error('Campo editorial de lote não permitido.');
  const { editorial, tone, formality, audience, context, customTone, language } = parseSettings({ ...data, subject: 'Lote' });
  return { editorial: editorial ?? blogSettings(), tone, formality, audience, context, customTone, language };
}

export function parseBatchFilename(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.length > maxBatchFilename || /[\p{Cc}\p{Cs}]/u.test(value)) throw new Error('Nome do arquivo inválido.');
  return value;
}

export function parseBatchImport(value: unknown): BatchImport {
  const data = object(value);
  if (Object.keys(data).length !== 3 || typeof data.csv !== 'string') throw new Error('Envie o arquivo CSV e as configurações do lote.');
  return { filename: parseBatchFilename(data.filename), csv: data.csv, settings: parseBatchSettings(data.settings) };
}

export function parseBatch(value: unknown): Batch {
  const data = object(value);
  const { id, importedAt, count, workIds, state } = data;
  if (typeof id !== 'string' || !uuidV4.test(id) || typeof importedAt !== 'string' || !Number.isFinite(Date.parse(importedAt))
      || !Array.isArray(workIds) || workIds.length < 1 || workIds.length > maxBatchRecords || count !== workIds.length || typeof state !== 'string'
      || !['waiting', 'running', 'pausing', 'paused', 'cancelling', 'cancelled', 'interrupted', 'error', 'success'].includes(state)
      || new Set(workIds).size !== workIds.length || workIds.some(id => typeof id !== 'string' || !uuidV4.test(id))) throw new Error('Lote inválido.');
  const queue = data.queue === undefined ? undefined : parseBatchQueue(data.queue, workIds, state as BatchState);
  if (state !== 'waiting' && !queue) throw new Error('Lote sem configuração de fila.');
  return { id, importedAt, filename: parseBatchFilename(data.filename), count, settings: parseBatchSettings(data.settings), workIds, state: state as BatchState, ...(queue && { queue }) };
}
