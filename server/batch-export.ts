import { maxBatchRecords, type Batch } from '../shared/batch.js';
import { uuidV4, type WorkEntry } from '../shared/contracts.js';
import { maxExportContentBytes, maxExportFiles, type BatchExportOptions, type BatchExportPreview, type ExportWarning } from '../shared/batch-export.js';
import type { SubjectExportRead } from './subjects.js';
import { ExportError, type ExportFile } from './export-zip.js';

interface ExportMaterial {
  status: 'included' | 'missing' | 'not_selected' | 'inconsistent' | 'unreadable';
  path?: string;
}
interface ExportWork {
  id: string;
  order: number;
  articleVersion: 'a' | 'b' | 'c' | null;
  article: ExportMaterial;
  instagram: ExportMaterial;
  subject: ExportMaterial & { summary: 'available' | 'pending' };
  warnings: ExportWarning[];
}
export interface BatchExportSnapshot {
  batch: Batch;
  works: WorkEntry[];
  subjects: Map<string, SubjectExportRead>;
}
export function exportFilename(order: number, title: string, id: string) {
  if (!uuidV4.test(id) || !Number.isInteger(order) || order < 1 || order > maxBatchRecords) throw new Error('Identificador de arquivo inválido.');
  const slug = title.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60).replace(/^-|-$/g, '') || 'sem-titulo';
  return `${String(order).padStart(2, '0')}-${slug}-${id}`;
}
function csvCell(value: string) {
  const dangerous = /^[\s\uFEFF]*[=+\-@＝＋－＠]/u.test(value) || /^[\t\r\n]/.test(value);
  const text = dangerous ? "'" + value : value;
  return { cell: '"' + text.replace(/"/g, '""') + '"', protected: dangerous };
}

export function prepareBatchExport(snapshot: BatchExportSnapshot, options: BatchExportOptions, exportedAt: string) {
  const { batch, works, subjects } = snapshot;
  if (batch.workIds.length < 1 || batch.workIds.length > maxBatchRecords || batch.workIds.length !== batch.count) throw new ExportError(400, 'O lote precisa ter de 1 a 30 trabalhos.');
  const byId = new Map(works.map(work => [work.id, work]));
  const files: ExportFile[] = [];
  const warnings: ExportWarning[] = [];
  let bytes = 0;
  function add(path: string, content: string) {
    bytes += Buffer.byteLength(content);
    if (bytes > maxExportContentBytes || files.length >= maxExportFiles) throw new ExportError(413, 'O pacote excede o limite de tamanho da exportação.');
    files.push({ path, content });
  }
  for (const directory of ['artigos/', 'instagram/', 'assuntos/', 'canva/']) add(directory, '');
  const available = { articles: 0, instagram: 0, summaries: 0, subjects: 0 };
  let missingItems = 0;
  const csv = [['titulo_blog', 'subtitulo_blog', 'resumo_editorial', 'status_artigo', 'status_instagram'].map(value => csvCell(value).cell).join(',')];
  const exportedWorks: ExportWork[] = [];
  for (const [index, id] of batch.workIds.entries()) {
    const work = byId.get(id);
    if (!work || work.batchId !== batch.id) throw new ExportError(400, 'O lote contém vínculo de trabalho inválido.');
    const basename = exportFilename(index + 1, work.settings.subject, id);
    const rowWarnings: ExportWarning[] = [];
    const warn = (code: string, message: string) => rowWarnings.push({ workId: id, code, message });
    const final = work.revision?.state === 'success' ? work.revision.result?.article : undefined;
    const draft = !final && options.articles && options.draft !== 'none' ? work.versions.find(version => version.id === options.draft) : undefined;
    const article = final ?? draft;
    const instagram = work.instagram?.state === 'success' ? work.instagram.content : undefined;
    const subject = subjects.get(id);
    if (final) available.articles++;
    if (instagram !== undefined) available.instagram++;
    if (work.editorialSummary) available.summaries++;
    if (subject?.status === 'available') available.subjects++;
    const exported: ExportWork = {
      id, order: index + 1, articleVersion: null,
      article: { status: 'not_selected' }, instagram: { status: 'not_selected' },
      subject: { status: 'not_selected', summary: work.editorialSummary ? 'available' : 'pending' }, warnings: rowWarnings,
    };
    if (options.articles) {
      if (!final) warn('final_missing', 'A Versão C concluída está ausente.');
      if (article) {
        const version = final ? 'c' : draft!.id;
        const path = final ? `artigos/finais/${basename}-c.md` : `artigos/rascunhos/${basename}-rascunho-${version}.md`;
        add(path, `# ${article.title}\n\n${article.markdown}`);
        exported.article = { status: 'included', path };
        exported.articleVersion = version;
      } else {
        exported.article.status = 'missing'; missingItems++;
        if (options.draft !== 'none') warn('draft_missing', 'O rascunho escolhido também está ausente.');
      }
    }
    if (options.instagram) {
      if (instagram !== undefined) {
        const path = `instagram/${basename}.txt`;
        add(path, instagram);
        exported.instagram = { status: 'included', path };
      } else {
        exported.instagram.status = 'missing'; missingItems++;
        warn('instagram_missing', 'A legenda concluída está ausente.');
      }
    }
    if (options.subjects) {
      if (subject?.status === 'available') {
        const path = `assuntos/${basename}.md`;
        add(path, subject.content);
        exported.subject = { ...exported.subject, status: 'included', path };
      } else {
        exported.subject.status = subject?.status ?? 'missing'; missingItems++;
        warn('subject_' + exported.subject.status, 'O documento editorial está ausente, inconsistente ou não pôde ser lido.');
      }
    }
    if ((options.subjects || options.canva) && !work.editorialSummary) warn('summary_pending', 'O resumo editorial permanece pendente.');
    if (options.canva) {
      const cells = [
        work.settings.subject, work.settings.blogSubtitle ?? '', work.editorialSummary?.join('\n') ?? '',
        final ? 'final' : draft ? `rascunho_${draft.id}` : 'ausente',
        instagram !== undefined ? 'disponivel' : 'ausente',
      ].map((value, column) => {
        const formatted = csvCell(value);
        if (formatted.protected) warn('csv_formula_protected', `A célula da coluna ${column + 1} recebeu apóstrofo de proteção na exportação CSV.`);
        return formatted.cell;
      });
      csv.push(cells.join(','));
    }
    warnings.push(...rowWarnings);
    exportedWorks.push(exported);
  }
  if (options.canva) add('canva/conteudos.csv', '\uFEFF' + csv.join('\r\n') + '\r\n');
  const name = batch.filename.replace(/\\/g, '/').split('/').at(-1) || 'lote';
  const manifest = {
    formatVersion: '1.0', exportedAt,
    batch: { id: batch.id, name, importedAt: batch.importedAt },
    workCount: batch.count, options, works: exportedWorks,
    canva: { status: options.canva ? 'included' : 'not_selected', ...(options.canva && { path: 'canva/conteudos.csv' }) },
    warnings,
  };
  add('manifesto.json', JSON.stringify(manifest, null, 2) + '\n');
  const preview: BatchExportPreview = { batchId: batch.id, name, count: batch.count, available, missingItems, warnings };
  return { files, preview, manifest };
}
