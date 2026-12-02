import { parseArticle } from './article.js';
export { parseArticle } from './article.js';
import { parseRevisionTask, type RevisionTask } from './revision.js';
import { parseCriticalAnalysis, type CriticalAnalysis } from './critical.js';
import { parseEditorialSettings, type EditorialSettings } from './editorial.js';
import { parseInstagramTask, type InstagramTask } from './instagram.js';
import { parseEditorialSummary, type EditorialSummary } from './subject.js';
export const tones = ['Analítico', 'Acadêmico', 'Jornalístico', 'Ensaístico', 'Personalizado'] as const;
export const formalities = ['Acessível', 'Intermediária', 'Técnica'] as const;
export const depths = ['Breve', 'Média', 'Aprofundada'] as const;
export interface WritingSettings {
  subject: string;
  blogSubtitle?: string;
  context: string;
  tone: typeof tones[number];
  customTone: string;
  formality: typeof formalities[number];
  depth?: typeof depths[number];
  editorial?: EditorialSettings;
  audience: string;
  language: 'pt-BR';
}
export interface ArticleVersion { id: 'a' | 'b'; label: string; title: string; markdown: string }
export interface Comparison { introduction: string; points: { label: string; a: string; b: string }[] }
export type ExecutionState = 'idle' | 'processing' | 'success' | 'error';
export interface WritingWork {
  id: string;
  createdAt: string;
  mode: 'demo' | 'codex' | 'simulated';
  settings: WritingSettings;
  versions: ArticleVersion[];
  comparison?: Comparison;
  analysis?: CriticalAnalysis;
  revision?: RevisionTask;
  instagram?: InstagramTask;
  state: ExecutionState;
}
export function validateSettings(settings: WritingSettings) {
  const errors: Partial<Record<keyof WritingSettings, string>> = {};
  if (!settings.subject.trim()) errors.subject = 'Informe o assunto ou título para começar.';
  if (settings.subject.length > 200) errors.subject = 'Use até 200 caracteres no assunto.';
  if (settings.tone === 'Personalizado' && !settings.customTone.trim()) errors.customTone = 'Descreva o tom de voz personalizado.';
  return errors;
}

// Jobs and optional critical analyses are persisted by the backend.
export interface WorkEntry {
  id: string;
  createdAt: string;
  updatedAt: string;
  mode: 'codex' | 'simulated';
  settings: WritingSettings;
  state: 'draft' | 'waiting' | 'queued' | 'processing' | 'success' | 'error' | 'cancelled' | 'interrupted';
  stage: 'queued' | 'a' | 'b' | 'done';
  versions: ArticleVersion[];
  error?: string;
  promptVersion: string;
  analysis?: CriticalAnalysis;
  revision?: RevisionTask;
  instagram?: InstagramTask;
  batchId?: string;
  editorialSummary?: EditorialSummary;
}

export const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export const settingsLimits = { subject: 200, blogSubtitle: 500, context: 10000, tone: 40, customTone: 500, formality: 40, depth: 40, audience: 500, language: 5 } as const;

export function parseSettings(value: unknown): WritingSettings {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Solicitação inválida.');
  const data = value as Record<string, unknown>;
  if (Object.keys(data).some(key => key !== 'editorial' && !Object.hasOwn(settingsLimits, key))) throw new Error('Campo não permitido.');
  for (const [key, limit] of Object.entries(settingsLimits)) {
    if ((key === 'depth' || key === 'blogSubtitle') && data[key] === undefined) continue;
    if (typeof data[key] !== 'string' || (data[key] as string).length > limit) throw new Error('Campo inválido ou muito longo.');
  }
  if (!tones.includes(data.tone as WritingSettings['tone']) || !formalities.includes(data.formality as WritingSettings['formality']) || (data.depth !== undefined && !depths.includes(data.depth as typeof depths[number])) || data.language !== 'pt-BR') throw new Error('Preferências inválidas.');
  const editorial = data.editorial === undefined ? undefined : parseEditorialSettings(data.editorial);
  const settings = data as unknown as WritingSettings;
  if (Object.keys(validateSettings(settings)).length) throw new Error('Informe assunto e tom personalizado quando necessário.');
  if (settings.blogSubtitle !== undefined && !settings.blogSubtitle.trim()) throw new Error('Informe o subtítulo do blog.');
  return { ...settings, subject: settings.subject.trim(), ...(settings.blogSubtitle !== undefined && { blogSubtitle: settings.blogSubtitle.trim() }), ...(editorial && { editorial }) };
}


export function parseWork(value: unknown): WorkEntry {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Trabalho inválido.');
  const w = value as WorkEntry;
  if (!uuidV4.test(w.id) || !['draft','waiting','queued','processing','success','error','cancelled','interrupted'].includes(w.state) || !['queued','a','b','done'].includes(w.stage) || !['codex','simulated'].includes(w.mode) || !Number.isFinite(Date.parse(w.createdAt)) || !Number.isFinite(Date.parse(w.updatedAt)) || typeof w.promptVersion !== 'string' || w.promptVersion.length > 60 || (w.error !== undefined && (typeof w.error !== 'string' || w.error.length > 1000)) || !Array.isArray(w.versions) || w.versions.length > 2) throw new Error('Trabalho inválido.');
  if (w.batchId !== undefined && (typeof w.batchId !== 'string' || !uuidV4.test(w.batchId))) throw new Error('Identificador de lote inválido.');
  const settings = parseSettings(w.settings);
  if (w.state === 'draft' && (w.versions.length || w.stage !== 'queued' || w.batchId)) throw new Error('Rascunho inválido.');
  if (w.state === 'waiting' && (!w.batchId || !settings.blogSubtitle || !settings.editorial || w.error !== undefined)) throw new Error('Trabalho de lote incompleto.');
  const versions = w.versions.map((v, i) => {
    if (!v || v.id !== (i === 0 ? 'a' : 'b') || typeof v.label !== 'string' || v.label.length > 100) throw new Error('Versão inválida.');
    return { id: v.id, label: v.label, ...parseArticle({ title: v.title, markdown: v.markdown }) };
  });
  if ((w.state === 'success' && (versions.length !== 2 || w.stage !== 'done')) || (w.state === 'waiting' && !((versions.length === 0 && w.stage === 'queued') || (versions.length === 1 && w.stage === 'b'))) || (w.state === 'queued' && (versions.length || w.stage !== 'queued')) || (w.state === 'processing' && !((w.stage === 'a' && versions.length === 0) || (w.stage === 'b' && versions.length === 1)))) throw new Error('Estado inconsistente.');
  const analysis = parseCriticalAnalysis(w.analysis ?? { state: 'not_started' });
  if (analysis.state !== 'not_started' && w.state !== 'success') throw new Error('Comparação exige versões concluídas.');
  const revision = parseRevisionTask(w.revision ?? { state: 'not_started' });
  if (revision.state !== 'not_started' && (w.state !== 'success' || analysis.state !== 'success')) throw new Error('Revisão exige comparação concluída.');
  const instagram = w.instagram === undefined ? undefined : parseInstagramTask(w.instagram, w.id);
  if (instagram && revision.state !== 'success') throw new Error('Legenda exige a Versão C concluída.');
  const editorialSummary = w.editorialSummary === undefined ? undefined : parseEditorialSummary(w.editorialSummary);
  return { id: w.id, createdAt: w.createdAt, updatedAt: w.updatedAt, mode: w.mode, settings, state: w.state, stage: w.stage, versions, promptVersion: w.promptVersion, analysis, revision, ...(instagram && { instagram }), ...(w.batchId && { batchId: w.batchId }), ...(editorialSummary && { editorialSummary }), ...(w.error ? { error: w.error } : {}) };
}
