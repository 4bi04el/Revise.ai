import { useEffect, useRef, useState } from 'react';
import type { Batch } from '../../shared/batch';
import { defaultBatchExportOptions, type BatchExportOptions, type BatchExportPreview } from '../../shared/batch-export';
import { downloadBatchExport, previewBatchExport } from '../lib/export';

const labels = [
  ['articles', 'Incluir artigos Markdown'],
  ['instagram', 'Incluir legendas Instagram'],
  ['subjects', 'Incluir resumos editoriais Markdown'],
  ['canva', 'Incluir CSV para Canva'],
] as const;

export function BatchExportDialog({ batch, onClose }: { batch: Batch; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const downloading = useRef<AbortController | null>(null);
  const [options, setOptions] = useState(defaultBatchExportOptions);
  const [preview, setPreview] = useState<BatchExportPreview>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    const element = dialog.current!;
    element.showModal(); close.current?.focus();
    return () => {
      downloading.current?.abort();
      element.close();
      if (previous?.isConnected) previous.focus();
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    void previewBatchExport(batch.id, options, controller.signal)
      .then(value => { if (!controller.signal.aborted) setPreview(value); })
      .catch(failure => { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Não foi possível consultar os materiais.'); });
    return () => controller.abort();
  }, [batch.id, options]);
  const change = (patch: Partial<BatchExportOptions>) => {
    setPreview(undefined); setFeedback('');
    setOptions(current => ({ ...current, ...patch }));
  };
  return <dialog ref={dialog} className="delete-work-dialog batch-export-dialog" aria-labelledby="export-batch-title" onCancel={event => {
    event.preventDefault(); if (!busy) onClose();
  }}>
    <h2 id="export-batch-title">Exportar lote</h2>
    <p className="batch-export-name">{batch.filename} · {batch.count} trabalhos</p>
    <fieldset disabled={busy} className="batch-export-options">
      <legend>Materiais do pacote</legend>
      {labels.map(([key, label]) => <label key={key}>
        <input type="checkbox" checked={options[key]} onChange={event => change({ [key]: event.target.checked, ...(key === 'articles' && !event.target.checked && { draft: 'none' as const }) })}/>{label}
      </label>)}
      <label htmlFor="export-draft">Quando a Versão C estiver ausente</label>
      <select id="export-draft" value={options.draft} disabled={!options.articles} onChange={event => change({ draft: event.target.value as BatchExportOptions['draft'] })}>
        <option value="none">Registrar ausência da versão final</option>
        <option value="a">Incluir Versão A como rascunho</option>
        <option value="b">Incluir Versão B como rascunho</option>
      </select>
    </fieldset>
    {preview ? <>
      <dl className="batch-export-counts">
        <div><dt>Artigos finais disponíveis</dt><dd>{preview.available.articles}</dd></div>
        <div><dt>Legendas disponíveis</dt><dd>{preview.available.instagram}</dd></div>
        <div><dt>Resumos disponíveis</dt><dd>{preview.available.summaries}</dd></div>
        <div><dt>Documentos editoriais disponíveis</dt><dd>{preview.available.subjects}</dd></div>
        <div><dt>Itens ausentes no pacote selecionado</dt><dd>{preview.missingItems}</dd></div>
      </dl>
      {!!preview.warnings.length && <details className="batch-export-warnings" open>
        <summary>Avisos de materiais</summary>
        <ul>{preview.warnings.map((warning, index) => <li key={index}>Trabalho {batch.workIds.indexOf(warning.workId) + 1} · {warning.message}</li>)}</ul>
      </details>}
    </> : !error && <p role="status">Conferindo materiais…</p>}
    {error && <p role="alert" className="editorial-error">{error}</p>}
    {feedback && <p role="status">{feedback}</p>}
    <div className="delete-work-actions">
      <button ref={close} className="secondary-button" disabled={busy} onClick={onClose}>Fechar</button>
      <button className="primary-button" disabled={!preview || busy} onClick={async () => {
        if (downloading.current) return;
        const controller = new AbortController();
        downloading.current = controller;
        setBusy(true); setError(''); setFeedback('');
        try { await downloadBatchExport(batch.id, options, controller.signal); setFeedback('ZIP baixado. Confira o manifesto para consultar os materiais ausentes.'); }
        catch (failure) { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Não foi possível baixar o ZIP.'); }
        finally { downloading.current = null; setBusy(false); }
      }}>{busy ? 'Preparando ZIP…' : 'Baixar ZIP'}</button>
    </div>
  </dialog>;
}
