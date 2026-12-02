// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { comparisonLengthGuide, comparisonPrompt, comparisonPromptVersion } from '../server/codex/comparison-prompt';
import { criticalSections, parseCriticalOutput } from '../shared/critical';
import { completedWork } from './helpers/critical-fixtures';
import { blogSettings } from '../shared/editorial';

function input(a: number, b: number) {
  const work = completedWork();
  work.versions[0] = { ...work.versions[0], title: 'Leitura', markdown: Array(a - 1).fill('palavra').join(' ') };
  work.versions[1] = { ...work.versions[1], title: 'Leitura', markdown: Array(b - 1).fill('palavra').join(' ') };
  return { settings: work.settings, versions: [work.versions[0], work.versions[1]] as [typeof work.versions[0], typeof work.versions[1]] };
}
describe('Marco 3.1 — proporcionalidade do comparador', () => {
  it.each([[300,'conciso'],[301,'intermediário'],[1000,'intermediário'],[1001,'aprofundado']] as const)('usa %s palavras como referência %s', (words, level) => {
    const data = input(words, 100);
    expect(comparisonLengthGuide(data.versions)).toEqual({ counts: [words, 100], level });
    expect(comparisonPrompt(data)).toContain(`Perfil inicial: ${level}`);
  });
  it('não soma A e B para transformar dois textos breves em um relatório extenso', () => {
    const data = input(300, 300);
    expect(comparisonLengthGuide(data.versions).level).toBe('conciso');
    const prompt = comparisonPrompt(data);
    expect(prompt).toContain('sem somar A e B');
    expect(prompt).toContain('uma ou duas frases por seção quando suficientes');
    expect(prompt).toContain('Esses limites são orientativos, não rígidos');
    expect(prompt).toContain('não elimine críticas relevantes apenas para reduzir o tamanho');
    expect(prompt).toContain('sem repetir a explicação');
    expect(prompt).toContain('Não declare verificação externa');
    expect(prompt).toContain('Não invente citações');
    expect(comparisonPromptVersion).toBe('comparador-pt-BR-v3');
  });
  it('avalia a faixa solicitada usando contagens sem bibliografia', () => {
    const data = input(799, 801);
    data.settings = { ...data.settings, editorial: blogSettings('short') };
    data.versions[0].markdown += '\n\n## Referências\n\nUm livro de exemplo.';
    const prompt = comparisonPrompt(data);
    expect(prompt).toContain('A tem 799 palavras; B tem 801 palavras');
    expect(prompt).toContain('extensão solicitada de 500 a 800 palavras');
    expect(prompt).toContain('Diferenças mínimas de contagem não são, por si só, problemas editoriais relevantes');
  });
  it('o maior texto prevalece em pares assimétricos, incluindo acentos e pontuação', () => {
    expect(comparisonLengthGuide(input(100, 1001).versions).level).toBe('aprofundado');
    const data = input(100, 100); data.versions[0].title = 'Saúde e leitura'; data.versions[0].markdown = 'Reflexão, atenção; hipótese. Português!';
    expect(comparisonLengthGuide(data.versions).counts[0]).toBe(7);
  });
  it('aceita relatório conciso com todas as seções e mantém rejeição de seções incompletas', () => {
    const short = Object.fromEntries(criticalSections.map(([key]) => [key, 'Sem diferença substantiva neste ponto; não há base para uma crítica adicional.']));
    const report = parseCriticalOutput(short);
    expect(report.split(/^## /m)).toHaveLength(9);
    expect(report.split(/\s+/).length).toBeLessThan(200);
    expect(() => parseCriticalOutput({ ...short, conclusion: '' })).toThrow();
  });
});
