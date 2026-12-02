import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import App from '../src/App';
import { mockApi } from './helpers/ui-api';
import { maxCsvBytes } from '../shared/batch';
import { blogSettings } from '../shared/editorial';
const styles = readFileSync('src/styles/global.css', 'utf8');

const csv = (content: string, filename = 'artigos.csv') => new File([content], filename, { type: 'text/csv' });
const header = 'titulo_blog;subtitulo_blog';
afterEach(() => { vi.unstubAllGlobals(); document.getElementById('batch-test-styles')?.remove(); });

async function openImport() {
  const user = userEvent.setup();
  const backend = mockApi(false);
  render(<App/>);
  const nav = within(screen.getByRole('navigation', { name: 'Navegação principal' }));
  const entry = nav.getByRole('button', { name: 'Importar lote' });
  await user.click(entry);
  expect(entry).toHaveAttribute('aria-current', 'page');
  const page = within(screen.getByRole('region', { name: 'Importar lote' }));
  const file = page.getByLabelText('Arquivo CSV');
  const confirm = page.getByRole('button', { name: 'Criar trabalhos' });
  return { user, backend, page, file, confirm };
}

describe('Importar lote na interface', () => {
  it('mostra prévia sem salvar e cria trabalhos somente na confirmação', async () => {
    const { user, backend, page, file, confirm } = await openImport();
    expect(confirm).toBeDisabled();
    expect(page.getByLabelText('Formato')).toHaveDisplayValue('Blog');
    expect(page.getByLabelText('Extensão do texto')).toHaveAccessibleDescription('900 a 1.400 palavras');
    const source = '\uFEFF' + header + '\n"Título, com vírgula";"Uma linha\ne outra"\nSegundo;Subtítulo';
    await user.upload(file, csv(source));
    const table = within(await page.findByRole('table', { name: 'Prévia dos registros' }));
    expect(table.getAllByRole('columnheader').map(node => node.textContent)).toEqual(['Registro', 'Título', 'Subtítulo', 'Validação', 'Mensagem']);
    expect(table.getAllByRole('rowheader').map(node => node.textContent?.trim())).toEqual(['Registro 1', 'Registro 2']);
    expect(table.getByText('Uma linha e outra')).toHaveTextContent('Uma linha e outra');
    expect(page.getByText(/Colunas reconhecidas/)).toHaveTextContent('titulo_blog, subtitulo_blog');
    expect(page.getByRole('status', { name: '' })).toBeDefined();
    expect(backend.fetch.mock.calls.filter(([url, options]) => url === '/api/batches/preview' && options?.method === 'POST')).toHaveLength(1);
    expect(backend.fetch.mock.calls.some(([url, options]) => url === '/api/batches' && options?.method === 'POST')).toBe(false);
    expect(backend.works).toHaveLength(0);

    await user.selectOptions(page.getByLabelText('Extensão do texto'), 'short');
    await user.selectOptions(page.getByLabelText('Formalidade'), 'Técnica');
    await user.type(page.getByLabelText(/Público-alvo|Para quem você escreve/), 'Estudantes');
    await user.type(page.getByLabelText(/Instruções adicionais/), 'Inclua exemplos.');
    await user.click(confirm);
    await screen.findByRole('heading', { name: 'Seus trabalhos' });
    const posts = backend.fetch.mock.calls.filter(([url, options]) => url === '/api/batches' && options?.method === 'POST');
    expect(posts).toHaveLength(1);
    expect(JSON.parse(String(posts[0][1]?.body))).toMatchObject({
      filename: 'artigos.csv', csv: source, settings: { editorial: blogSettings('short'), formality: 'Técnica', audience: 'Estudantes', context: 'Inclua exemplos.' },
    });
    expect(screen.getAllByText('Aguardando')).toHaveLength(2);
    expect(screen.getAllByText(/^Lote /)).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: 'Abrir trabalho: Título, com vírgula' }));
    expect(screen.getByText('Uma linha e outra')).toBeInTheDocument();
    expect(screen.getByText('Blog · Curto · 500 a 800 palavras')).toBeInTheDocument();
    expect(screen.getByText('Inclua exemplos.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancelar processamento' })).not.toBeInTheDocument();
  });

  it('bloqueia registros inválidos e permite remover ou substituir o arquivo', async () => {
    const { user, backend, page, file, confirm } = await openImport();
    await user.upload(file, csv(header + '\nUm;Válido\nDois;'));
    const table = within(await page.findByRole('table', { name: 'Prévia dos registros' }));
    expect(table.getByText('Inválido')).toBeVisible();
    expect(table.getByText('Informe o subtítulo.')).toBeVisible();
    expect(confirm).toBeDisabled();
    await user.upload(file, csv('x'.repeat(maxCsvBytes + 1), 'grande.csv'));
    expect(await page.findByRole('alert')).toHaveTextContent('128 KiB');
    expect(page.queryByRole('table')).not.toBeInTheDocument();
    await user.click(page.getByRole('button', { name: 'Remover arquivo' }));
    expect(file).toHaveFocus();
    expect(page.queryByRole('alert')).not.toBeInTheDocument();
    await user.upload(file, csv(header + '\nTítulo;Subtítulo', 'corrigido.csv'));
    expect(await page.findByRole('table')).toBeInTheDocument();
    expect(confirm).toBeEnabled();
    expect(backend.works).toHaveLength(0);
  });

  it('mantém cabeçalhos acessíveis e define disposição sem rolagem lateral no celular', async () => {
    const style = document.createElement('style');
    style.id = 'batch-test-styles';
    style.textContent = styles;
    document.head.append(style);
    const { user, file, page } = await openImport();
    await user.upload(file, csv(header + '\n' + 'x'.repeat(200) + ';Subtítulo'));
    const table = await page.findByRole('table', { name: 'Prévia dos registros' });
    const cells = within(table);
    expect(cells.getByRole('columnheader', { name: 'Subtítulo' })).toHaveAttribute('scope', 'col');
    expect(cells.getByRole('rowheader', { name: '1' })).toHaveAttribute('scope', 'row');
    expect(cells.getByText('x'.repeat(200)).matches('.batch-preview td')).toBe(true);
    expect(styles).toMatch(/\.batch-preview th, \.batch-preview td\s*\{[^}]*white-space: pre-wrap;[^}]*overflow-wrap: anywhere/);
    expect(styles).toMatch(/@media \(max-width: 760px\)\s*\{[^}]*\.header-inner nav[^}]*\}[^}]*\.batch-fields\s*\{[^}]*minmax\(0, 1fr\)/);
    expect(styles).toMatch(/\.batch-preview tbody tr\s*\{[^}]*display: grid;[^}]*minmax\(0, 1fr\)/);
  });
});
