import { lstat, mkdir, open, readFile, readdir, rename, unlink } from 'node:fs/promises';
import { constants } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { uuidV4, type WorkEntry } from '../shared/contracts.js';

const status = {
  draft: 'Rascunho — aguarda confirmação', waiting: 'Aguardando', queued: 'Aguardando', processing: 'Processando', success: 'Concluído',
  error: 'Falhou', cancelled: 'Cancelado', interrupted: 'Interrompido',
} as const;
const marker = (id: string) => `<!-- reviseai-assunto: ${id} -->\n`;

function block(value: string) {
  const longest = Math.max(2, ...Array.from(value.matchAll(/~+/g), match => match[0].length));
  const fence = '~'.repeat(longest + 1);
  return `${fence}text\n${value}\n${fence}`;
}

function subjectMarkdown(work: WorkEntry) {
  const { id, settings, state, editorialSummary } = work;
  return [
    marker(id) + '# Assunto editorial',
    `**ID permanente** \`${id}\`\n\n**Status do assunto** ${status[state]}`,
    `## Título original\n\n${block(settings.subject)}`,
    `## Subtítulo original\n\n${settings.blogSubtitle ? block(settings.blogSubtitle) : 'Não informado.'}`,
    `## Resumo editorial\n\n${editorialSummary ? block(editorialSummary.join('\n')) : 'Pendente.'}`,
  ].join('\n\n') + '\n';
}

export interface SubjectChange { id: string; before?: string; after?: string }
export type SubjectExportRead = { status: 'available'; content: string } | { status: 'missing' | 'inconsistent' | 'unreadable' };

export function subjectChanges(previous: WorkEntry[], next: WorkEntry[]): SubjectChange[] {
  const changes = new Map(previous.map(work => [work.id, { id: work.id, before: subjectMarkdown(work) } as SubjectChange]));
  for (const work of next) {
    const change = changes.get(work.id);
    const after = subjectMarkdown(work);
    if (change?.before === after) changes.delete(work.id);
    else changes.set(work.id, { ...change, id: work.id, after });
  }
  return [...changes.values()];
}

export class SubjectLibrary {
  private readonly directory: string;
  constructor(root: string) { this.directory = path.join(root, 'assuntos'); }

  private async ensureDirectory() {
    await mkdir(this.directory, { mode: 0o700, recursive: true });
    if (!(await lstat(this.directory)).isDirectory()) throw new Error('Diretório de assuntos inválido.');
  }

  private filename(id: string) {
    if (!uuidV4.test(id)) throw new Error('Identificador de assunto inválido.');
    return path.join(this.directory, `${id}.md`);
  }

  private async read(id: string) {
    const file = this.filename(id);
    try {
      const info = await lstat(file);
      if (!info.isFile() || info.size > 32 * 1024) throw new Error('Arquivo de assunto inválido.');
      return await readFile(file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
  }
  async readForExport(work: WorkEntry): Promise<SubjectExportRead> {
    try {
      if (!(await lstat(this.directory)).isDirectory()) return { status: 'inconsistent' };
      const file = this.filename(work.id);
      if (!(await lstat(file)).isFile()) return { status: 'inconsistent' };
      const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
      try {
        const info = await handle.stat();
        if (!info.isFile() || info.size > 32 * 1024) return { status: 'inconsistent' };
        const content = await handle.readFile('utf8');
        return content === subjectMarkdown(work) ? { status: 'available', content } : { status: 'inconsistent' };
      } finally { await handle.close(); }
    } catch (error) {
      return { status: (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'unreadable' };
    }
  }

  async replace(id: string, content?: string) {
    await this.ensureDirectory();
    const file = this.filename(id);
    const existing = await this.read(id);
    if (existing !== undefined && !existing.startsWith(marker(id))) throw new Error('Arquivo de assunto fora da biblioteca.');
    if (existing === content) return;
    if (content === undefined) {
      await unlink(file);
      return;
    }
    const temp = path.join(this.directory, `.reviseai-assunto-${randomUUID()}.tmp`);
    try {
      const handle = await open(temp, 'wx', 0o600);
      try { await handle.writeFile(content); await handle.sync(); } finally { await handle.close(); }
      await rename(temp, file);
    } finally { await unlink(temp).catch(() => {}); }
  }

  async sync() {
    const directory = await open(this.directory, 'r');
    try { await directory.sync(); } finally { await directory.close(); }
  }

  async reconcile(works?: WorkEntry[]) {
    await this.ensureDirectory();
    const ids = new Set(works?.map(work => work.id));
    for (const work of works ?? []) await this.replace(work.id, subjectMarkdown(work));
    for (const entry of await readdir(this.directory, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const temp = /^\.reviseai-assunto-(.+)\.tmp$/.exec(entry.name)?.[1];
      if (temp && uuidV4.test(temp)) {
        await unlink(path.join(this.directory, entry.name));
        continue;
      }
      const id = /^(.*)\.md$/.exec(entry.name)?.[1];
      if (id && uuidV4.test(id) && !ids.has(id) && (await this.read(id))?.startsWith(marker(id))) {
        if (!works) throw new Error('O JSON de trabalhos está ausente. Restaure o backup antes de iniciar.');
        await this.replace(id);
      }
    }
    await this.sync();
  }
}
