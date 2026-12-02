import { criticalSections, parseCriticalOutput, type CriticalOutput } from '../../shared/critical';
import type { WorkEntry, WritingSettings } from '../../shared/contracts';
export const comparisonSettings: WritingSettings = { subject: 'Hábitos de leitura', context: 'Ensaio breve, sem pesquisa externa.', tone: 'Ensaístico', customTone: '', formality: 'Acessível', depth: 'Breve', audience: 'Leitores adultos', language: 'pt-BR' };
export const criticalOutput: CriticalOutput = Object.fromEntries(criticalSections.map(([key, title]) => [key, `Relatório simulado: ${title}. Este conteúdo de teste identifica as limitações dos exemplos sem afirmar verificação externa de fontes.`])) as CriticalOutput;
export const criticalReport = parseCriticalOutput(criticalOutput);
export function completedWork(): WorkEntry {
  const now = new Date().toISOString();
  return { id: crypto.randomUUID(), createdAt: now, updatedAt: now, mode: 'simulated', state: 'success', stage: 'done', settings: { ...comparisonSettings }, promptVersion: 'editor-pt-BR-v1', versions: [
    { id: 'a', label: 'Redação independente', title: 'Uma rotina de leitura', markdown: '## O intervalo\n\nReservar alguns minutos para a leitura pode ajudar a construir uma rotina, conforme a disponibilidade de cada pessoa.' },
    { id: 'b', label: 'Redação independente', title: 'O hábito de ler', markdown: '## A escolha\n\nEscolher um texto próximo aos interesses do leitor é uma possibilidade para iniciar uma rotina de leitura sem impor um ritmo único.' },
  ] };
}
