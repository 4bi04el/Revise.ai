// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { spawn } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { CodexExecutor, codexArgs, type Spawn } from '../server/codex/real';
import { revisionOutput, revisionResult, comparedWork } from './helpers/revision-fixtures';
import { criticalOutput, criticalReport, completedWork } from './helpers/critical-fixtures';
import { editorialPrompt } from '../server/codex/prompt';
import type { WritingSettings } from '../shared/contracts';
import { instagramDraft, revisedWork } from './helpers/instagram-fixtures';
import { articleSubtitle } from '../server/codex/instagram-prompt';
const settings: WritingSettings = { subject: '$(touch arquivo); echo segredo', context: '', tone: 'Analítico', customTone: '', formality: 'Acessível', depth: 'Breve', audience: '', language: 'pt-BR' };
const article = { title: 'Teste', markdown: '## Teste\n\nUm texto de teste completo e independente para conferir a resposta estruturada.' };
const events = [{ type: 'thread.started' }, { type: 'item.completed', item: { type: 'agent_message', text: JSON.stringify(article) } }, { type: 'turn.completed' }];
const roots: string[] = [];
afterEach(async () => { vi.unstubAllEnvs(); for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }); });
async function executor(script: string, options: { timeoutMs?: number; maxOutputBytes?: number } = {}) {
  await mkdir('data', { recursive: true }); const root = await mkdtemp(path.resolve('data/cli-test-')); roots.push(root);
  // A harmless local fixture replaces codex. It receives stdin, never calls a model.
  const launch: Spawn = vi.fn((_args, opts) => spawn(process.execPath, ['-e', `const received = require('node:fs').readFileSync(0, 'utf8'); ${script}`], { ...opts, shell: false, stdio: 'pipe' }));
  const onExit = vi.fn();
  return { real: new CodexExecutor(root, { ...options, spawn: launch, onExit }), launch, onExit };
}
const output = (data: unknown) => `require("node:fs").writeSync(1, ${JSON.stringify(JSON.stringify(data) + '\n')});`;
describe('Executor Codex com processo filho simulado', () => {
  it('recusa execução real sob marcadores do agente sem remover guardas ou lançar CLI', async () => {
    vi.stubEnv('CODEX_THREAD_ID', 'development-test');
    await expect(new CodexExecutor('data/not-created').generate(settings, new AbortController().signal)).rejects.toMatchObject({ code: 'sandbox' });
  });
  it('passa prompt somente por stdin e fixa permissões de leitura, sem shell, API key ou sessão compartilhada', async () => {
    const { real, launch, onExit } = await executor(events.map(output).join(''));
    expect(await real.generate(settings, new AbortController().signal)).toEqual(article);
    const [args, opts] = vi.mocked(launch).mock.calls[0];
    expect(args).toContain('read-only'); expect(args).toContain('--ignore-user-config'); expect(args).toContain('--ephemeral');
    expect(args).toContain('forced_login_method="chatgpt"'); expect(args).toContain('features.shell_tool=false'); expect(args).toContain('web_search="disabled"');
    expect(args.join(' ')).not.toContain(settings.subject); expect(args).not.toContain('resume'); expect(args).not.toContain('fork');
    expect(opts.env.OPENAI_API_KEY).toBeUndefined(); expect(opts.cwd).not.toBe(process.cwd());
    expect(onExit).toHaveBeenCalledWith({ exitCode: 0, signal: null, events: 3 });
    expect(editorialPrompt(settings)).toContain(JSON.stringify(settings));
    expect(codexArgs('schema')).not.toContain('--yolo');
  });
  it('cria schema privado e remove o diretório temporário ao concluir', async () => {
    const { real, launch } = await executor(events.map(output).join(''));
    const original = vi.mocked(launch).getMockImplementation()!;
    let temporaryCwd = '';
    vi.mocked(launch).mockImplementation((args, options) => {
      temporaryCwd = options.cwd;
      expect(statSync(temporaryCwd).mode & 0o777).toBe(0o700);
      expect(statSync(path.join(temporaryCwd, 'article.schema.json')).mode & 0o777).toBe(0o600);
      return original(args, options);
    });
    await expect(real.generate(settings, new AbortController().signal)).resolves.toEqual(article);
    expect(temporaryCwd).not.toBe('');
    expect(existsSync(temporaryCwd)).toBe(false);
  });
  it.each([
    ['sem conclusão', output(events[1]), 'incomplete'],
    ['sem mensagem', output(events[2]), 'incomplete'],
    ['JSON inválido', 'require("node:fs").writeSync(1, "invalido\\n");', 'incomplete'],
    ['artigo incompleto', output({ ...events[1], item: { type: 'agent_message', text: '{"title":"Teste","markdown":""}' } }) + output(events[2]), 'incomplete'],
    ['falha com mensagem final', events.map(output).join('') + 'process.exitCode=2;', 'process'],
    ['autenticação', 'require("node:fs").writeSync(2, "401 token expired SECRET-NOT-LOGGED"); process.exitCode=1;', 'auth'],
    ['franquia', 'require("node:fs").writeSync(2, "429 usage limit"); process.exitCode=1;', 'quota'],
    ['rede', 'require("node:fs").writeSync(2, "ECONNRESET"); process.exitCode=1;', 'network'],
    ['evento de falha', output({ type: 'turn.failed', error: { message: 'unavailable' } }), 'process'],
    ['tentativa de ferramenta', output({ type: 'item.started', item: { type: 'command_execution', command: 'ls' } }), 'process'],
  ])('rejeita %s', async (_label, script, code) => {
    const { real, onExit } = await executor(script);
    let error: (Error & { code?: string }) | undefined;
    try { await real.generate(settings, new AbortController().signal); } catch (value) { error = value as Error & { code?: string }; }
    expect(error).toMatchObject({ code });
    expect(error!.message).not.toMatch(/401|token expired|SECRET-NOT-LOGGED/);
    expect(JSON.stringify(onExit.mock.calls)).not.toMatch(/401|token expired|SECRET-NOT-LOGGED/);
  });
  it('limita saída e encerra o filho antes de retornar', async () => {
    const { real, onExit } = await executor('require("node:fs").writeSync(1, "x".repeat(5000)); setInterval(() => {}, 100);', { maxOutputBytes: 1000 });
    await expect(real.generate(settings, new AbortController().signal)).rejects.toMatchObject({ code: 'limit' });
    expect(onExit).toHaveBeenCalled();
  });
  it('encerra por timeout', async () => {
    const { real, onExit } = await executor('setInterval(() => {}, 100);', { timeoutMs: 80 });
    await expect(real.generate(settings, new AbortController().signal)).rejects.toMatchObject({ code: 'timeout' }); expect(onExit).toHaveBeenCalled();
  });
  it('cancela e aguarda fechamento do processo, escalando SIGTERM para SIGKILL', async () => {
    const controller = new AbortController();
    const { real, launch, onExit } = await executor('process.on("SIGTERM", () => {}); require("node:fs").writeSync(2, "ready"); setInterval(() => {}, 100);');
    const spawnFixture = vi.mocked(launch).getMockImplementation()!;
    vi.mocked(launch).mockImplementation((args, options) => {
      const child = spawnFixture(args, options);
      child.stderr.once('data', () => controller.abort());
      return child;
    });
    await expect(real.generate(settings, controller.signal)).rejects.toMatchObject({ code: 'cancelled' });
    expect(onExit).toHaveBeenCalledWith(expect.objectContaining({ signal: 'SIGKILL' }));
  });
  it('comparação usa o mesmo transporte restrito, schema e entrada completa via stdin', async () => {
    const work = completedWork();
    const script = `if (!received.includes(${JSON.stringify(JSON.stringify(work.versions[0].markdown))}) || !received.includes(${JSON.stringify(JSON.stringify(work.versions[1].markdown))})) process.exit(3);`;
    const { real, launch } = await executor(script + output({ type: 'item.completed', item: { type: 'agent_message', text: JSON.stringify(criticalOutput) } }) + output({ type: 'turn.completed' }));
    expect(await real.compare({ settings: work.settings, versions: [work.versions[0], work.versions[1]] }, new AbortController().signal)).toBe(criticalReport);
    const [args] = vi.mocked(launch).mock.calls[0];
    expect(args).toContain('read-only'); expect(args).toContain('--ephemeral'); expect(args).not.toContain('resume');
    expect(args.join(' ')).not.toContain(work.versions[0].markdown);
  });
  it('comparação rejeita resposta estruturada incompleta, sem armazenar texto parcial', async () => {
    const work = completedWork();
    const { real } = await executor(output({ type: 'item.completed', item: { type: 'agent_message', text: JSON.stringify({ ...criticalOutput, conclusion: '' }) } }) + output({ type: 'turn.completed' }));
    await expect(real.compare({ settings: work.settings, versions: [work.versions[0], work.versions[1]] }, new AbortController().signal)).rejects.toMatchObject({ code: 'incomplete' });
  });
  it('revisão envia briefing, A/B e relatório completos por stdin em nova execução read-only', async () => {
    const work = comparedWork();
    const script = `if (!received.includes(${JSON.stringify(JSON.stringify(work.analysis!.report))}) || !received.includes(${JSON.stringify(JSON.stringify(work.settings))}) || !received.includes(${JSON.stringify(JSON.stringify(work.versions[0].markdown))}) || !received.includes(${JSON.stringify(JSON.stringify(work.versions[1].markdown))})) process.exit(3);`;
    const { real, launch } = await executor(script + output({ type: 'item.completed', item: { type: 'agent_message', text: JSON.stringify(revisionOutput) } }) + output({ type: 'turn.completed' }));
    expect(await real.revise({ settings: work.settings, versions: [work.versions[0], work.versions[1]], report: work.analysis!.report! }, new AbortController().signal)).toEqual(revisionResult);
    const [args, options] = vi.mocked(launch).mock.calls[0];
    expect(args).toContain('read-only'); expect(args).toContain('--ephemeral'); expect(args).toContain('features.shell_tool=false');
    expect(args).not.toContain('resume'); expect(args).not.toContain('fork'); expect(args.join(' ')).not.toContain(work.versions[0].markdown);
    expect(options.env.OPENAI_API_KEY).toBeUndefined();
  });
  it('revisão rejeita saída incompleta sem registro mesmo com evento de conclusão', async () => {
    const work = comparedWork();
    const { real } = await executor(output({ type: 'item.completed', item: { type: 'agent_message', text: JSON.stringify(article) } }) + output({ type: 'turn.completed' }));
    await expect(real.revise({ settings: work.settings, versions: [work.versions[0], work.versions[1]], report: work.analysis!.report! }, new AbortController().signal)).rejects.toMatchObject({ code: 'incomplete' });
  });
  it('legenda usa o transporte restrito e exige a saída estruturada', async () => {
    const work = revisedWork();
    const { title, markdown } = work.revision!.result!.article;
    const article = { title, subtitle: articleSubtitle(markdown), markdown };
    const script = `if (!received.includes(${JSON.stringify(JSON.stringify(article))})) process.exit(3);`;
    const message = (draft: unknown) => output({ type: 'item.completed', item: { type: 'agent_message', text: JSON.stringify(draft) } });
    const { real, launch } = await executor(script + message(instagramDraft) + output({ type: 'turn.completed' }));
    const input = { settings: work.settings, article };
    expect(await real.caption(input, new AbortController().signal)).toEqual(instagramDraft);
    const [args] = vi.mocked(launch).mock.calls[0];
    expect(args).toEqual(expect.arrayContaining(['read-only', '--ephemeral', '--output-schema', 'features.shell_tool=false']));
    expect(args.join(' ')).not.toContain(markdown);
    const malformed = await executor(message({ paragraphs: ['Um parágrafo.'] }) + output({ type: 'turn.completed' }));
    await expect(malformed.real.caption(input, new AbortController().signal)).rejects.toMatchObject({ code: 'incomplete' });
  });
  it('trata falha de spawn sem expor detalhes internos', async () => {
    const { real, launch } = await executor('');
    vi.mocked(launch).mockImplementation(() => { throw Object.assign(new Error('ENOENT /private/codex'), { code: 'ENOENT' }); });
    let error: (Error & { code?: string }) | undefined;
    try { await real.generate(settings, new AbortController().signal); } catch (value) { error = value as Error & { code?: string }; }
    expect(error).toMatchObject({ code: 'process' });
    expect(error!.message).not.toMatch(/ENOENT|private|codex/);
  });
});
