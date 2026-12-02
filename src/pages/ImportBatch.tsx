import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { initialBatchSettings, maxBatchRecords, maxCsvBytes, parseBatchFilename, parseBatchSettings, type BatchImport } from '../../shared/batch';
import { csvFileError, csvSizeError, requiredColumns, validateBatchRows, type CsvPreview, type CsvRows } from '../../shared/batch-csv';
import { settingsLimits } from '../../shared/contracts';
import { EditorialFields } from '../components/EditorialFields';

function PreviewTable({ preview }: { preview: CsvPreview }) {
  return <>
    <p className="batch-columns">Colunas reconhecidas: {requiredColumns.filter(column => preview.columns.includes(column)).join(', ') || 'nenhuma'}.</p>
    {preview.errors.length > 0 && <ul className="batch-errors" role="alert">{preview.errors.map((error, index) => <li key={index}>{error}</li>)}</ul>}
    {preview.records.length > 0 && <table className="batch-preview" role="table">
      <caption>Prévia dos registros</caption>
      <thead role="rowgroup"><tr role="row">
        <th scope="col" role="columnheader">Registro</th><th scope="col" role="columnheader">Título</th><th scope="col" role="columnheader">Subtítulo</th><th scope="col" role="columnheader">Validação</th><th scope="col" role="columnheader">Mensagem</th>
      </tr></thead>
      <tbody role="rowgroup">
        {preview.records.map(record => <tr key={record.number} role="row">
          <th scope="row" role="rowheader"><span className="batch-mobile-label" aria-hidden="true">Registro </span>{record.number}</th>
          <td role="cell"><span className="batch-mobile-label" aria-hidden="true">Título</span>{record.title || '—'}</td>
          <td role="cell"><span className="batch-mobile-label" aria-hidden="true">Subtítulo</span>{record.subtitle || '—'}</td>
          <td role="cell" className={record.errors.length ? 'batch-errors' : ''}>{record.errors.length ? 'Inválido' : 'Válido'}</td>
          <td role="cell">{record.errors.join(' ') || '—'}</td>
        </tr>)}
      </tbody>
    </table>}
  </>;
}

export function ImportBatch({ onImport, onPreview, children }: {
  onImport: (request: BatchImport) => Promise<void>;
  onPreview: (csv: string, signal: AbortSignal) => Promise<CsvRows>;
  children?: ReactNode;
}) {
  const [filename, setFilename] = useState('');
  const [selection, setSelection] = useState<{ csv: string; preview: CsvPreview }>();
  const [settings, setSettings] = useState(initialBatchSettings);
  const [fileError, setFileError] = useState('');
  const [settingsError, setSettingsError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const reading = useRef<FileReader | null>(null);
  const previewRequest = useRef<AbortController | null>(null);
  const submitting = useRef(false);
  const invalid = selection?.preview.records.filter(record => record.errors.length).length ?? 0;
  const count = selection?.preview.records.length ?? 0;
  const canImport = count > 0 && !invalid && !selection?.preview.errors.length;

  useEffect(() => () => {
    reading.current?.abort();
    previewRequest.current?.abort();
  }, []);

  function selectFile(file?: File) {
    const previous = reading.current;
    reading.current = null;
    previous?.abort();
    previewRequest.current?.abort();
    setSelection(undefined);
    setFilename(file?.name ?? '');
    setFileError('');
    setLoading(false);
    if (!file) return;
    try { parseBatchFilename(file.name); }
    catch (error) { setFileError((error as Error).message); return; }
    if (file.size > maxCsvBytes) { setFileError(csvSizeError); return; }
    setLoading(true);
    const reader = new FileReader();
    reading.current = reader;
    reader.onload = async () => {
      if (reading.current !== reader) return;
      reading.current = null;
      const request = new AbortController();
      previewRequest.current = request;
      try {
        const csv = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(reader.result as ArrayBuffer);
        const error = csvFileError(csv);
        if (error) { setFileError(error); return; }
        const rows = await onPreview(csv, request.signal);
        if (!request.signal.aborted) setSelection({ csv, preview: validateBatchRows(rows) });
      } catch (error) {
        if (!request.signal.aborted) setFileError(error instanceof TypeError ? 'Não foi possível ler o CSV como UTF-8 ou acessar o servidor local.' : (error as Error).message);
      } finally {
        if (!request.signal.aborted) setLoading(false);
      }
    };
    reader.onerror = () => {
      if (reading.current === reader) {
        reading.current = null;
        setLoading(false);
        setFileError('Não foi possível ler o arquivo selecionado.');
      }
    };
    reader.readAsArrayBuffer(file);
  }
  function clearFile() {
    selectFile();
    if (input.current) { input.current.value = ''; input.current.focus(); }
  }
  async function confirm(event: FormEvent) {
    event.preventDefault();
    if (!selection || !canImport || submitting.current) return;
    let validated: typeof settings;
    try { validated = parseBatchSettings(settings); }
    catch (error) {
      setSettingsError((error as Error).message);
      document.getElementById('batch-customTone')?.focus();
      return;
    }
    submitting.current = true;
    setBusy(true);
    try { await onImport({ filename, csv: selection.csv, settings: validated }); }
    finally { submitting.current = false; setBusy(false); }
  }

  return <section className="works-container batch-import" aria-labelledby="import-title">
    <div className="works-heading"><h1 id="import-title">Importar lote</h1></div>
    {children}
    <form className="writing-form" onSubmit={confirm} noValidate>
      <fieldset disabled={busy} className="batch-fields">
        <div>
          <label htmlFor="batch-file">Arquivo CSV</label>
          <p id="batch-file-help" className="session-note">Até {maxBatchRecords} registros e 128 KiB. Use os cabeçalhos titulo_blog e subtitulo_blog.</p>
          <input id="batch-file" ref={input} type="file" accept=".csv,text/csv" aria-describedby="batch-file-help" onChange={event => selectFile(event.target.files?.[0])}/>
          {filename && <button type="button" className="secondary-button" onClick={clearFile}>Remover arquivo</button>}
          {fileError && <p className="batch-errors" role="alert">{fileError}</p>}
          <label htmlFor="batch-context">Instruções adicionais <span className="optional">opcional</span></label>
          <textarea id="batch-context" value={settings.context} maxLength={settingsLimits.context} rows={4} onChange={event => setSettings(current => ({ ...current, context: event.target.value }))}/>
        </div>
        <div className="writing-options">
          <h2>Configurações editoriais</h2>
          <EditorialFields prefix="batch-" settings={settings} toneError={settingsError} onChange={patch => {
            setSettings(current => ({ ...current, ...patch })); setSettingsError('');
          }}/>
        </div>
      </fieldset>
      {selection && <PreviewTable preview={selection.preview}/>}
      <div className="form-footer">
        <p role="status">{loading ? 'Lendo registros…' : selection ? (canImport ? `${count} ${count === 1 ? 'trabalho será criado' : 'trabalhos serão criados'} em Aguardando.` : 'Corrija os problemas do CSV antes de criar os trabalhos.') : 'Selecione um CSV para conferir os registros.'} <span className="demo-description">A importação apenas salva os trabalhos. Nenhuma chamada de IA é feita.</span></p>
        <button type="submit" className="primary-button" disabled={!canImport || busy}>{busy ? 'Salvando…' : 'Criar trabalhos'} <ArrowUpRight size={18}/></button>
      </div>
    </form>
  </section>;
}
