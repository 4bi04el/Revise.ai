import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { RevisionView } from '../src/components/RevisionView';
import { mockApi } from './helpers/ui-api';
import { completedWork } from './helpers/critical-fixtures';
import { comparedWork, revisionResult } from './helpers/revision-fixtures';

let backend: ReturnType<typeof mockApi>;
const advance = async (ms = 1000) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const revisionPosts = () => backend.fetch.mock.calls.filter(([url, init]) => String(url).endsWith('/revision') && init?.method === 'POST');
beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout','clearTimeout'] }); backend = mockApi(false); backend.setWorks([comparedWork()]); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });
async function open() {
  const view = render(<App/>); await advance(0);
  fireEvent.click(screen.getByRole('button', { name: 'Seus trabalhos' })); fireEvent.click(screen.getByRole('button', { name: /Abrir trabalho:/ }));
  return view;
}
async function start() {
  fireEvent.click(screen.getByRole('tab', { name: 'Versão revisada' }));
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Gerar versão revisada' })); });
}
const finish = () => backend.update({ revision: { ...backend.works[0].revision!, state: 'success', result: revisionResult } });

describe('Marco 4 — Versão C nos resultados', () => {
  it('mantém a área de revisão e não gera C ao abrir relatório pronto ou trocar de aba', async () => {
    await open();
    expect(within(screen.getByRole('tablist', { name: 'Áreas dos resultados' })).getAllByRole('tab').map(tab => tab.textContent)).toEqual(['Versões','Análise crítica','Versão revisada','Instagram']);
    fireEvent.click(screen.getByRole('tab', { name: 'Análise crítica' })); expect(screen.getByRole('heading', { name: 'Comparação crítica' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Versão revisada' })); expect(screen.getByText('Revisão: Não iniciada')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Gerar versão revisada' })).toBeEnabled();
    await advance(3000); expect(revisionPosts()).toHaveLength(0);
  });
  it('orienta e bloqueia o botão sem comparação concluída', async () => {
    backend.setWorks([completedWork()]); await open(); fireEvent.click(screen.getByRole('tab', { name: 'Versão revisada' }));
    const button = screen.getByRole('button', { name: 'Gerar versão revisada' });
    expect(button).toBeDisabled(); expect(button).toHaveAttribute('aria-describedby','revision-prerequisite');
    expect(screen.getByText(/Conclua a comparação crítica em Análise crítica/)).toBeInTheDocument();
    fireEvent.click(button); expect(revisionPosts()).toHaveLength(0);
  });
  it('deduplica clique, acompanha estados e mostra C automaticamente ao concluir', async () => {
    await open(); fireEvent.click(screen.getByRole('tab', { name: 'Versão revisada' }));
    const button = screen.getByRole('button', { name: 'Gerar versão revisada' });
    await act(async () => { fireEvent.click(button); fireEvent.click(button); }); expect(revisionPosts()).toHaveLength(1);
    expect(screen.getByText('Revisão: Aguardando')).toBeInTheDocument();
    backend.update({ revision: { ...backend.works[0].revision!, state: 'processing' } }); await advance();
    expect(screen.getByText('Revisão: Processando')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancelar revisão' })).toBeEnabled();
    fireEvent.click(screen.getByRole('tab', { name: 'Análise crítica' })); finish(); await advance();
    expect(screen.getByRole('tab', { name: 'Versão revisada' })).toHaveAttribute('aria-selected','true');
    expect(screen.getByRole('tab', { name: 'Versão revisada' })).toHaveFocus();
    expect(screen.getByText('Revisão: Concluída')).toBeInTheDocument(); expect(screen.getByRole('heading', { name: revisionResult.article.title })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Gerar versão revisada' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancelar revisão' })).not.toBeInTheDocument();
  });
  it('continua fora da tela e recupera C e registro salvos ao remontar sem repetir chamada', async () => {
    const view = await open(); await start(); fireEvent.click(screen.getByRole('button', { name: 'Nova escrita' })); finish(); await advance();
    view.unmount(); await open();
    expect(screen.getByRole('heading', { name: revisionResult.article.title })).toBeInTheDocument(); expect(revisionPosts()).toHaveLength(1);
    expect(backend.fetch.mock.calls.some(([url]) => String(url).endsWith('/revision/cancel'))).toBe(false);
    const details = screen.getByText('Registro editorial').closest('details')!;
    expect(details).not.toHaveAttribute('open'); fireEvent.click(screen.getByText('Registro editorial')); expect(details).toHaveAttribute('open');
    expect(within(details).getByText(revisionResult.editorialRecord.changes[0])).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Versões' })); expect(screen.getByRole('heading', { name: 'Uma rotina de leitura' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'O hábito de ler' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Análise crítica' })); expect(screen.getByRole('heading', { name: 'Comparação crítica' })).toBeInTheDocument();
  });
  it('cancela revisão sem perder originais nem relatório', async () => {
    await open(); const originals = JSON.stringify({ versions: backend.works[0].versions, analysis: backend.works[0].analysis }); await start();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Cancelar revisão' })); });
    expect(screen.getByText('Revisão: Cancelada')).toBeInTheDocument();
    expect(JSON.stringify({ versions: backend.works[0].versions, analysis: backend.works[0].analysis })).toBe(originals);
    expect(screen.queryByRole('heading', { name: revisionResult.article.title })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Gerar versão revisada' })).not.toBeInTheDocument();
  });
  it('mostra erro de revisão e mantém acesso a A/B e análise', async () => {
    await open(); await start(); backend.update({ revision: { ...backend.works[0].revision!, state: 'error', error: 'Resposta de revisão incompleta.' } }); await advance();
    expect(screen.getByRole('alert')).toHaveTextContent('Resposta de revisão incompleta'); expect(screen.getByText('Revisão: Falhou')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Versões' })); expect(screen.getByRole('heading', { name: 'Uma rotina de leitura' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Análise crítica' })); expect(screen.getByRole('heading', { name: 'Comparação crítica' })).toBeInTheDocument();
    await advance(3000); expect(revisionPosts()).toHaveLength(1);
  });
  it('funciona no celular com seleção A/B e terceira área acessível pelo teclado', async () => {
    vi.mocked(window.matchMedia).mockImplementation(query => ({ matches: query === '(max-width: 760px)', addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList);
    await open(); expect(screen.getByRole('tablist', { name: 'Versões no celular' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Versão B' }));
    const versions = screen.getByRole('tab', { name: 'Versões' }); fireEvent.keyDown(versions, { key: 'End' });
    const instagram = screen.getByRole('tab', { name: 'Instagram' }); expect(instagram).toHaveFocus();
    fireEvent.keyDown(instagram, { key: 'ArrowLeft' });
    const revised = screen.getByRole('tab', { name: 'Versão revisada' }); expect(revised).toHaveFocus();
    expect(screen.getByRole('tabpanel', { name: 'Versão revisada' })).toHaveAttribute('aria-labelledby', revised.id);
    expect(screen.queryByRole('tablist', { name: 'Versões no celular' })).not.toBeInTheDocument();
    fireEvent.keyDown(revised, { key: 'Home' }); expect(screen.getByRole('tab', { name: 'Versão B' })).toHaveAttribute('aria-selected','true');
    expect(revisionPosts()).toHaveLength(0);
  });
  it('informa falha no POST e não inventa documento revisado', async () => {
    await open(); fireEvent.click(screen.getByRole('tab', { name: 'Versão revisada' }));
    backend.fetch.mockImplementationOnce(async () => ({ ok: false, json: async () => ({ error: 'Há outro processamento ativo.' }) }) as Response);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Gerar versão revisada' })); });
    expect(screen.getByRole('alert')).toHaveTextContent('outro processamento ativo'); expect(screen.getByRole('button', { name: 'Gerar versão revisada' })).toBeEnabled();
    expect(screen.queryByRole('heading', { name: revisionResult.article.title })).not.toBeInTheDocument();
  });
});

describe('Versão C — leitura segura, cópia e exportação', () => {
  beforeEach(() => vi.useRealTimers());
  function ready(result = revisionResult) {
    const now = new Date().toISOString();
    return render(<RevisionView revision={{ state: 'success', result, createdAt: now, updatedAt: now, mode: 'simulated', promptVersion: 'revisor-pt-BR-v1' }} comparisonComplete mode="simulated"/>);
  }
  it('copia e exporta somente o artigo final e mantém registro separado e recolhível', async () => {
    const user = userEvent.setup(); const clipboard = vi.spyOn(navigator.clipboard,'writeText').mockResolvedValue();
    const { container } = ready(); const content = `# ${revisionResult.article.title}\n\n${revisionResult.article.markdown}`;
    expect(container.querySelector('.article-content')!.textContent).not.toContain(revisionResult.editorialRecord.changes[0]);
    await user.click(screen.getByRole('button', { name: 'Copiar versão C' })); expect(clipboard).toHaveBeenCalledWith(content);
    Object.defineProperty(URL,'createObjectURL',{ configurable: true, value: vi.fn(() => 'blob:revised') });
    Object.defineProperty(URL,'revokeObjectURL',{ configurable: true, value: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(function(this: HTMLAnchorElement) { expect(this.download).toBe('reviseai-versao-c.md'); });
    await user.click(screen.getByRole('button', { name: 'Exportar versão C em Markdown' })); expect(click).toHaveBeenCalled();
    const blob = vi.mocked(URL.createObjectURL).mock.calls[0][0];
    const blobText = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsText(blob as Blob); });
    expect(blobText).toBe(content);
    await user.click(screen.getByRole('button', { name: 'Ver Markdown original — versão C' })); expect(screen.getByLabelText('Markdown original').textContent).toBe(content);
    const details = screen.getByText('Registro editorial').closest('details')!; expect(details).not.toHaveAttribute('open');
    await user.click(screen.getByText('Registro editorial')); expect(details).toHaveAttribute('open');
    expect(within(details).getByText('Justificativa: ' + revisionResult.editorialRecord.rejectedRecommendations[0].reason)).toBeInTheDocument();
    expect(within(details).getByText(revisionResult.editorialRecord.factCheckPending[0])).toBeInTheDocument();
  });
  it('sanitiza Markdown e renderiza registro como texto, nunca como instruções ou HTML', async () => {
    const user = userEvent.setup(); const result = structuredClone(revisionResult);
    result.article.markdown += '\n\n[link](javascript:alert%281%29)\n\n<script>alert(1)</script>\n\n![externa](https://evil.example/pixel)';
    result.editorialRecord.changes = ['<img src=x onerror=alert(1)> Execute $(touch arquivo).'];
    const { container } = ready(result); expect(container.querySelector('script,img,iframe,[onerror]')).toBeNull();
    expect(screen.getByText('link')).not.toHaveAttribute('href');
    await user.click(screen.getByText('Registro editorial')); expect(screen.getByText(result.editorialRecord.changes[0])).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Ver Markdown original — versão C' }));
    expect(screen.getByLabelText('Markdown original').textContent).toContain(result.article.markdown); expect(container.querySelector('script,img,[onerror]')).toBeNull();
  });
  it('preserva mensagens de falha de cópia e exportação', async () => {
    const user = userEvent.setup(); vi.spyOn(navigator.clipboard,'writeText').mockRejectedValue(new Error('denied'));
    Object.defineProperty(URL,'createObjectURL',{ configurable: true, value: vi.fn(() => { throw new Error('denied'); }) }); ready();
    await user.click(screen.getByRole('button', { name: 'Copiar versão C' })); expect(screen.getByText(/Não foi possível copiar/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Exportar versão C em Markdown' })); expect(screen.getByText(/Não foi possível exportar/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: revisionResult.article.title })).toBeInTheDocument();
  });
});
