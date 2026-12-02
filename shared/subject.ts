import type { WorkEntry } from './contracts.js';

export type EditorialSummary = [string, string, string];
export const summarySentenceLimit = 300;

export function parseEditorialSummary(value: unknown): EditorialSummary | undefined {
  if (!Array.isArray(value) || value.length !== 3) throw new Error('Informe exatamente três linhas de resumo.');
  const lines = Array.from(value, line => {
    if (typeof line !== 'string' || line.length > summarySentenceLimit || /[\p{Cc}\p{Cs}\u2028\u2029]/u.test(line)) {
      throw new Error('Use até 300 caracteres por frase, em uma única linha.');
    }
    return line.trim();
  });
  if (lines.every(line => !line)) return undefined;
  if (lines.some(line => !line)) throw new Error('Preencha as três frases ou deixe todas em branco.');
  return lines as EditorialSummary;
}

export function workHasActiveTask(work: WorkEntry) {
  return [work.state, work.analysis?.state, work.revision?.state, work.instagram?.state]
    .some(state => state === 'queued' || state === 'processing');
}
