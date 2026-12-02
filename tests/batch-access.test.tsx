import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { createApp } from '../server/app';
import { WorkStore } from '../server/store';
import { WorkService } from '../server/works';
import { SimulatedExecutor } from '../server/codex/executor';
import { initialBatchSettings } from '../shared/batch';
import { inject } from './helpers/http';

const original = ['showModal', 'close'].map(key => Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, key));
beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value(this: HTMLDialogElement) { this.setAttribute('open', ''); } });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value(this: HTMLDialogElement) { this.removeAttribute('open'); } });
});
const resources: { root: string; service?: WorkService }[] = [];
afterEach(async () => {
  cleanup();
  for (const resource of resources.splice(0)) {
    await resource.service?.close();
    await rm(resource.root, { recursive: true, force: true });
  }
  ['showModal', 'close'].forEach((key, index) => {
    const descriptor = original[index];
    if (descriptor) Object.defineProperty(HTMLDialogElement.prototype, key, descriptor);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, key);
  });
  vi.unstubAllGlobals();
});

async function setup() {
  await mkdir('data', { recursive: true });
  const root = await mkdtemp(resolve('data/batch-access-test-'));
  const resource: typeof resources[number] = { root };
  resources.push(resource);
  let app: ReturnType<typeof createApp>;
  let failBatchList = false;
  const start = async () => {
    const executor = new SimulatedExecutor(40);
    const generate = vi.spyOn(executor, 'generate');
    const store = await WorkStore.open(root);
    const service = await WorkService.open(store, executor);
    resource.service = service;
    app = createApp(false, service);
    return { service, generate };
  };
  const state = await start();
  const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    if (init?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const route = String(url);
    if (route === '/api/batches' && failBatchList) return { ok: false, json: async () => ({ error: 'Listagem indisponível.' }) } as Response;
    const method = (init?.method ?? 'GET') as 'GET' | 'POST' | 'PUT' | 'DELETE';
    const headers = Object.fromEntries(new Headers(init?.headers));
    const response = await inject(app!, method, route, init?.body ? JSON.parse(String(init.body)) : undefined, headers);
    return { ok: response.status < 400, status: response.status, json: async () => response.body } as Response;
  });
  vi.stubGlobal('fetch', fetch);
  return {
    ...state, fetch, root,
    failBatches(value: boolean) { failBatchList = value; },
    async restart() { await resource.service?.close(); resource.service = undefined; return start(); },
  };
}

describe('Regressão — lote aguardando acessível após sair, recarregar e reiniciar', () => {
  it('importa dois artigos, recupera o lote e inicia o mesmo cadastro por confirmação simulada', async () => {
    const backend = await setup();
    const user = userEvent.setup();
    const firstView = render(<App/>);
    await user.click(screen.getByRole('button', { name: 'Importar lote' }));
    const file = new File(['titulo_blog,subtitulo_blog\nIA na educação,Aplicações e limites\nIA na saúde,Cuidados necessários'], 'lote-ia.csv', { type: 'text/csv' });
    await user.upload(screen.getByLabelText('Arquivo CSV'), file);
    await screen.findByRole('table', { name: 'Prévia dos registros' });
    await user.click(screen.getByRole('button', { name: 'Criar trabalhos' }));
    await screen.findByRole('heading', { name: 'Seus trabalhos' });
    const original = backend.service.list().map(work => work.id);
    const batch = backend.service.batchQueue.list()[0];
    expect(original).toHaveLength(2);
    expect(batch.state).toBe('waiting');
    expect(batch.queue).toBeUndefined();
    expect(backend.generate).not.toHaveBeenCalled();
    expect(await screen.findByRole('button', { name: 'Gerenciar lote do trabalho: IA na educação' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Nova escrita' }));
    firstView.unmount();

    const next = await backend.restart();
    const secondView = render(<App/>);
    await user.click(screen.getByRole('button', { name: 'Importar lote' }));
    const list = await screen.findByRole('button', { name: 'Gerenciar lote: lote-ia.csv' });
    expect(list.compareDocumentPosition(screen.getByLabelText('Arquivo CSV')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await user.click(list);
    expect(screen.getByRole('heading', { name: 'lote-ia.csv' })).toBeVisible();
    expect(screen.getByText('Máximo de 4 chamadas restantes no nível escolhido.')).toBeVisible();
    expect(screen.getByText('Lote: Aguardando')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Iniciar lote' })).toBeEnabled();
    expect(next.generate).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Iniciar lote' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Confirmar processamento' }));
    expect(dialog.getByText('Máximo planejado de 4 chamadas restantes.')).toBeVisible();
    expect(next.generate).not.toHaveBeenCalled();
    await user.click(dialog.getByRole('button', { name: 'Confirmar início' }));
    expect(await screen.findByText('Lote: Processando')).toBeVisible();
    await screen.findByText('Lote: Concluído', {}, { timeout: 5000 });
    expect(next.generate).toHaveBeenCalledTimes(4);
    expect(next.service.list().map(work => work.id)).toEqual(original);
    expect((await readdir(resolve(backend.root, 'assuntos'))).sort()).toEqual(original.map(id => id + '.md').sort());
    expect(backend.fetch.mock.calls.filter(([url, init]) => url === '/api/batches' && init?.method === 'POST')).toHaveLength(1);
    secondView.unmount();

    const restored = await backend.restart();
    expect(restored.service.batchQueue.list()[0]).toMatchObject({ id: batch.id, state: 'success', count: 2 });
    expect(restored.generate).not.toHaveBeenCalled();
  });

  it('oferece acesso pelo cartão e pelo trabalho individual com o lote antigo sem fila', async () => {
    const backend = await setup();
    const imported = await backend.service.importBatch({ filename: 'anterior.csv', csv: 'titulo_blog,subtitulo_blog\nAssunto,Direcionamento', settings: initialBatchSettings });
    const user = userEvent.setup();
    render(<App/>);
    await user.click(screen.getByRole('button', { name: 'Seus trabalhos' }));
    await user.click(await screen.findByRole('button', { name: 'Gerenciar lote do trabalho: Assunto' }));
    expect(screen.getByRole('button', { name: 'Iniciar lote' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Assunto 0 de 2 etapas' }));
    await user.click(screen.getByRole('button', { name: 'Gerenciar lote' }));
    expect(screen.getByRole('heading', { name: 'anterior.csv' })).toBeVisible();
    expect(backend.service.batchQueue.get(imported.batch.id).state).toBe('waiting');
    expect(backend.generate).not.toHaveBeenCalled();
  });

  it('exibe falha da listagem sem esconder trabalhos nem simular uma lista vazia', async () => {
    const backend = await setup();
    await backend.service.importBatch({ filename: 'existente.csv', csv: 'titulo_blog,subtitulo_blog\nAssunto,Direcionamento', settings: initialBatchSettings });
    backend.failBatches(true);
    const user = userEvent.setup();
    render(<App/>);
    await user.click(screen.getByRole('button', { name: 'Seus trabalhos' }));
    expect(await screen.findByRole('button', { name: 'Abrir trabalho: Assunto' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Importar lote' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar os lotes. Listagem indisponível.');
    expect(screen.queryByText('Os lotes criados ficam disponíveis aqui.')).not.toBeInTheDocument();
    backend.failBatches(false);
    expect(await screen.findByRole('button', { name: 'Gerenciar lote: existente.csv' }, { timeout: 3000 })).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(backend.generate).not.toHaveBeenCalled();
  });
});
