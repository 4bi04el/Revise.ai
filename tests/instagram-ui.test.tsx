import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { InstagramView } from '../src/components/InstagramView';
import { formatInstagramCaption, type InstagramTask } from '../shared/instagram';
import { comparedWork } from './helpers/revision-fixtures';
import { instagramDraft, revisedWork } from './helpers/instagram-fixtures';
import { mockApi } from './helpers/ui-api';

const content = formatInstagramCaption(instagramDraft);
const advance = async (ms = 1000) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const openWork = () => fireEvent.click(screen.getByRole('button', { name: /Abrir trabalho:/ }));
const openInstagram = () => fireEvent.click(screen.getByRole('tab', { name: 'Instagram' }));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Instagram nos resultados', () => {
  it('exibe a pré-condição para trabalhos antigos sem revisão e para trabalhos ainda na fila', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const backend = mockApi(false);
    const older = comparedWork();
    backend.setWorks([older]);
    render(<App/>);
    await advance(0);
    fireEvent.click(screen.getByRole('button', { name: 'Seus trabalhos' }));
    openWork(); openInstagram();
    expect(screen.getByRole('tabpanel', { name: 'Instagram' })).toBeVisible();
    expect(screen.getByText(/Conclua a revisão do artigo/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Gerar legenda' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Voltar a Seus trabalhos' }));
    backend.setWorks([{ ...older, state: 'queued', stage: 'queued', versions: [], analysis: undefined }]);
    await advance();
    openWork(); openInstagram();
    expect(screen.getByText(/Conclua a revisão do artigo/)).toBeVisible();
    expect(backend.fetch.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
  });

  it('envia somente no clique, deduplica, acompanha o polling e reabre a legenda existente', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const backend = mockApi(false);
    const work = revisedWork();
    backend.setWorks([work]);
    render(<App/>);
    await advance(0);
    fireEvent.click(screen.getByRole('button', { name: 'Seus trabalhos' }));
    openWork(); openInstagram();
    const posts = () => backend.fetch.mock.calls.filter(([url, init]) => String(url).endsWith('/instagram') && init?.method === 'POST');
    expect(posts()).toHaveLength(0);
    const button = screen.getByRole('button', { name: 'Gerar legenda' });
    await act(async () => { fireEvent.click(button); fireEvent.click(button); });
    expect(posts()).toHaveLength(1);
    expect(posts()[0][1]).toMatchObject({ body: '{}', headers: { 'X-Revise-Executor': 'simulated' } });
    expect(screen.getByText('Legenda: Aguardando')).toBeVisible();
    const task = backend.works[0].instagram!;
    backend.update({ instagram: { ...task, state: 'processing' } });
    await advance();
    expect(screen.getByText('Legenda: Processando')).toBeVisible();
    fireEvent.click(screen.getByRole('tab', { name: 'Versões' }));
    backend.update({ instagram: { ...task, state: 'success', content } });
    await advance();
    expect(screen.getByRole('tab', { name: 'Versões' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Voltar a Seus trabalhos' }));
    openWork(); openInstagram();
    expect(screen.getByRole('region', { name: 'Texto da legenda' }).querySelector('.instagram-caption-text')?.textContent).toBe(content);
    expect(screen.queryByRole('button', { name: 'Gerar legenda' })).not.toBeInTheDocument();
    expect(posts()).toHaveLength(1);
  });

  it('cancela pela rota própria e informa falha sem inserir texto parcial', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const backend = mockApi(false);
    backend.setWorks([revisedWork()]);
    render(<App/>);
    await advance(0);
    fireEvent.click(screen.getByRole('button', { name: 'Seus trabalhos' }));
    openWork(); openInstagram();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Gerar legenda' })); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Cancelar legenda' })); });
    expect(backend.fetch.mock.calls.filter(([url]) => String(url).endsWith('/instagram/cancel'))).toHaveLength(1);
    expect(screen.getByText('Legenda: Cancelada')).toBeVisible();
    expect(screen.getByText('Geração de legenda cancelada.')).toBeVisible();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' })); });
    backend.update({ instagram: { ...backend.works[0].instagram!, state: 'error', error: 'Resposta inválida.' } });
    await advance();
    expect(within(screen.getByRole('tabpanel', { name: 'Instagram' })).getByRole('alert')).toHaveTextContent('Resposta inválida.');
    expect(screen.queryByRole('region', { name: 'Texto da legenda' })).not.toBeInTheDocument();
  });

  it('renderiza como texto, conta caracteres e copia/exporta o mesmo conteúdo', async () => {
    const user = userEvent.setup();
    const literal = formatInstagramCaption({ paragraphs: ['<img src=x onerror=alert(1)>', instagramDraft.paragraphs[1]] });
    const task: InstagramTask = {
      state: 'success', workId: crypto.randomUUID(), mode: 'simulated', content: literal,
      createdAt: '2026-11-10T00:00:00Z', updatedAt: '2026-11-10T00:00:00Z', promptVersion: 'instagram-pt-BR-v1',
    };
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    const createUrl = vi.fn((_blob: Blob) => 'blob:instagram');
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('reviseai-legenda-instagram.txt');
    });
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createUrl });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    const { container } = render(<InstagramView task={task} revised mode="simulated"/>);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('.instagram-caption-text')?.textContent).toBe(literal);
    expect(screen.getByText(`${Array.from(literal).length} caracteres`)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Copiar legenda' }));
    expect(clipboard).toHaveBeenCalledWith(literal);
    await user.click(screen.getByRole('button', { name: 'Exportar legenda em TXT' }));
    expect(click).toHaveBeenCalledOnce();
    const blob = createUrl.mock.calls[0][0];
    expect(blob.type).toBe('text/plain;charset=utf-8');
    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsText(blob);
    });
    expect(text).toBe(literal);
  });
});
