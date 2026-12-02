import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { parseSettings, parseWork } from '../shared/contracts';
import { blogSettings, type BlogPreset } from '../shared/editorial';
import { countArticleWords } from '../shared/word-count';
import { WritingForm } from '../src/components/WritingForm';
import { Results } from '../src/pages/Results';
import { comparedWork, revisionResult } from './helpers/revision-fixtures';

describe('Marco 4.1 — formulário e contrato Blog', () => {
  it.each([
    ['short', '500 a 800 palavras'],
    ['standard', '900 a 1.400 palavras'],
    ['in_depth', '1.500 a 2.200 palavras'],
  ] as const)('envia o preset %s e exibe sua faixa', async (preset, range) => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<WritingForm onSubmit={onSubmit}/>);
    const length = screen.getByLabelText('Extensão do texto');
    expect(screen.getByLabelText('Formato')).toHaveDisplayValue('Blog');
    expect(length).toHaveDisplayValue('Padrão');
    expect(length).toHaveAccessibleDescription('900 a 1.400 palavras');
    if (preset !== 'standard') await user.selectOptions(length, preset);
    expect(length).toHaveAccessibleDescription(range);
    expect(screen.queryByLabelText('Profundidade')).not.toBeInTheDocument();
    await user.type(screen.getByLabelText(/Sobre o que/), 'Leitura');
    await user.selectOptions(screen.getByLabelText('Tom de voz'), 'Ensaístico');
    await user.selectOptions(screen.getByLabelText('Formalidade'), 'Técnica');
    await user.type(screen.getByLabelText(/Para quem/), 'Estudantes');
    await user.click(screen.getByRole('button', { name: 'Gerar duas versões' }));
    expect(parseSettings(onSubmit.mock.calls[0][0])).toMatchObject({
      subject: 'Leitura', tone: 'Ensaístico', formality: 'Técnica', audience: 'Estudantes', editorial: blogSettings(preset),
    });
  });

  it('rejeita configurações divergentes dos presets versionados', () => {
    const { settings } = comparedWork();
    const editorial = blogSettings('short');
    for (const invalid of [
      { ...editorial, format: 'outro' }, { ...editorial, preset: 'constructor' },
      { ...editorial, minWords: 100 }, { ...editorial, maxWords: 900 },
      { ...editorial, version: 'blog-v2' }, { ...editorial, extra: 'campo' }, null,
    ]) {
      expect(() => parseSettings({ ...settings, editorial: invalid })).toThrow('Formato ou extensão do texto inválidos.');
    }
  });

  it('lê trabalhos antigos sem alterar A, B, C ou a comparação', () => {
    const work = revisedWork();
    const restored = parseWork(JSON.parse(JSON.stringify(work)));
    expect(restored.settings).toEqual(work.settings);
    expect(restored.settings.editorial).toBeUndefined();
    expect(restored.versions).toEqual(work.versions);
    expect(restored.analysis).toEqual(work.analysis);
    expect(restored.revision).toEqual(work.revision);
    expect(restored.state).toBe('success');
    render(<Results work={{ ...restored, state: 'success' }} onBack={() => {}}/>);
    const panel = screen.getByRole('tabpanel', { name: 'Versão revisada' });
    expect(within(panel).getByText(/^\d+ palavras$/)).toBeInTheDocument();
    expect(within(panel).queryByText(/Faixa solicitada/)).not.toBeInTheDocument();
  });
});

describe('Contagem de palavras do artigo', () => {
  it('conta título, subtítulo, seções, rótulos de links e texto em português', () => {
    const markdown = [
      '---\nautor: Equipe de teste\n---',
      '*Subtítulo descritivo*',
      '## Saúde pública',
      '### Dúvidas comuns',
      'A [atenção básica](https://example.org/destino) é essencial.',
      '- Leia [orientações úteis][guia].',
      '[guia]: https://example.org/guia "Título do destino"',
      'https://example.org/isolada <https://example.org/automatica> www.example.org',
      '<!-- comentário técnico ignorado -->',
      '```js\nconst codigo = 42\n```',
      '## Referências bibliográficas',
      '### Livros de referência',
      'Autor e título excluídos.',
      '## Próximos passos',
      'Continue lendo.',
    ].join('\n\n');
    expect(countArticleWords({ title: 'Atenção à saúde', markdown })).toBe(21);
  });

  it('preserva o texto entre separadores e reconhece títulos Setext', () => {
    expect(countArticleWords({ title: 'Título', markdown: '---\n\nCorpo do artigo\n\n---\n\nBibliografia\n===\n\nReferência omitida.' })).toBe(4);
  });

  it('mostra a contagem, a faixa e avisos específicos em A, B e C', async () => {
    const user = userEvent.setup();
    const work = revisedWork('short');
    work.versions[0] = { ...work.versions[0], title: 'Abaixo', markdown: words(498) };
    work.versions[1] = { ...work.versions[1], title: 'Dentro', markdown: words(499) };
    work.revision.result.article = { ...work.revision.result.article, title: 'Acima', markdown: words(800) };
    render(<Results work={work} onBack={() => {}}/>);

    const revised = within(screen.getByRole('tabpanel', { name: 'Versão revisada' }));
    expect(revised.getByText('801 palavras')).toBeInTheDocument();
    expect(revised.getByText('Faixa solicitada · 500 a 800 palavras')).toBeInTheDocument();
    expect(revised.getByText('Fora da faixa solicitada')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Versões' }));
    const a = within(document.getElementById('panel-a')!);
    const b = within(document.getElementById('panel-b')!);
    expect(a.getByText('499 palavras')).toBeInTheDocument();
    expect(a.getByText('Faixa solicitada · 500 a 800 palavras')).toBeInTheDocument();
    expect(a.getByText('Fora da faixa solicitada')).toBeInTheDocument();
    expect(b.getByText('500 palavras')).toBeInTheDocument();
    expect(b.getByText('Faixa solicitada · 500 a 800 palavras')).toBeInTheDocument();
    expect(b.queryByText('Fora da faixa solicitada')).not.toBeInTheDocument();
  });
});

function revisedWork(preset?: BlogPreset) {
  const work = comparedWork();
  if (preset) work.settings = { ...work.settings, editorial: blogSettings(preset) };
  return {
    ...work,
    state: 'success' as const,
    revision: {
      state: 'success' as const,
      result: structuredClone(revisionResult),
      createdAt: work.createdAt,
      updatedAt: work.updatedAt,
      mode: work.mode,
      promptVersion: 'revisor-pt-BR-v1',
    },
  };
}

function words(length: number) {
  return Array(length).fill('palavra').join(' ');
}
