import { open } from 'node:fs/promises';
import { constants } from 'node:fs';
import { uuidV4 } from '../../shared/contracts.js';
import { parseEditorialSummary, type EditorialSummary } from '../../shared/subject.js';

const maxWorkStoreBytes = 32 * 1024 * 1024;
const maxWorks = 1_000;

export interface EditorialLibraryEntry {
  id: string;
  title: string;
  subtitle?: string;
  summary?: EditorialSummary;
}

/** Read-only reader for the canonical work records. Subject Markdown is a derived view. */
export async function readEditorialWorks(filePath: string): Promise<EditorialLibraryEntry[]> {
  let handle;
  try { handle = await open(filePath, constants.O_RDONLY | constants.O_NOFOLLOW); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw new Error('Não foi possível abrir a biblioteca editorial em modo somente leitura.');
  }
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size > maxWorkStoreBytes) throw new Error('Arquivo da biblioteca editorial inválido ou acima do limite.');
    let raw: unknown;
    try { raw = JSON.parse(await handle.readFile('utf8')); }
    catch { throw new Error('O arquivo da biblioteca editorial não contém JSON válido.'); }
    const items = Array.isArray(raw) ? raw : raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (() => {
          const snapshot = raw as { version?: unknown; works?: unknown };
          if (snapshot.version !== 1 || !Array.isArray(snapshot.works)) throw new Error('Formato da biblioteca editorial não reconhecido.');
          return snapshot.works;
        })()
      : undefined;
    if (!items || items.length > maxWorks) throw new Error('Quantidade de trabalhos inválida ou acima do limite.');
    const works = items.map(value => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Registro editorial inválido.');
      const item = value as Record<string, unknown>;
      const settings = item.settings;
      if (!uuidV4.test(String(item.id)) || !settings || typeof settings !== 'object' || Array.isArray(settings)) throw new Error('Registro editorial inválido.');
      const fields = settings as Record<string, unknown>;
      if (typeof fields.subject !== 'string' || !fields.subject.trim() || fields.subject.length > 200 || /[\p{Cc}\p{Cs}]/u.test(fields.subject)
          || (fields.blogSubtitle !== undefined && (typeof fields.blogSubtitle !== 'string' || !fields.blogSubtitle.trim() || fields.blogSubtitle.length > 500 || /[\p{Cc}\p{Cs}]/u.test(fields.blogSubtitle)))) throw new Error('Metadados editoriais inválidos.');
      const summary = item.editorialSummary === undefined ? undefined : parseEditorialSummary(item.editorialSummary);
      return { id: item.id as string, title: fields.subject, ...(fields.blogSubtitle !== undefined && { subtitle: fields.blogSubtitle as string }), ...(summary && { summary }) };
    });
    if (new Set(works.map(work => work.id)).size !== works.length) throw new Error('A biblioteca contém IDs de trabalho duplicados.');
    return works;
  } finally { await handle.close(); }
}
