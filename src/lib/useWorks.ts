import { useEffect, useRef, useState } from 'react';
import { parseWork, type WorkEntry, type WritingSettings } from '../../shared/contracts';
import { parseBatch, type Batch, type BatchImport } from '../../shared/batch';
import type { CsvRows } from '../../shared/batch-csv';
import type { BatchLevel, BatchPlan } from '../../shared/batch-queue';
import type { EditorialSummary } from '../../shared/subject';

async function api(url: string, init?: RequestInit) {
  const response = await fetch(url, init);
  const data = await response.json();
  if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Não foi possível acessar o servidor local.');
  return data;
}
const post = (body: unknown) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export function previewBatch(csv: string, signal: AbortSignal): Promise<CsvRows> {
  return api('/api/batches/preview', { ...post({ csv }), signal });
}
export function useWorks() {
  const [works, setWorks] = useState<WorkEntry[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [batchesLoaded, setBatchesLoaded] = useState(false);
  const [batchError, setBatchError] = useState('');
  const [mode, setMode] = useState<'codex' | 'simulated'>('simulated');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [ready, setReady] = useState(false);
  const mounted = useRef(false);
  const mutation = useRef(0);
  const sending = useRef(false);
  const editorialRequests = useRef(new Set<string>());
  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      const revision = mutation.current;
      const [workResult, batchResult] = await Promise.allSettled([
          api('/api/works', { signal: controller.signal }),
          api('/api/batches', { signal: controller.signal }),
      ]);
      if (mounted.current && !controller.signal.aborted && revision === mutation.current) {
        try {
          if (workResult.status === 'rejected') throw workResult.reason;
          if (!Array.isArray(workResult.value)) throw new Error('Histórico inválido recebido do servidor.');
          setWorks(workResult.value.map(parseWork));
        } catch (failure) { setError(failure instanceof Error ? failure.message : 'Servidor local indisponível.'); }
        try {
          if (batchResult.status === 'rejected') throw batchResult.reason;
          if (!Array.isArray(batchResult.value)) throw new Error('Lista de lotes inválida recebida do servidor.');
          setBatches(batchResult.value.map(parseBatch));
          setBatchesLoaded(true);
          setBatchError('');
        } catch (failure) {
          setBatchError(`Não foi possível carregar os lotes. ${failure instanceof Error ? failure.message : 'Confira o servidor local.'}`);
        }
      }
      if (!controller.signal.aborted) timer = setTimeout(refresh, 1000);
    };
    void api('/api/health', { signal: controller.signal }).then(data => {
      if (!['codex','simulated'].includes(data.mode)) throw new Error('Executor desconhecido.');
      if (mounted.current) { setMode(data.mode); setReady(true); }
    }).catch(() => { if (mounted.current && !controller.signal.aborted) setError('Não foi possível confirmar o modo do servidor. Recarregue a página.'); });
    void refresh();
    return () => { mounted.current = false; controller.abort(); clearTimeout(timer); };
  }, []);
  const submit = async (settings: WritingSettings) => {
    if (!ready) { setError('Aguarde a confirmação do modo do servidor.'); return null; }
    if (sending.current) return null;
    sending.current = true; setSubmitting(true); setError('');
    try {
      const request = post(settings);
      const work = parseWork(await api('/api/works', { ...request, headers: { ...request.headers, 'X-Revise-Executor': mode } }));
      mutation.current++;
      if (mounted.current) setWorks(current => [work, ...current.filter(w => w.id !== work.id)]);
      return work.id;
    } catch (failure) {
      if (mounted.current) setError(failure instanceof Error ? failure.message : 'Não foi possível salvar a solicitação.');
      return null;
    } finally { sending.current = false; if (mounted.current) setSubmitting(false); }
  };
  const importBatch = async (input: BatchImport) => {
    if (sending.current) return null;
    sending.current = true; setError('');
    try {
      const data = await api('/api/batches', post(input));
      const batch = parseBatch(data.batch);
      const imported: WorkEntry[] = data.works.map(parseWork);
      mutation.current++;
      const ids = new Set(batch.workIds);
      if (mounted.current) {
        setWorks(current => [...imported, ...current.filter(work => !ids.has(work.id))]);
        setBatches(current => [batch, ...current.filter(item => item.id !== batch.id)]);
        setBatchesLoaded(true);
        setBatchError('');
      }
      return batch;
    } catch (failure) {
      if (mounted.current) setError(failure instanceof Error ? failure.message : 'Não foi possível importar o lote.');
      return null;
    } finally { sending.current = false; }
  };
  const cancel = async (id: string) => {
    try {
      const work = parseWork(await api(`/api/works/${encodeURIComponent(id)}/cancel`, post({})));
      mutation.current++;
      if (mounted.current) { setWorks(current => current.map(w => w.id === id ? work : w)); setError(''); }
    } catch (failure) { if (mounted.current) setError(failure instanceof Error ? failure.message : 'Não foi possível cancelar.'); }
  };
  const saveEditorialSummary = async (id: string, summary: EditorialSummary) => {
    const work = parseWork(await api(`/api/works/${encodeURIComponent(id)}/editorial-summary`, { ...post({ summary }), method: 'PUT' }));
    mutation.current++;
    if (mounted.current) setWorks(current => current.map(entry => entry.id === id ? work : entry));
  };
  const deleteWork = async (id: string) => {
    await api(`/api/works/${encodeURIComponent(id)}`, { method: 'DELETE' });
    mutation.current++;
    if (mounted.current) setWorks(current => current.filter(work => work.id !== id));
  };
  const editorialTask = async (id: string, kind: 'comparison' | 'revision' | 'instagram', cancel = false) => {
    const key = `${kind}:${id}`;
    if (editorialRequests.current.has(key)) return;
    if (!ready && !cancel) { setError('Aguarde a confirmação do modo do servidor.'); return; }
    editorialRequests.current.add(key);
    try {
      const request = post({});
      const work = parseWork(await api(`/api/works/${encodeURIComponent(id)}/${kind}${cancel ? '/cancel' : ''}`, { ...request, headers: { ...request.headers, 'X-Revise-Executor': mode } }));
      mutation.current++;
      if (mounted.current) { setWorks(current => current.map(w => w.id === id ? work : w)); setError(''); }
    } catch (failure) { if (mounted.current) setError(failure instanceof Error ? failure.message : 'Não foi possível atualizar a tarefa editorial.'); }
    finally { editorialRequests.current.delete(key); }
  };
  const planBatch = (id: string, level: BatchLevel): Promise<BatchPlan> => api(`/api/batches/${encodeURIComponent(id)}/plan`, post({ level }));
  const controlBatch = async (id: string, action: 'start' | 'resume' | 'pause' | 'cancel', input: unknown) => {
    const request = post(input);
    const batch = parseBatch(await api(`/api/batches/${encodeURIComponent(id)}/${action}`, { ...request, headers: { ...request.headers, 'X-Revise-Executor': mode } }));
    mutation.current++;
    if (mounted.current) setBatches(current => current.map(item => item.id === id ? batch : item));
  };
  return {
    works, batches, batchesLoaded, batchError, planBatch, controlBatch, submit, importBatch, cancel, saveEditorialSummary, deleteWork, error, submitting: submitting || !ready, mode,
    compare: (id: string) => editorialTask(id, 'comparison'),
    cancelComparison: (id: string) => editorialTask(id, 'comparison', true),
    revise: (id: string) => editorialTask(id, 'revision'),
    cancelRevision: (id: string) => editorialTask(id, 'revision', true),
    generateInstagram: (id: string) => editorialTask(id, 'instagram'),
    cancelInstagram: (id: string) => editorialTask(id, 'instagram', true),
  };
}
