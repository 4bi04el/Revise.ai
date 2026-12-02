import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { mockApi } from './helpers/ui-api';
import { revisedWork } from './helpers/instagram-fixtures';
import type { WorkEntry } from '../shared/contracts';

const modalMethods = ['showModal', 'close'] as const;
const original = modalMethods.map(method => Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, method));
beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true, value(this: HTMLDialogElement) { this.setAttribute('open', ''); },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true, value(this: HTMLDialogElement) { this.removeAttribute('open'); },
  });
});
afterEach(() => {
  cleanup();
  modalMethods.forEach((method, index) => {
    const descriptor = original[index];
    if (descriptor) Object.defineProperty(HTMLDialogElement.prototype, method, descriptor);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, method);
  });
  vi.unstubAllGlobals();
});

async function openWorks(entries: WorkEntry[]) {
  const backend = mockApi(false);
  backend.setWorks(entries);
  const user = userEvent.setup();
  render(<App/>);
  await user.click(screen.getByRole('button', { name: 'Seus trabalhos' }));
  return { user, backend };
}

describe('Biblioteca e exclusão na interface', () => {
  it('edita as três frases dentro do trabalho e exibe o resumo salvo ao reabrir', async () => {
    const work = revisedWork();
    const { user, backend } = await openWorks([work]);
    await user.click(await screen.findByRole('button', { name: `Abrir trabalho: ${work.settings.subject}` }));
    await user.click(screen.getByText('Resumo editorial', { exact: false, selector: 'summary' }));
    expect(screen.getByText('· Pendente')).toBeVisible();
    const save = screen.getByRole('button', { name: 'Salvar resumo' });
    expect(save).toBeDisabled();
    await user.type(screen.getByRole('textbox', { name: 'Frase 1' }), 'Resumo inicial.');
    await user.click(save);
    expect(screen.getByRole('alert')).toHaveTextContent('Preencha as três frases');
    await user.type(screen.getByRole('textbox', { name: 'Frase 2' }), 'Contexto do assunto.');
    await user.type(screen.getByRole('textbox', { name: 'Frase 3' }), 'Conclusão editorial.');
    await user.click(save);
    expect(await screen.findByText('Resumo editorial salvo.')).toBeVisible();
    expect(backend.works[0].editorialSummary).toEqual(['Resumo inicial.', 'Contexto do assunto.', 'Conclusão editorial.']);
    await user.click(screen.getByRole('button', { name: 'Voltar a Seus trabalhos' }));
    await user.click(screen.getByRole('button', { name: `Abrir trabalho: ${work.settings.subject}` }));
    await user.click(screen.getByText('Resumo editorial', { exact: false, selector: 'summary' }));
    expect(screen.getByText('· Registrado')).toBeVisible();
    expect(screen.getByRole('textbox', { name: 'Frase 1' })).toHaveValue('Resumo inicial.');
  });

  it('confirma por título, devolve o foco no cancelamento e atualiza a lista após excluir', async () => {
    const target = revisedWork();
    const other = revisedWork();
    other.settings.subject = 'Outro artigo';
    const { user, backend } = await openWorks([target, other]);
    const trigger = await screen.findByRole('button', { name: `Excluir trabalho: ${target.settings.subject}` });
    const requests = () => backend.fetch.mock.calls.filter(([, request]) => request?.method === 'DELETE');
    await user.click(trigger);
    let modal = screen.getByRole('dialog', { name: 'Excluir trabalho?' });
    expect(modal).toHaveAccessibleDescription(`${target.settings.subject} A exclusão é definitiva e inclui as versões, a análise, a legenda e o arquivo editorial deste trabalho.`);
    const cancel = within(modal).getByRole('button', { name: 'Cancelar' });
    expect(cancel).toHaveFocus();
    await user.click(cancel);
    expect(trigger).toHaveFocus();
    expect(requests()).toHaveLength(0);

    await user.click(trigger);
    modal = screen.getByRole('dialog');
    fireEvent(modal, new Event('cancel', { cancelable: true }));
    expect(trigger).toHaveFocus();
    expect(requests()).toHaveLength(0);

    trigger.focus();
    await user.keyboard('{Enter}');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Excluir trabalho' }));
    expect(await screen.findByText('Trabalho excluído.')).toBeVisible();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: `Abrir trabalho: ${target.settings.subject}` })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Abrir trabalho: Outro artigo' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Seus trabalhos' })).toHaveFocus();
    expect(requests().map(([url]) => url)).toEqual([`/api/works/${target.id}`]);
  });

  it('orienta a cancelar tarefa ativa e mantém o modal aberto em caso de falha', async () => {
    const work = revisedWork();
    work.instagram = {
      state: 'processing', workId: work.id, createdAt: work.createdAt, updatedAt: work.updatedAt,
      mode: 'simulated', promptVersion: 'instagram-pt-BR-v1',
    };
    const { user, backend } = await openWorks([work]);
    const trigger = await screen.findByRole('button', { name: `Excluir trabalho: ${work.settings.subject}` });
    await user.click(trigger);
    const confirm = within(screen.getByRole('dialog')).getByRole('button', { name: 'Excluir trabalho' });
    expect(confirm).toBeDisabled();
    expect(screen.getByText('Cancele o processamento antes de excluir este trabalho.')).toBeVisible();
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancelar' }));
    const active = backend.works[0].instagram!;
    backend.update({ instagram: { ...active, state: 'cancelled', error: 'Cancelado.' } });
    const implementation = backend.fetch.getMockImplementation()!;
    backend.fetch.mockImplementation((url, init) => init?.method === 'DELETE'
      ? Promise.resolve({ ok: false, json: async () => ({ error: 'Falha ao gravar a exclusão.' }) } as Response)
      : implementation(url, init));
    await user.click(trigger);
    const modal = within(screen.getByRole('dialog'));
    const button = modal.getByRole('button', { name: 'Excluir trabalho' });
    await vi.waitFor(() => expect(button).toBeEnabled());
    await user.click(button);
    expect(await modal.findByRole('alert')).toHaveTextContent('Falha ao gravar a exclusão.');
    expect(backend.works).toHaveLength(1);
  });
});
