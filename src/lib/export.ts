import { maxExportZipBytes, type BatchExportOptions, type BatchExportPreview } from '../../shared/batch-export';

export function exportMarkdown(markdown: string, version: 'a' | 'b' | 'c', demo = true) {
  downloadText(markdown, `reviseai-${demo ? 'demonstracao-' : ''}versao-${version}.md`, 'text/markdown');
}
export function exportCriticalMarkdown(markdown: string) {
  downloadText(markdown, 'reviseai-comparacao-critica.md', 'text/markdown');
}
export function exportInstagramText(content: string) {
  downloadText(content, 'reviseai-legenda-instagram.txt', 'text/plain');
}
function downloadText(content: string, filename: string, type: string) {
  const blob = new Blob([content], { type: `${type};charset=utf-8` });
  downloadBlob(blob, filename);
}
function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = filename;
  try { document.body.appendChild(anchor); anchor.click(); }
  finally { anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
async function batchExportResponse(id: string, options: BatchExportOptions, preview: boolean, signal: AbortSignal) {
  const response = await fetch(`/api/batches/${encodeURIComponent(id)}/export${preview ? '/preview' : ''}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(options), signal,
  });
  if (!response.ok) {
    const data = await response.json();
    throw new Error(typeof data.error === 'string' ? data.error : 'Não foi possível exportar o lote.');
  }
  return response;
}
export async function previewBatchExport(id: string, options: BatchExportOptions, signal: AbortSignal): Promise<BatchExportPreview> {
  return (await batchExportResponse(id, options, true, signal)).json();
}
export async function downloadBatchExport(id: string, options: BatchExportOptions, signal: AbortSignal) {
  const response = await batchExportResponse(id, options, false, signal);
  if (!response.headers.get('content-type')?.startsWith('application/zip')
      || Number(response.headers.get('content-length')) > maxExportZipBytes) throw new Error('Resposta de exportação inválida ou muito grande.');
  const blob = await response.blob();
  if (blob.size > maxExportZipBytes) throw new Error('O pacote excede o limite de download.');
  downloadBlob(blob, `reviseai-lote-${id}.zip`);
}

export function downloadRadarText(content:string, extension:'md'|'txt') { downloadText(content, `reviseai-roteiro.${extension}`, extension==='md'?'text/markdown':'text/plain'); }
