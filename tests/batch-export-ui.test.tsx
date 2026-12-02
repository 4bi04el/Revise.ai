import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { WorkService } from '../server/works';
import { WorkStore } from '../server/store';
import { createApp } from '../server/app';
import { SimulatedExecutor } from '../server/codex/executor';
import { initialBatchSettings } from '../shared/batch';
import { defaultBatchExportOptions } from '../shared/batch-export';
import { inject } from './helpers/http';
import { readExportZip } from './helpers/export-zip';

const original = ['showModal', 'close'].map(key => Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, key));
const resources: { root: string; service: WorkService }[] = [];
beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value(this: HTMLDialogElement) { this.setAttribute('open', ''); } });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value(this: HTMLDialogElement) { this.removeAttribute('open'); } });
});
afterEach(async () => {
  cleanup();
  for (const { root, service } of resources.splice(0)) { await service.close(); await rm(root, { recursive: true, force: true }); }
  ['showModal', 'close'].forEach((key, index) => {
    const descriptor = original[index];
    if (descriptor) Object.defineProperty(HTMLDialogElement.prototype, key, descriptor);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, key);
  });
  vi.unstubAllGlobals();
});

async function setup() {
  await mkdir('data', { recursive: true });
  const root = await mkdtemp(resolve('data/export-ui-test-'));
  const executor = new SimulatedExecutor();
  const generate = vi.spyOn(executor, 'generate');
  const service = await WorkService.open(await WorkStore.open(root), executor);
  resources.push({ root, service });
  const { batch } = await service.importBatch({ filename: 'lote.csv', csv: 'titulo_blog,subtitulo_blog\nTítulo original,Subtítulo', settings: initialBatchSettings });
  const app = createApp(false, service);
  let failDownload = false;
  const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const route = String(url);
    if (failDownload && route.endsWith('/export')) return { ok: false, json: async () => ({ error: 'Compactador indisponível.' }) } as Response;
    const result = await inject(app, (init?.method ?? 'GET') as 'GET' | 'POST', route, init?.body ? JSON.parse(String(init.body)) : undefined, Object.fromEntries(new Headers(init?.headers)));
    return {
      ok: result.status < 400, status: result.status, headers: new Headers(result.headers),
      json: async () => result.body,
      blob: async () => new Blob([Uint8Array.from(result.body)], { type: 'application/zip' }),
    } as Response;
  });
  vi.stubGlobal('fetch', fetch);
  const user = userEvent.setup();
  render(<App/>);
  await user.click(screen.getByRole('button', { name: 'Importar lote' }));
  await user.click(await screen.findByRole('button', { name: 'Gerenciar lote: lote.csv' }));
  return { user, service, batch, generate, fetch, failDownload() { failDownload = true; } };
}

describe('Exportação de lote pela interface', () => {
  it('abre opções acessíveis, informa ausências e só baixa ZIP no clique explícito', async () => {
    const { user, batch, generate, fetch } = await setup();
    const createUrl = vi.fn((_blob: Blob) => 'blob:exportacao');
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createUrl });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe(`reviseai-lote-${batch.id}.zip`);
    });
    const trigger = screen.getByRole('button', { name: 'Exportar lote' });
    await user.click(trigger);
    const dialog = within(screen.getByRole('dialog', { name: 'Exportar lote' }));
    expect(dialog.getByRole('button', { name: 'Fechar' })).toHaveFocus();
    expect(dialog.getAllByRole('checkbox')).toHaveLength(4);
    for (const checkbox of dialog.getAllByRole('checkbox')) expect(checkbox).toBeChecked();
    expect(dialog.getByLabelText('Quando a Versão C estiver ausente')).toHaveValue('none');
    await dialog.findByText('A Versão C concluída está ausente.', { exact: false });
    expect(dialog.getByText(/resumo editorial permanece pendente/)).toBeVisible();
    expect(fetch.mock.calls.some(([url]) => String(url).endsWith('/export'))).toBe(false);
    await user.click(dialog.getByRole('button', { name: 'Baixar ZIP' }));
    expect(await dialog.findByText(/ZIP baixado/)).toBeVisible();
    expect(anchorClick).toHaveBeenCalledOnce();
    const exported = fetch.mock.calls.filter(([url]) => String(url).endsWith('/export'));
    expect(exported).toHaveLength(1);
    expect(JSON.parse(String(exported[0][1]?.body))).toEqual(defaultBatchExportOptions);
    const buffer = await new Promise<Buffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(Buffer.from(reader.result as ArrayBuffer));
      reader.onerror = reject;
      reader.readAsArrayBuffer(createUrl.mock.calls[0][0]);
    });
    expect((await readExportZip(buffer))['manifesto.json']).toContain(batch.id);
    expect(generate).not.toHaveBeenCalled();
    await user.click(dialog.getByRole('button', { name: 'Fechar' }));
    expect(trigger).toHaveFocus();
  });

  it('altera opções explicitamente e informa falha sem anunciar download', async () => {
    const backend = await setup();
    const { user } = backend;
    await user.click(screen.getByRole('button', { name: 'Exportar lote' }));
    const dialog = within(screen.getByRole('dialog'));
    await user.selectOptions(dialog.getByLabelText('Quando a Versão C estiver ausente'), 'a');
    await user.click(dialog.getByRole('checkbox', { name: 'Incluir artigos Markdown' }));
    expect(dialog.getByLabelText('Quando a Versão C estiver ausente')).toBeDisabled();
    expect(dialog.getByLabelText('Quando a Versão C estiver ausente')).toHaveValue('none');
    await dialog.findByText(/legenda concluída está ausente/);
    backend.failDownload();
    await user.click(dialog.getByRole('button', { name: 'Baixar ZIP' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent('Compactador indisponível.');
    expect(dialog.queryByText(/ZIP baixado/)).not.toBeInTheDocument();
    expect(backend.generate).not.toHaveBeenCalled();
    const css = readFileSync('src/styles/global.css', 'utf8');
    expect(css).toMatch(/\.batch-export-dialog\s*\{[^}]*width: min\(620px, calc\(100% - 32px\)\)/);
    expect(css).toMatch(/\.batch-export-options label:has\(input\)\s*\{[^}]*min-height: 44px/);
  });
});
