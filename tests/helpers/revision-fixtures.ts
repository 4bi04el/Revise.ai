import { parseRevisionOutput } from '../../shared/revision';
import { completedWork, criticalReport } from './critical-fixtures';
export const revisionOutput = {
  title: 'Leitura com intenção',
  markdown: '## Construir uma rotina\n\nEscolha um texto que desperte seu interesse e reserve um intervalo possível para ler. O ritmo pode variar conforme a rotina e as preferências de cada pessoa.',
  editorialRecord: {
    changes: ['Reorganizada a progressão para apresentar uma ação concreta e preservar as ressalvas.'],
    fromA: ['A proposta de reservar um intervalo para a leitura.'],
    fromB: ['A atenção aos interesses e ao ritmo de cada leitor.'],
    appliedRecommendations: ['Tornar a orientação concreta sem transformar possibilidades em certezas.'],
    rejectedRecommendations: [{ recommendation: 'Tratar a voz ensaística como erro factual.', reason: 'Trata-se de uma diferença estilística legítima, coerente com o briefing.' }],
    factCheckPending: ['Benefícios gerais de uma rotina de leitura exigem fontes antes de serem afirmados como fatos.'],
  },
};
export const revisionResult = parseRevisionOutput(revisionOutput);
export function comparedWork() {
  const work = completedWork();
  work.analysis = { state: 'success', report: criticalReport, createdAt: work.createdAt, updatedAt: work.updatedAt, mode: 'simulated', promptVersion: 'comparador-pt-BR-v2' };
  return work;
}
