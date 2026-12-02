import {parseSocialResult,socialSchema,socialPrompt,type SocialInput} from '../../shared/radar-social.js';
import { parsePitches, parseVideo } from '../../shared/radar-content.js';
import { radarPrompt, pitchSchema, videoSchema } from './radar-prompt.js';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { parseArticle, type WritingSettings } from '../../shared/contracts.js';
import { articleSchema, editorialPrompt } from './prompt.js';
import { GenerationError, type Executor, type Article } from './executor.js';
import { parseCriticalOutput, type ComparisonInput } from '../../shared/critical.js';
import { comparisonPrompt, comparisonSchema } from './comparison-prompt.js';
import { parseRevisionOutput, type RevisionInput, type RevisionResult } from '../../shared/revision.js';
import { revisionPrompt, revisionSchema } from './revision-prompt.js';
import { parseInstagramDraft, type InstagramDraft, type InstagramInput } from '../../shared/instagram.js';
import { instagramPrompt, instagramSchema } from './instagram-prompt.js';

export type Spawn = (args: string[], options: { cwd: string; env: NodeJS.ProcessEnv }) => ChildProcessWithoutNullStreams;
export function codexArgs(schema: string): string[] {
  return ['--no-daemon', '-a', 'never', 'exec', '--ignore-user-config', '--ephemeral', '--sandbox', 'read-only',
    '--skip-git-repo-check', '--json', '--color', 'never', '--output-schema', schema,
    '-c', 'forced_login_method="chatgpt"', '-c', 'model_provider="openai"', '-c', 'web_search="disabled"',
    '-c', 'project_doc_max_bytes=0', '-c', 'features.shell_tool=false', '-c', 'features.unified_exec=false',
    '-c', 'features.apps=false', '-c', 'features.multi_agent=false', '-c', 'features.hooks=false',
    '-c', 'features.memories=false', '-c', 'features.view_image=false', '-c', 'features.code_mode.enabled=false', '-'];
}

export class CodexExecutor implements Executor {
  readonly mode = 'codex' as const;
  constructor(private readonly workRoot: string, private readonly options: {
    spawn?: Spawn; timeoutMs?: number; maxOutputBytes?: number;
    onExit?: (status: { exitCode: number | null; signal: string | null; events: number }) => void;
  } = {}) {}

  async generate(settings: WritingSettings, signal: AbortSignal): Promise<Article> {
    return this.execute(editorialPrompt(settings), articleSchema, parseArticle, 55000, signal);
  }

  async compare(input: ComparisonInput, signal: AbortSignal): Promise<string> {
    return this.execute(comparisonPrompt(input), comparisonSchema, parseCriticalOutput, 600000, signal);
  }

  async revise(input: RevisionInput, signal: AbortSignal): Promise<RevisionResult> {
    return this.execute(revisionPrompt(input), revisionSchema, parseRevisionOutput, 1200000, signal);
  }

  async caption(input: InstagramInput, signal: AbortSignal): Promise<InstagramDraft> {
    return this.execute(instagramPrompt(input), instagramSchema, parseInstagramDraft, 450000, signal);
  }

  async radarAnalyze(input: unknown, signal: AbortSignal) { return this.execute(radarPrompt('analysis',input),pitchSchema,parsePitches,35000,signal); }
  async radarVideo(input: unknown, signal: AbortSignal) { return this.execute(radarPrompt('video',input),videoSchema,parseVideo,20000,signal); }

  async radarSocial(input:SocialInput,signal:AbortSignal){return this.execute(socialPrompt(input),socialSchema(input),v=>parseSocialResult(v,input),20000,signal);}

  private async execute<T>(prompt: string, schemaDefinition: object, validate: (value: unknown) => T, maxInputBytes: number, signal: AbortSignal): Promise<T> {
    // Do not strip nesting/sandbox guards to make an inherited developer session work.
    if (!this.options.spawn && (process.env.CODEX_THREAD_ID || process.env.CODEX_SANDBOX || process.env.CODEX_SANDBOX_NETWORK_DISABLED === '1')) throw new GenerationError('sandbox');
    if (Buffer.byteLength(prompt) > maxInputBytes) throw new GenerationError('limit');
    if (signal.aborted) throw new GenerationError('cancelled');
    await mkdir(this.workRoot, { recursive: true, mode: 0o700 });
    const cwd = await mkdtemp(path.join(this.workRoot, 'writer-'));
    try {
      const schema = path.join(cwd, 'article.schema.json');
      await writeFile(schema, JSON.stringify(schemaDefinition), { mode: 0o600 });
      const env: NodeJS.ProcessEnv = {};
      // The CLI itself resolves the existing ChatGPT session; never read/copy credentials.
      for (const key of ['PATH', 'HOME', 'TMPDIR', 'LANG', 'LC_ALL', 'CODEX_HOME', 'SSL_CERT_FILE', 'SSL_CERT_DIR']) {
        if (process.env[key]) env[key] = process.env[key];
      }
      const launch: Spawn = this.options.spawn ?? ((args, opts) => spawn('codex', args, { ...opts, shell: false, detached: true, stdio: 'pipe' }));
      return await new Promise<T>((resolve, reject) => {
        let child: ChildProcessWithoutNullStreams;
        try { child = launch(codexArgs(schema), { cwd, env }); } catch { reject(new GenerationError('process')); return; }
        let buffer = '', message: string | undefined, completed = false, bytes = 0, events = 0;
        let auth = false, quota = false, network = false, failure: GenerationError | undefined;
        let killTimer: ReturnType<typeof setTimeout> | undefined;
        const kill = (sig: NodeJS.Signals) => {
          try {
            if (!this.options.spawn && child.pid) process.kill(-child.pid, sig);
            else child.kill(sig);
          } catch { /* Process already exited. */ }
        };
        const stop = (error: GenerationError) => {
          if (failure) return;
          failure = error;
          kill('SIGTERM');
          killTimer = setTimeout(() => kill('SIGKILL'), 1000);
        };
        const abort = () => stop(new GenerationError('cancelled'));
        const timeout = setTimeout(() => stop(new GenerationError('timeout')), this.options.timeoutMs ?? 180000);
        signal.addEventListener('abort', abort, { once: true });
        if (signal.aborted) abort();
        const inspectAuth = (value: string) => {
          if (/unauthorized|authentication|not logged in|token expired|401|login required/i.test(value)) auth = true;
          if (/quota|usage.limit|rate.limit|429|exceeded.*limit/i.test(value)) quota = true;
          if (/ECONN|ENOTFOUND|network.error|connection.(failed|reset|refused)|failed to (connect|fetch)/i.test(value)) network = true;
        };
        const processError = () => new GenerationError(auth ? 'auth' : quota ? 'quota' : network ? 'network' : 'process');
        const consume = (line: string) => {
          if (!line.trim() || failure) return;
          try {
            const event = JSON.parse(line);
            events++;
            if (event.type === 'error' || event.type === 'turn.failed') {
              inspectAuth(JSON.stringify(event));
              stop(processError());
            }
            if (event.type === 'turn.completed') completed = true;
            if (event.type === 'item.completed' && event.item?.type === 'agent_message') message = event.item.text;
            if (event.item && ['command_execution','file_change','mcp_tool_call','web_search'].includes(event.item.type)) stop(new GenerationError('process'));
          } catch { stop(new GenerationError('incomplete')); }
        };
        const count = (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes > (this.options.maxOutputBytes ?? 1024 * 1024)) stop(new GenerationError('limit'));
        };
        child.stdout.setEncoding('utf8');
        child.stdout.on('data', (chunk: string) => {
          count(Buffer.from(chunk));
          if (failure) return;
          buffer += chunk;
          let index: number;
          while ((index = buffer.indexOf('\n')) !== -1) {
            consume(buffer.slice(0, index)); buffer = buffer.slice(index + 1);
          }
        });
        child.stderr.on('data', (chunk: Buffer) => { count(chunk); inspectAuth(chunk.toString()); });
        child.stdin.on('error', () => stop(new GenerationError('process')));
        child.on('error', () => { failure ??= new GenerationError('process'); });
        child.on('close', (code, exitSignal) => {
          consume(buffer);
          clearTimeout(timeout); clearTimeout(killTimer); signal.removeEventListener('abort', abort);
          // Diagnostics contain only counts and exit status, never raw stderr, prompts or tokens.
          this.options.onExit?.({ exitCode: code, signal: exitSignal, events });
          if (failure) { reject(failure.code === 'process' ? processError() : failure); return; }
          if (code !== 0 || exitSignal) { reject(processError()); return; }
          if (!completed || !message) { reject(new GenerationError('incomplete')); return; }
          try { resolve(validate(JSON.parse(message))); } catch { reject(new GenerationError('incomplete')); }
        });
        child.stdin.end(prompt);
      });
    } finally { await rm(cwd, { recursive: true, force: true }); }
  }
}
