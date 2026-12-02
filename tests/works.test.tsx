import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { mockApi } from './helpers/ui-api';
import { createDemoWork } from '../src/data/demo';

const notice = 'Solicitação recebida. Acompanhe em Seus trabalhos.';
let backend: ReturnType<typeof mockApi>;
const advance = async (ms = 1000) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); backend = mockApi(false); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });
async function request(title = 'Uma nova perspectiva') {
  await act(async () => {
    fireEvent.change(screen.getByLabelText(/Sobre o que/), { target: { value: title } });
    fireEvent.click(screen.getByRole('button', { name: /Gerar duas versões/ }));
  });
}

describe('Navegação, polling e trabalhos persistentes', () => {
  it('preserva saudação, navegação, área ativa e rascunho', async () => {
    render(<App/>); await advance(0);
    expect(screen.getByRole('heading', { name: 'Bem-vindo ao Revise.ai.' })).toBeInTheDocument();
    expect(screen.queryByText(/Bons textos começam/)).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Seus trabalhos' })).not.toBeInTheDocument();
    const nav = within(screen.getByRole('navigation'));
    expect(nav.getByRole('button', { name: 'Nova escrita' })).toHaveAttribute('aria-current', 'page');
    fireEvent.change(screen.getByLabelText(/Sobre o que/), { target: { value: 'Rascunho' } });
    fireEvent.click(nav.getByRole('button', { name: 'Seus trabalhos' }));
    expect(screen.getByText('Sua primeira página está por vir.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Gerar duas versões/ })).not.toBeInTheDocument();
    expect(nav.getByRole('button', { name: 'Seus trabalhos' })).toHaveAttribute('aria-current', 'page');
    fireEvent.click(nav.getByRole('button', { name: 'Nova escrita' }));
    expect(screen.getByLabelText(/Sobre o que/)).toHaveValue('Rascunho');
  });
  it('valida antes de registrar e não mostra toast em falha de validação ou persistência', async () => {
    render(<App/>); await advance(0);
    fireEvent.click(screen.getByRole('button', { name: /Gerar duas versões/ }));
    expect(screen.getByRole('alert')).toHaveTextContent('Informe o assunto');
    expect(backend.works).toHaveLength(0);
    backend.failPost(); await request();
    expect(screen.getByRole('alert')).toHaveTextContent('Falha ao salvar');
    expect(screen.queryByText(notice)).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Bem-vindo ao Revise.ai.' })).toBeInTheDocument();
  });
  it('salva, redireciona, acompanha etapas e abre A antes de B', async () => {
    render(<App/>); await advance(0); await request();
    expect(screen.getByRole('heading', { name: 'Seus trabalhos' })).toBeInTheDocument();
    expect(screen.getByText(notice)).toHaveAttribute('role', 'status');
    expect(screen.getByText('Aguardando')).toBeInTheDocument();
    expect(document.querySelector('time')).toHaveAttribute('datetime', backend.works[0].createdAt);
    fireEvent.click(screen.getByRole('button', { name: /Abrir trabalho:/ }));
    backend.update({ state: 'processing', stage: 'a' }); await advance();
    expect(screen.getByText(/Gerando Versão A/)).toBeInTheDocument();
    const versions = createDemoWork(backend.works[0].settings).versions;
    backend.update({ stage: 'b', versions: [versions[0]] }); await advance();
    expect(screen.getByText(/Versão A já salva/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Demonstração A: organizar tarefas' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Demonstração B: revisar tarefas' })).not.toBeInTheDocument();
    backend.update({ state: 'success', stage: 'done', versions }); await advance();
    expect(screen.getByRole('heading', { name: 'Demonstração B: revisar tarefas' })).toBeInTheDocument();
    expect(screen.queryByText('Cancelar processamento')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Voltar a Seus trabalhos' }));
    expect(screen.getByText('Concluído')).toBeInTheDocument();
    expect(screen.queryByText('O que muda entre os olhares?')).not.toBeInTheDocument();
  });
  it('fecha toast manualmente ou após 4,5s sem remover trabalhos; preserva múltiplos', async () => {
    render(<App/>); await advance(0); await request('Primeiro');
    fireEvent.click(screen.getByRole('button', { name: 'Fechar notificação' }));
    expect(screen.queryByText(notice)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Nova escrita' }));
    await request('Segundo'); await advance(4500);
    expect(screen.queryByText(notice)).not.toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });
  it('cancela no backend preservando a versão A já salva', async () => {
    render(<App/>); await advance(0); await request();
    const version = createDemoWork(backend.works[0].settings).versions[0];
    backend.update({ state: 'processing', stage: 'b', versions: [version] }); await advance();
    fireEvent.click(screen.getByRole('button', { name: /Abrir trabalho:/ }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Cancelar processamento' })); });
    expect(screen.getByText('Cancelado')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Demonstração A: organizar tarefas' })).toBeInTheDocument();
    expect(backend.fetch).toHaveBeenCalledWith(expect.stringMatching(/\/cancel$/), expect.objectContaining({ method: 'POST' }));
  });
  it('mostra falha de B e mantém A disponível', async () => {
    render(<App/>); await advance(0); await request();
    backend.update({ state: 'error', stage: 'b', versions: [createDemoWork(backend.works[0].settings).versions[0]], error: 'Falha de autenticação na versão B.' });
    await advance();
    expect(screen.getByText('Falhou')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Abrir trabalho:/ }));
    expect(screen.getByText('Falha de autenticação na versão B.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Demonstração A: organizar tarefas' })).toBeInTheDocument();
  });
  it('continua polling ao navegar e recupera histórico ao remontar sem cancelar geração', async () => {
    const view = render(<App/>); await advance(0); await request();
    fireEvent.click(screen.getByRole('button', { name: 'Nova escrita' }));
    backend.update({ state: 'processing', stage: 'a' }); await advance();
    view.unmount();
    render(<App/>); await advance(0);
    fireEvent.click(screen.getByRole('button', { name: 'Seus trabalhos' }));
    expect(screen.getByRole('button', { name: /Abrir trabalho:/ })).toBeInTheDocument();
    expect(screen.getByText('Processando')).toBeInTheDocument();
    expect(backend.fetch.mock.calls.some(([url]) => String(url).endsWith('/cancel'))).toBe(false);
    expect(screen.getByText(/Histórico local persistente/)).toBeInTheDocument();
  });
  it('informa perda de conexão sem apagar os trabalhos carregados', async () => {
    render(<App/>); await advance(0); await request();
    backend.fetch.mockRejectedValue(new Error('Servidor indisponível.')); await advance();
    expect(screen.getByRole('alert')).toHaveTextContent('Servidor indisponível');
    expect(screen.getByRole('button', { name: /Abrir trabalho:/ })).toBeInTheDocument();
  });
});
