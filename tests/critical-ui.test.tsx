import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { CriticalReport } from '../src/components/CriticalAnalysis';
import { mockApi } from './helpers/ui-api';
import { completedWork, criticalReport } from './helpers/critical-fixtures';

let backend: ReturnType<typeof mockApi>;
const advance = async (ms = 1000) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const comparisonPosts = () => backend.fetch.mock.calls.filter(([url, init]) => String(url).endsWith('/comparison') && init?.method === 'POST');
beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout','clearTimeout'] }); backend = mockApi(false); backend.setWorks([completedWork()]); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });
async function open() {
  const view = render(<App/>); await advance(0);
  fireEvent.click(screen.getByRole('button', { name: 'Seus trabalhos' }));
  fireEvent.click(screen.getByRole('button', { name: /Abrir trabalho:/ }));
  return view;
}
async function start() { fireEvent.click(screen.getByRole('tab', { name: 'Análise crítica' })); await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Comparar versões' })); }); }

describe('Comparação crítica na interface', () => {
  it('exibe versões e botão manual, sem iniciar chamadas automaticamente', async () => {
    await open();
    expect(screen.getByRole('heading', { name: 'Uma rotina de leitura' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'O hábito de ler' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Análise crítica' }));
    expect(screen.getByRole('button', { name: 'Comparar versões' })).toBeEnabled();
    expect(screen.queryByRole('heading', { name: 'Uma rotina de leitura' })).not.toBeInTheDocument();
    expect(screen.getByText('Comparação: Não iniciada')).toBeInTheDocument();
    await advance(3000); expect(comparisonPosts()).toHaveLength(0);
  });
  it('clique manual duplicado envia somente um POST e acompanha estados por polling', async () => {
    await open(); fireEvent.click(screen.getByRole('tab', { name: 'Análise crítica' })); const button = screen.getByRole('button', { name: 'Comparar versões' });
    await act(async () => { fireEvent.click(button); fireEvent.click(button); });
    expect(comparisonPosts()).toHaveLength(1);
    expect(screen.getByRole('tab', { name: 'Análise crítica' })).toHaveAttribute('aria-selected','true');
    expect(screen.getByText('Comparação: Aguardando')).toBeInTheDocument();
    backend.update({ analysis: { ...backend.works[0].analysis!, state: 'processing' } }); await advance();
    expect(screen.getByText('Comparação: Processando')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancelar comparação' })).toBeEnabled();
    backend.update({ analysis: { ...backend.works[0].analysis!, state: 'success', report: criticalReport } }); await advance();
    expect(screen.getByText('Comparação: Concluída')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Comparação crítica' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Comparar versões' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancelar comparação' })).not.toBeInTheDocument();
  });
  it('continua ao navegar e restaura relatório ao remontar sem nova chamada', async () => {
    const view = await open(); await start();
    fireEvent.click(screen.getByRole('button', { name: 'Nova escrita' }));
    backend.update({ analysis: { ...backend.works[0].analysis!, state: 'success', report: criticalReport } }); await advance();
    view.unmount(); await open();
    fireEvent.click(screen.getByRole('tab', { name: 'Análise crítica' }));
    expect(screen.getByRole('heading', { name: 'Comparação crítica' })).toBeInTheDocument();
    expect(comparisonPosts()).toHaveLength(1);
    expect(backend.fetch.mock.calls.some(([url]) => String(url).endsWith('/comparison/cancel'))).toBe(false);
  });
  it('cancela a comparação e mantém as versões acessíveis', async () => {
    await open(); const original = JSON.stringify(backend.works[0].versions); await start();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Cancelar comparação' })); });
    expect(screen.getByText('Comparação: Cancelada')).toBeInTheDocument();
    expect(JSON.stringify(backend.works[0].versions)).toBe(original);
    expect(backend.works[0].state).toBe('success');
    fireEvent.click(screen.getByRole('tab', { name: 'Versões' }));
    expect(screen.getByRole('heading', { name: 'Uma rotina de leitura' })).toBeInTheDocument();
  });
  it('informa erro do comparador sem apagar versões nem oferecer regeneração automática', async () => {
    await open(); await start();
    backend.update({ analysis: { ...backend.works[0].analysis!, state: 'error', error: 'O comparador não entregou uma resposta completa.' } }); await advance();
    expect(screen.getByRole('alert')).toHaveTextContent('não entregou uma resposta completa');
    expect(screen.getByText('Comparação: Falhou')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Versões' }));
    expect(screen.getByRole('heading', { name: 'O hábito de ler' })).toBeInTheDocument();
    await advance(3000); expect(comparisonPosts()).toHaveLength(1);
  });
  it('mantém navegação por abas acessível, incluindo Home, End e setas', async () => {
    await open();
    const tabA = screen.getByRole('tab', { name: 'Versões' });
    fireEvent.keyDown(tabA, { key: 'ArrowRight' });
    const analysis = screen.getByRole('tab', { name: 'Análise crítica' });
    expect(analysis).toHaveFocus(); expect(analysis).toHaveAttribute('aria-controls','panel-analysis');
    expect(screen.getByRole('tabpanel', { name: 'Análise crítica' })).toHaveTextContent('não é iniciada automaticamente');
    const revised = screen.getByRole('tab', { name: 'Versão revisada' });
    fireEvent.keyDown(analysis, { key: 'ArrowRight' }); expect(revised).toHaveFocus();
    const instagram = screen.getByRole('tab', { name: 'Instagram' });
    fireEvent.keyDown(revised, { key: 'ArrowRight' }); expect(instagram).toHaveFocus();
    fireEvent.keyDown(instagram, { key: 'ArrowRight' }); expect(tabA).toHaveFocus();
    fireEvent.keyDown(tabA, { key: 'ArrowLeft' }); expect(instagram).toHaveFocus();
    fireEvent.keyDown(instagram, { key: 'ArrowLeft' }); expect(revised).toHaveFocus();
    fireEvent.keyDown(revised, { key: 'ArrowLeft' }); expect(analysis).toHaveFocus();
    fireEvent.keyDown(analysis, { key: 'Home' }); expect(tabA).toHaveFocus();
    expect(comparisonPosts()).toHaveLength(0);
  });
  it('falha no POST informa o problema e não inventa estado de sucesso', async () => {
    await open();
    backend.fetch.mockImplementationOnce(async () => ({ ok: false, json: async () => ({ error: 'Há um processamento ativo.' }) }) as Response);
    await start(); expect(screen.getByRole('alert')).toHaveTextContent('processamento ativo');
    expect(screen.getByRole('button', { name: 'Comparar versões' })).toBeEnabled();
    expect(screen.queryByRole('heading', { name: 'Comparação crítica' })).not.toBeInTheDocument();
  });
});

describe('Relatório Markdown seguro, cópia e exportação', () => {
  beforeEach(() => vi.useRealTimers());
  it('copia e exporta o relatório completo com nome fixo, sem dados da versão no caminho', async () => {
    const user = userEvent.setup(); const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    render(<CriticalReport markdown={criticalReport}/>);
    await user.click(screen.getByRole('button', { name: 'Copiar análise crítica' }));
    expect(clipboard).toHaveBeenCalledWith(criticalReport); expect(screen.getByRole('status')).toHaveTextContent('Análise copiada');
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:report') });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function(this: HTMLAnchorElement) { expect(this.download).toBe('reviseai-comparacao-critica.md'); });
    await user.click(screen.getByRole('button', { name: 'Exportar análise crítica em Markdown' }));
    expect(click).toHaveBeenCalled(); expect(URL.createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
    expect(screen.getByRole('status')).toHaveTextContent('Relatório Markdown exportado');
    await user.click(screen.getByRole('button', { name: 'Ver Markdown original da análise' }));
    expect(screen.getByLabelText('Markdown original da análise').textContent).toBe(criticalReport);
  });
  it('sanitiza HTML e links perigosos e mantém conteúdo malicioso inerte no original', async () => {
    const user = userEvent.setup();
    const markdown = criticalReport + '\n\n[link](javascript:alert%281%29)\n\n<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n![externa](https://evil.example/pixel)\n\n' + 'palavralonga'.repeat(200);
    const { container } = render(<CriticalReport markdown={markdown}/>);
    const content = container.querySelector('.article-content')!;
    expect(content.querySelector('script,img,iframe,svg,[onerror]')).toBeNull();
    expect(screen.getByText('link')).not.toHaveAttribute('href');
    await user.click(screen.getByRole('button', { name: 'Ver Markdown original da análise' }));
    expect(screen.getByLabelText('Markdown original da análise').textContent).toBe(markdown);
    expect(content.querySelector('script,img,[onerror]')).toBeNull();
  });
  it('informa falhas de copiar/exportar sem perder o relatório', async () => {
    const user = userEvent.setup(); vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => { throw new Error('denied'); }) });
    render(<CriticalReport markdown={criticalReport}/>);
    await user.click(screen.getByRole('button', { name: 'Copiar análise crítica' }));
    expect(screen.getByRole('status')).toHaveTextContent('Não foi possível copiar');
    await user.click(screen.getByRole('button', { name: 'Exportar análise crítica em Markdown' }));
    expect(screen.getByRole('status')).toHaveTextContent('Não foi possível exportar');
    expect(screen.getByRole('heading', { name: 'Conclusão' })).toBeInTheDocument();
  });
});
