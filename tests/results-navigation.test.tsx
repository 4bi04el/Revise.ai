import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Results } from '../src/pages/Results';
import { completedWork, criticalReport } from './helpers/critical-fixtures';
import { readFileSync } from 'node:fs';
const styles = readFileSync('src/styles/global.css', 'utf8');

function viewport(initialMobile: boolean) {
  let change: () => void = () => {};
  const media = { matches: initialMobile, addEventListener: vi.fn((_event, listener) => { change = listener; }), removeEventListener: vi.fn() };
  vi.mocked(window.matchMedia).mockImplementation(query => query === '(max-width: 760px)' ? media as unknown as MediaQueryList : { matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() } as unknown as MediaQueryList);
  return (mobile: boolean) => act(() => { media.matches = mobile; change(); });
}
function setup() {
  const work = completedWork();
  work.analysis = { state: 'success', report: criticalReport, createdAt: work.createdAt, updatedAt: work.updatedAt, mode: 'simulated', promptVersion: 'comparador-pt-BR-v1' };
  const compare = vi.fn(async () => {});
  const view = render(<Results work={{ ...work, state: 'success' }} onBack={() => {}} onCompare={compare}/>);
  return { ...view, compare, work };
}
afterEach(() => { document.getElementById('navigation-test-styles')?.remove(); });

describe('Marco 3.1 — áreas de resultados e seleção móvel', () => {
  it('desktop tem quatro áreas principais e ambas as versões em duas colunas', () => {
    viewport(false);
    const style = document.createElement('style'); style.id = 'navigation-test-styles'; style.textContent = styles; document.head.append(style);
    const { container } = setup();
    const tabs = within(screen.getByRole('tablist', { name: 'Áreas dos resultados' }));
    expect(tabs.getAllByRole('tab').map(tab => tab.textContent)).toEqual(['Versões','Análise crítica','Versão revisada','Instagram']);
    expect(screen.queryByRole('tab', { name: /Versão [AB]/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('tablist', { name: 'Versões no celular' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Uma rotina de leitura' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'O hábito de ler' })).toBeVisible();
    const grid = getComputedStyle(container.querySelector('.article-grid')!);
    expect(grid.display).toBe('grid'); expect(grid.gridTemplateColumns).toBe('minmax(0,1fr) minmax(0,1fr)');
    const panels = container.querySelectorAll('.article-grid .article-panel');
    expect(panels).toHaveLength(2);
    for (const panel of panels) {
      expect(panel).not.toHaveAttribute('hidden');
      const label = panel.getAttribute('aria-labelledby')!;
      expect(document.getElementById(label)).toBeInTheDocument();
    }
  });
  it('as áreas alternam conteúdo de verdade e preservam o Markdown original de ambas', () => {
    viewport(false); const { compare } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Ver Markdown original — versão A' }));
    expect(screen.getByLabelText('Markdown original')).toHaveTextContent('O intervalo');
    fireEvent.click(screen.getByRole('tab', { name: 'Análise crítica' }));
    expect(screen.queryByRole('button', { name: 'Copiar versão A' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'O hábito de ler' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ver Markdown original da análise' }));
    expect(screen.getByLabelText('Markdown original da análise').textContent).toBe(criticalReport);
    fireEvent.click(screen.getByRole('tab', { name: 'Versões' }));
    expect(screen.getByLabelText('Markdown original')).toHaveTextContent('O intervalo');
    expect(screen.queryByRole('button', { name: 'Copiar análise crítica' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Análise crítica' }));
    expect(screen.getByLabelText('Markdown original da análise').textContent).toBe(criticalReport);
    expect(compare).not.toHaveBeenCalled();
  });
  it('celular alterna A/B em um grupo próprio com teclado e painéis corretamente rotulados', () => {
    viewport(true); setup();
    const tabs = within(screen.getByRole('tablist', { name: 'Versões no celular' }));
    const a = tabs.getByRole('tab', { name: 'Versão A' }); const b = tabs.getByRole('tab', { name: 'Versão B' });
    expect(a).toHaveAttribute('aria-selected','true'); expect(b).toHaveAttribute('tabindex','-1');
    expect(screen.getByRole('tabpanel', { name: 'Versão A' })).toBeVisible();
    expect(screen.queryByRole('tabpanel', { name: 'Versão B' })).not.toBeInTheDocument();
    fireEvent.keyDown(a, { key: 'End' }); expect(b).toHaveFocus(); expect(b).toHaveAttribute('aria-selected','true');
    expect(screen.getByRole('heading', { name: 'O hábito de ler' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Uma rotina de leitura' })).not.toBeInTheDocument();
    fireEvent.keyDown(b, { key: 'ArrowRight' }); expect(a).toHaveFocus();
    fireEvent.keyDown(a, { key: 'ArrowLeft' }); expect(b).toHaveFocus();
    fireEvent.keyDown(b, { key: 'Home' }); expect(a).toHaveFocus();
    fireEvent.click(b);
    fireEvent.click(screen.getByRole('tab', { name: 'Análise crítica' }));
    expect(screen.queryByRole('tablist', { name: 'Versões no celular' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Versões' })); expect(b).toHaveAttribute('aria-selected','true');
  });
  it('mudar do celular para desktop restaura A e B juntas, sem resetar o estado móvel', () => {
    const resize = viewport(true); setup();
    fireEvent.click(screen.getByRole('tab', { name: 'Versão B' }));
    resize(false);
    expect(screen.queryByRole('tab', { name: 'Versão B' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Uma rotina de leitura' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'O hábito de ler' })).toBeVisible();
    resize(true); expect(screen.getByRole('tab', { name: 'Versão B' })).toHaveAttribute('aria-selected','true');
  });
  it('abas principais têm roving tabindex, setas, Home/End e relações ARIA válidas', () => {
    viewport(false); setup();
    const versions = screen.getByRole('tab', { name: 'Versões' }); const analysis = screen.getByRole('tab', { name: 'Análise crítica' });
    for (const tab of [versions, analysis]) {
      const panel = document.getElementById(tab.getAttribute('aria-controls')!)!;
      expect(panel).toHaveAttribute('role','tabpanel'); expect(panel).toHaveAttribute('aria-labelledby', tab.id);
    }
    expect(versions).toHaveAttribute('tabindex','0'); expect(analysis).toHaveAttribute('tabindex','-1');
    fireEvent.keyDown(versions, { key: 'ArrowRight' }); expect(analysis).toHaveFocus();
    expect(analysis).toHaveAttribute('aria-selected','true'); expect(versions).toHaveAttribute('aria-selected','false');
    expect(document.getElementById('panel-versions')).toHaveAttribute('hidden');
    const revision = screen.getByRole('tab', { name: 'Versão revisada' });
    const panel = document.getElementById(revision.getAttribute('aria-controls')!)!;
    expect(panel).toHaveAttribute('aria-labelledby', revision.id);
    fireEvent.keyDown(analysis, { key: 'ArrowRight' }); expect(revision).toHaveFocus();
    const instagram = screen.getByRole('tab', { name: 'Instagram' });
    fireEvent.keyDown(revision, { key: 'ArrowRight' }); expect(instagram).toHaveFocus();
    fireEvent.keyDown(instagram, { key: 'ArrowRight' }); expect(versions).toHaveFocus();
    fireEvent.keyDown(versions, { key: 'End' }); expect(instagram).toHaveFocus();
    fireEvent.keyDown(instagram, { key: 'Home' }); expect(versions).toHaveFocus();
  });
});
