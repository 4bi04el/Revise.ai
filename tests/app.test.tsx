import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import App from '../src/App';
import { mockApi } from './helpers/ui-api';
import { Results } from '../src/pages/Results';
beforeEach(() => { mockApi(); });
import { ArticlePanel } from '../src/components/ArticlePanel';
import { createDemoWork } from '../src/data/demo';
import { validateSettings, type WritingSettings } from '../shared/contracts';
import { themeKey } from '../src/lib/theme';
const settings: WritingSettings = { subject: 'Escrita', context: '', tone: 'Analítico', customTone: '', formality: 'Acessível', depth: 'Média', audience: '', language: 'pt-BR' };
describe('Formulário e navegação', () => {
  it('exige assunto e tom personalizado quando selecionado', async () => {
    const user = userEvent.setup(); render(<App/>);
    await user.click(await screen.findByRole('button', { name: /Gerar duas versões/ }));
    expect(screen.getByRole('alert')).toHaveTextContent('Informe o assunto');
    expect(screen.getByLabelText(/Sobre o que/)).toHaveFocus();
    await user.type(screen.getByLabelText(/Sobre o que/), 'Minha ideia');
    await user.selectOptions(screen.getByLabelText('Tom de voz'), 'Personalizado');
    await user.click(await screen.findByRole('button', { name: /Gerar duas versões/ }));
    expect(screen.getByRole('alert')).toHaveTextContent('Descreva o tom');
    expect(validateSettings({ ...settings, subject: '   ' }).subject).toBeDefined();
  });
  it('prepara duas versões, alterna abas no celular e reabre o trabalho da sessão', async () => {
    vi.mocked(window.matchMedia).mockImplementation(query => ({ matches: query === '(max-width: 760px)', addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList);
    const user = userEvent.setup(); render(<App/>);
    await user.type(screen.getByLabelText(/Sobre o que/), 'Minha ideia');
    await user.click(await screen.findByRole('button', { name: /Gerar duas versões/ }));
    expect(await screen.findByRole('heading', { name: 'Seus trabalhos' })).toBeInTheDocument();
    expect(screen.getByText('Solicitação recebida. Acompanhe em Seus trabalhos.')).toBeInTheDocument();
    expect(await screen.findByText('Concluído', {}, { timeout: 2000 })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Abrir trabalho: Minha ideia' }));
    expect(screen.getByRole('heading', { name: 'Demonstração A: organizar tarefas' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Demonstração B: revisar tarefas' })).not.toBeInTheDocument();
    expect(screen.getByText(/Modo simulado: conteúdo de teste/)).toBeInTheDocument();
    const tabB = screen.getByRole('tab', { name: /Versão B/ });
    await user.click(tabB);
    expect(tabB).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { name: 'Demonstração B: revisar tarefas' })).toBeInTheDocument();
    expect(document.getElementById('panel-a')).toHaveClass('mobile-hidden');
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByRole('tab', { name: /Versão A/ })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: /Voltar a Seus trabalhos/ }));
    await user.click(screen.getByRole('button', { name: 'Abrir trabalho: Minha ideia' }));
    expect(screen.getByRole('heading', { name: 'Minha ideia' })).toBeInTheDocument();
  });
});
describe('Temas', () => {
  it('alterna e persiste a preferência ao remontar', async () => {
    const user = userEvent.setup(); const view = render(<App/>);
    await user.click(screen.getByRole('button', { name: 'Tema Escuro' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem(themeKey)).toBe('dark');
    view.unmount(); render(<App/>);
    expect(screen.getByRole('button', { name: 'Tema Escuro' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Tema Claro' }));
    expect(document.documentElement.dataset.theme).toBe('light');
    await user.click(screen.getByRole('button', { name: 'Tema Automático' }));
    expect(localStorage.getItem(themeKey)).toBe('system');
  });
  it('acompanha mudanças do sistema no modo automático', () => {
    let listener: () => void = () => {};
    const media = { matches: true, addEventListener: vi.fn((_event, callback) => { listener = callback; }), removeEventListener: vi.fn() };
    vi.mocked(window.matchMedia).mockReturnValue(media as unknown as MediaQueryList);
    render(<App/>); expect(document.documentElement.dataset.theme).toBe('dark');
    media.matches = false; listener(); expect(document.documentElement.dataset.theme).toBe('light');
  });
  it('funciona mesmo com armazenamento indisponível', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    render(<App/>); await userEvent.click(screen.getByRole('button', { name: 'Tema Escuro' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
  });
});
describe('Leitura, segurança e exportação', () => {
  it('preserva a comparação crítica dos exemplos anteriores sem gerar uma nova', () => {
    render(<Results work={createDemoWork(settings)} onBack={() => {}}/>);
    fireEvent.click(screen.getByRole('tab', { name: 'Análise crítica' }));
    expect(screen.getByRole('heading', { name: 'O que muda entre os olhares?' })).toBeInTheDocument();
  });
  it('renderiza Markdown, permite copiar e exportar o conteúdo completo', async () => {
    const user = userEvent.setup();
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    const version = createDemoWork(settings).versions[0]; render(<ArticlePanel version={version} hidden={false}/>);
    expect(screen.getByRole('heading', { name: 'Um plano fictício' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Copiar versão A' }));
    expect(clipboard).toHaveBeenCalledWith(`# ${version.title}\n\n${version.markdown}`);
    expect(screen.getByRole('status')).toHaveTextContent('Conteúdo copiado');
    await user.click(screen.getByRole('button', { name: /Ver Markdown original/ }));
    expect(screen.getByLabelText('Markdown original')).toHaveTextContent('## Um plano fictício');
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:demo') });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function(this: HTMLAnchorElement) { expect(this.download).toBe('reviseai-demonstracao-versao-a.md'); expect(this.href).toBe('blob:demo'); });
    await user.click(screen.getByRole('button', { name: /Exportar versão A/ }));
    expect(click).toHaveBeenCalled();
    expect(URL.createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
    expect(screen.getByRole('status')).toHaveTextContent('Arquivo Markdown exportado');
  });
  it('remove HTML perigoso e links javascript', () => {
    const version = { ...createDemoWork(settings).versions[0], markdown: '<script>alert(1)</script>\n\n[link](javascript:alert%281%29)\n\n<img src=x onerror=alert(1)>' };
    const { container } = render(<ArticlePanel version={version} hidden={false}/>);
    expect(container.querySelector('script')).toBeNull(); expect(container.querySelector('[onerror]')).toBeNull();
    const link = screen.getByText('link');
    expect(link.tagName).toBe('A');
    // The sanitizer removes the unsafe href entirely; getAttribute returns null.
    expect(link).not.toHaveAttribute('href');
  });
  it.each(['JaVaScRiPt:alert%281%29', 'java&#x73;cript:alert%281%29'])('bloqueia o protocolo ofuscado %s', (url) => {
    const version = { ...createDemoWork(settings).versions[0], markdown: `[link](${url})` };
    render(<ArticlePanel version={version} hidden={false}/>);
    const link = screen.getByText('link');
    expect(link.tagName).toBe('A');
    expect(link).not.toHaveAttribute('href');
  });
  it('preserva links HTTPS e mantém HTML perigoso inerte no Markdown original', async () => {
    const user = userEvent.setup();
    const markdown = '[Referência](https://example.com/artigo)\n\n<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n<iframe src="javascript:alert(1)"></iframe>\n\n<svg onload="alert(1)"></svg>';
    const version = { ...createDemoWork(settings).versions[0], markdown };
    const { container } = render(<ArticlePanel version={version} hidden={false}/>);
    expect(screen.getByRole('link', { name: 'Referência' })).toHaveAttribute('href', 'https://example.com/artigo');
    const article = container.querySelector('.article-content')!;
    expect(article.querySelector('script, img, iframe, svg, [onerror], [onload]')).toBeNull();
    await user.click(screen.getByRole('button', { name: /Ver Markdown original/ }));
    expect(screen.getByLabelText('Markdown original').textContent).toContain(markdown);
    expect(article.querySelector('script, img, iframe, svg, [onerror], [onload]')).toBeNull();
  });
  it('informa falhas da área de transferência', async () => {
    const user = userEvent.setup(); vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
    render(<ArticlePanel version={createDemoWork(settings).versions[0]} hidden={false}/>);
    await user.click(screen.getByRole('button', { name: 'Copiar versão A' }));
    expect(screen.getByRole('status')).toHaveTextContent('Não foi possível copiar');
  });
});
