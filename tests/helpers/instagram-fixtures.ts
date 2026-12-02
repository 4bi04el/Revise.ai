import type { WorkEntry } from '../../shared/contracts';
import { comparedWork, revisionResult } from './revision-fixtures';

export const instagramDraft = { paragraphs: [
  'Uma rotina de leitura pode começar com um texto que desperte interesse e um intervalo que caiba no dia.',
  'A escolha do ritmo depende da rotina e das preferências de cada pessoa.',
] };

export function revisedWork(): WorkEntry {
  const work = comparedWork();
  const result = structuredClone(revisionResult);
  result.article.markdown = `*Uma pausa que caiba no dia*\n\n${result.article.markdown}`;
  return {
    ...work,
    revision: {
      state: 'success', createdAt: work.createdAt, updatedAt: work.updatedAt,
      mode: 'simulated', promptVersion: 'revisor-pt-BR-v1', result,
    },
  };
}
