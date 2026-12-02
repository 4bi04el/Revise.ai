import type { ArticleVersion, WritingSettings } from './contracts.js';

export const criticalSections = [
  ['synthesis', 'Síntese editorial'],
  ['briefing', 'Atendimento ao briefing'],
  ['versionA', 'Análise da Versão A'],
  ['versionB', 'Análise da Versão B'],
  ['argumentation', 'Comparação argumentativa'],
  ['verification', 'Afirmações que exigem verificação'],
  ['revisions', 'Recomendações de revisão'],
  ['conclusion', 'Conclusão'],
] as const;
export type CriticalOutput = Record<typeof criticalSections[number][0], string>;
export interface ComparisonInput { settings: WritingSettings; versions: [ArticleVersion, ArticleVersion] }
export interface CriticalAnalysis {
  state: 'not_started' | 'queued' | 'processing' | 'success' | 'error' | 'cancelled';
  createdAt?: string;
  updatedAt?: string;
  mode?: 'codex' | 'simulated';
  promptVersion?: string;
  report?: string;
  error?: string;
}

export function validateCriticalMarkdown(value: unknown): string {
  if (typeof value !== 'string' || value.length > 60000 || !value.startsWith('# Comparação crítica\n\n')) throw new Error('Relatório inválido.');
  const headings = [...value.matchAll(/^## (.+)$/gm)].map(match => match[1]);
  if (headings.join('|') !== criticalSections.map(([, title]) => title).join('|')) throw new Error('Seções incompletas.');
  const bodies = value.split(/^## .+$/m).slice(1);
  if (bodies.some(body => body.trim().length < 40) || [...value.matchAll(/^# /gm)].length !== 1) throw new Error('Relatório incompleto.');
  return value;
}

export function parseCriticalOutput(value: unknown): string {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Resposta inválida.');
  const data = value as Record<string, unknown>;
  if (Object.keys(data).sort().join('|') !== criticalSections.map(([key]) => key).sort().join('|')) throw new Error('Resposta incompleta.');
  const sections = criticalSections.map(([key, title]) => {
    const body = data[key];
    if (typeof body !== 'string' || body.trim().length < 40 || body.length > 10000) throw new Error('Seção incompleta.');
    return `## ${title}\n\n${body.trim()}`;
  });
  return validateCriticalMarkdown(`# Comparação crítica\n\n${sections.join('\n\n')}`);
}

export function parseCriticalAnalysis(value: unknown): CriticalAnalysis {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Estado de comparação inválido.');
  const a = value as CriticalAnalysis;
  if (a.state === 'not_started') {
    if (Object.keys(a).length !== 1) throw new Error('Comparação não iniciada com dados inesperados.');
    return { state: 'not_started' };
  }
  if (!['queued','processing','success','error','cancelled'].includes(a.state) || !Number.isFinite(Date.parse(a.createdAt ?? '')) || !Number.isFinite(Date.parse(a.updatedAt ?? '')) || !['codex','simulated'].includes(a.mode ?? '') || typeof a.promptVersion !== 'string' || !a.promptVersion || a.promptVersion.length > 60) throw new Error('Metadados de comparação inválidos.');
  if (a.state === 'success') {
    if (a.error !== undefined) throw new Error('Conclusão inconsistente.');
    validateCriticalMarkdown(a.report);
  } else if (a.report !== undefined) throw new Error('Relatório parcial não permitido.');
  if (['error','cancelled'].includes(a.state) && (typeof a.error !== 'string' || !a.error.trim() || a.error.length > 1000)) throw new Error('Erro da comparação inválido.');
  if (['queued','processing'].includes(a.state) && a.error !== undefined) throw new Error('Erro inesperado durante execução.');
  return { state: a.state, createdAt: a.createdAt, updatedAt: a.updatedAt, mode: a.mode, promptVersion: a.promptVersion, ...(a.report !== undefined ? { report: a.report } : {}), ...(a.error !== undefined ? { error: a.error } : {}) };
}
