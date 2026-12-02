import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { BatchView } from '../src/pages/BatchView';
import { initialBatchSettings, type Batch } from '../shared/batch';
import type { WorkEntry } from '../shared/contracts';
import type { BatchPlan, BatchQueue } from '../shared/batch-queue';
import { mockApi } from './helpers/ui-api';

const nativeMethods = ['showModal', 'close'] as const;
const original = nativeMethods.map(method => Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, method));
beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value(this: HTMLDialogElement) { this.setAttribute('open', ''); } });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value(this: HTMLDialogElement) { this.removeAttribute('open'); } });
});
afterEach(() => {
  cleanup();
  nativeMethods.forEach((method, index) => {
    const descriptor = original[index];
    if (descriptor) Object.defineProperty(HTMLDialogElement.prototype, method, descriptor);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, method);
  });
  vi.unstubAllGlobals();
});

function fixtures() {
  const now = new Date().toISOString();
  const batchId = crypto.randomUUID();
  const works: WorkEntry[] = ['Primeiro artigo', 'Segundo artigo'].map(subject => ({
    id: crypto.randomUUID(), batchId, createdAt: now, updatedAt: now, mode: 'simulated',
    state: 'waiting', stage: 'queued', versions: [], promptVersion: 'editor-pt-BR-v3',
    settings: { ...initialBatchSettings, subject, blogSubtitle: 'Subtítulo original' },
  }));
  const batch: Batch = { id: batchId, importedAt: now, filename: 'artigos.csv', workIds: works.map(work => work.id), count: 2, state: 'waiting', settings: initialBatchSettings };
  const plan: BatchPlan = { id: 'a'.repeat(64), batchId, level: 'ab', maxCalls: 4, workCount: 2, uncertainSteps: [] };
  const queue: BatchQueue = { level: 'ab', mode: 'simulated', attemptId: crypto.randomUUID(), authorizationId: plan.id, remainingCalls: 3, startedAt: now, updatedAt: now, completed: [], approvedRetries: [] };
  return { batch, works, plan, queue };
}

describe('Gerenciamento de lote na interface', () => {
  it('oferece quatro níveis com A/B inicial e só envia início depois de confirmar o plano', async () => {
    const { batch, works, plan } = fixtures();
    const user = userEvent.setup();
    const onPlan = vi.fn().mockResolvedValue({ ...plan, level: 'complete', maxCalls: 10 });
    const onControl = vi.fn().mockResolvedValue(undefined);
    const onOpenWork = vi.fn();
    render(<BatchView batch={batch} works={works} mode="codex" onBack={vi.fn()} onOpenWork={onOpenWork} onPlan={onPlan} onControl={onControl}/>);
    expect(screen.getByLabelText('Nível de processamento')).toHaveDisplayValue('Somente A e B');
    expect(screen.getAllByRole('option')).toHaveLength(4);
    expect(onPlan).not.toHaveBeenCalled();
    expect(onControl).not.toHaveBeenCalled();
    await user.selectOptions(screen.getByLabelText('Nível de processamento'), 'complete');
    await user.click(screen.getByRole('button', { name: 'Iniciar lote' }));
    expect(onPlan).toHaveBeenCalledWith(batch.id, 'complete');
    const dialog = within(screen.getByRole('dialog', { name: 'Confirmar processamento' }));
    expect(dialog.getByText(/2 trabalhos/)).toBeVisible();
    expect(dialog.getByText('Máximo planejado de 10 chamadas restantes.')).toBeVisible();
    expect(dialog.getByRole('button', { name: 'Voltar' })).toHaveFocus();
    expect(onControl).not.toHaveBeenCalled();
    await user.click(dialog.getByRole('button', { name: 'Confirmar início' }));
    expect(onControl).toHaveBeenCalledExactlyOnceWith(batch.id, 'start', { level: 'complete', planId: plan.id, confirmed: true, retryUncertain: false });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Primeiro artigo/ }));
    expect(onOpenWork).toHaveBeenCalledWith(works[0].id);
  });

  it('mostra o progresso real e pede decisão para repetir uma etapa incerta', async () => {
    const { batch, works, plan, queue } = fixtures();
    works[0] = { ...works[0], state: 'interrupted', stage: 'b', versions: [{ id: 'a', label: 'Independente', title: 'Versão A', markdown: 'Um desenvolvimento completo e suficiente para conferir a retomada.' }] };
    const step = { workId: works[0].id, stage: 'b' as const };
    const paused = { ...batch, state: 'interrupted' as const, queue: { ...queue, completed: [{ workId: works[0].id, stage: 'a' as const }], uncertain: step, error: 'Servidor interrompido.' } };
    const user = userEvent.setup();
    const onPlan = vi.fn().mockResolvedValue({ ...plan, maxCalls: 3, uncertainSteps: [step] });
    const onControl = vi.fn().mockResolvedValue(undefined);
    render(<BatchView batch={paused} works={works} mode="simulated" onBack={vi.fn()} onOpenWork={vi.fn()} onPlan={onPlan} onControl={onControl}/>);
    expect(screen.getByText('1 de 4 etapas concluídas.')).toBeVisible();
    expect(screen.getByRole('progressbar', { name: 'Etapas concluídas' })).toHaveAttribute('value', '1');
    expect(screen.getByLabelText('Nível de processamento')).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Retomar' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByRole('button', { name: 'Confirmar início' })).toBeDisabled();
    await user.click(dialog.getByRole('checkbox', { name: /Autorizo uma nova tentativa/ }));
    await user.click(dialog.getByRole('button', { name: 'Confirmar início' }));
    expect(onControl).toHaveBeenCalledWith(batch.id, 'resume', expect.objectContaining({ retryUncertain: true, planId: plan.id }));
  });

  it('solicita pausa e confirma o cancelamento, preservando acesso aos artigos', async () => {
    const { batch, works, queue } = fixtures();
    const user = userEvent.setup();
    const onControl = vi.fn().mockResolvedValue(undefined);
    render(<BatchView batch={{ ...batch, state: 'running', queue: { ...queue, current: { workId: works[0].id, stage: 'a' } } }} works={works} mode="simulated" onBack={vi.fn()} onOpenWork={vi.fn()} onPlan={vi.fn()} onControl={onControl}/>);
    expect(screen.getByText(/Em execução · Primeiro artigo · Versão A/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Pausar' }));
    expect(onControl).toHaveBeenCalledWith(batch.id, 'pause', {});
    await user.click(screen.getByRole('button', { name: 'Cancelar lote' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Cancelar lote?' }));
    expect(onControl).toHaveBeenCalledTimes(1);
    await user.click(dialog.getByRole('button', { name: 'Cancelar lote' }));
    expect(onControl).toHaveBeenCalledWith(batch.id, 'cancel', { confirmed: true });
    expect(screen.getByRole('button', { name: /Segundo artigo/ })).toBeVisible();
  });

  it('permite acessar lotes persistidos pela área de importação sem iniciar chamadas', async () => {
    const { batch, works } = fixtures();
    const backend = mockApi(false);
    backend.setWorks(works);
    backend.setBatches([batch]);
    const user = userEvent.setup();
    render(<App/>);
    await user.click(screen.getByRole('button', { name: 'Importar lote' }));
    await user.click(await screen.findByRole('button', { name: 'Gerenciar lote: artigos.csv' }));
    expect(screen.getByRole('heading', { name: 'artigos.csv' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Iniciar lote' })).toBeVisible();
    expect(backend.fetch.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
    expect(readFileSync('src/styles/global.css', 'utf8')).toMatch(/\.batch-controls\s*\{[^}]*flex-wrap: wrap/);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Iniciar lote' }), { key: 'Tab' });
  });
});
