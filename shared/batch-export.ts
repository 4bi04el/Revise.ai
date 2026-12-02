import { maxBatchRecords } from './batch.js';

export const maxExportContentBytes = 12 * 1024 * 1024;
export const maxExportZipBytes = 16 * 1024 * 1024;
export const maxExportFiles = maxBatchRecords * 3 + 6;
export interface BatchExportOptions {
  articles: boolean;
  instagram: boolean;
  subjects: boolean;
  canva: boolean;
  draft: 'none' | 'a' | 'b';
}
export const defaultBatchExportOptions: BatchExportOptions = {
  articles: true, instagram: true, subjects: true, canva: true, draft: 'none',
};
export interface ExportWarning { workId: string; code: string; message: string }
export interface BatchExportPreview {
  batchId: string;
  name: string;
  count: number;
  available: { articles: number; instagram: number; summaries: number; subjects: number };
  missingItems: number;
  warnings: ExportWarning[];
}
export function parseBatchExportOptions(value: unknown): BatchExportOptions {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Opções de exportação inválidas.');
  const data = value as Record<string, unknown>;
  const keys = Object.keys(defaultBatchExportOptions);
  if (Object.keys(data).length !== keys.length || Object.keys(data).some(key => !keys.includes(key))
      || ['articles', 'instagram', 'subjects', 'canva'].some(key => typeof data[key] !== 'boolean')
      || typeof data.draft !== 'string' || !['none', 'a', 'b'].includes(data.draft) || (!data.articles && data.draft !== 'none')) throw new Error('Opções de exportação inválidas.');
  return { articles: data.articles as boolean, instagram: data.instagram as boolean, subjects: data.subjects as boolean, canva: data.canva as boolean, draft: data.draft as BatchExportOptions['draft'] };
}
