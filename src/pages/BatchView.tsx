import { useEffect, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import type { Batch } from '../../shared/batch';
import type { WorkEntry } from '../../shared/contracts';
import { batchLevels, batchProgress, batchStageLabels, type BatchLevel, type BatchPlan, type BatchState } from '../../shared/batch-queue';
import { BatchExportDialog } from '../components/BatchExportDialog';

const stateLabels: Record<BatchState, string> = {
  waiting: 'Aguardando', running: 'Processando', pausing: 'Pausa solicitada', paused: 'Pausado',
  cancelling: 'Cancelando', cancelled: 'Cancelado', interrupted: 'Interrompido', error: 'Falhou', success: 'Concluído',
};
type Action = 'start' | 'resume' | 'pause' | 'cancel';

function BatchConfirmation({ plan, mode, cancel, busy, error, onClose, onConfirm }: {
  plan?: BatchPlan; mode: 'codex' | 'simulated'; cancel: boolean; busy: boolean; error: string;
  onClose: () => void; onConfirm: (retry: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const [retry, setRetry] = useState(false);
  useEffect(() => {
    const element = dialog.current!;
    const previous = document.activeElement as HTMLElement;
    element.showModal(); close.current?.focus();
    return () => { element.close(); if (previous?.isConnected) previous.focus(); };
  }, []);
  return <dialog className="delete-work-dialog" ref={dialog} aria-labelledby="batch-confirm-title" onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <h2 id="batch-confirm-title">{cancel ? 'Cancelar lote?' : 'Confirmar processamento'}</h2>
    {cancel ? <p>A chamada atual será interrompida. Os resultados já concluídos ficarão salvos.</p> : plan && <>
      <p>{plan.workCount} {plan.workCount === 1 ? 'trabalho' : 'trabalhos'} · {batchLevels[plan.level].label}</p>
      <p>Máximo planejado de {plan.maxCalls} chamadas restantes.</p>
      <p>{mode === 'codex' ? 'As chamadas usam a franquia da sua conta Codex.' : 'Executor simulado · conteúdo de teste.'}</p>
      {!!plan.uncertainSteps.length && <label className="batch-retry-decision"><input type="checkbox" checked={retry} onChange={event => setRetry(event.target.checked)}/>Autorizo uma nova tentativa para {plan.uncertainSteps.length} etapa(s) com resultado incerto, que pode consumir franquia novamente.</label>}
    </>}
    {error && <p role="alert" className="editorial-error">{error}</p>}
    <div className="delete-work-actions">
      <button ref={close} className="secondary-button" disabled={busy} onClick={onClose}>Voltar</button>
      <button className={cancel ? 'delete-confirm' : 'primary-button'} disabled={busy || (!!plan?.uncertainSteps.length && !retry)} onClick={() => onConfirm(retry)}>{busy ? 'Aguarde…' : cancel ? 'Cancelar lote' : 'Confirmar início'}</button>
    </div>
  </dialog>;
}

export function BatchList({ batches, onOpen, loaded = true, error = '' }: { batches: Batch[]; onOpen: (id: string) => void; loaded?: boolean; error?: string }) {
  return <section className="batch-list-section" aria-label="Lotes importados">
    <h2>Lotes importados</h2>
    {error && <p role="alert" className="editorial-error">{error}</p>}
    {!loaded && !error && <p role="status">Carregando lotes…</p>}
    {!batches.length && loaded && !error && <p className="session-note">Os lotes criados ficam disponíveis aqui.</p>}
    {!!batches.length && <ul className="batch-list">
      {batches.map(batch => <li key={batch.id}><button className="secondary-button" onClick={() => onOpen(batch.id)} aria-label={`Gerenciar lote: ${batch.filename}`}>
        <span>{batch.filename}</span><span>{batch.count} trabalhos · {stateLabels[batch.state]}</span>
      </button></li>)}
    </ul>}
  </section>;
}

export function BatchView({ batch, works, mode, onBack, onOpenWork, onPlan, onControl, loadError = '' }: {
  batch: Batch; works: WorkEntry[]; mode: 'codex' | 'simulated';
  onBack: () => void; onOpenWork: (id: string) => void;
  onPlan: (id: string, level: BatchLevel) => Promise<BatchPlan>;
  onControl: (id: string, action: Action, data: unknown) => Promise<void>;
  loadError?: string;
}) {
  const [level, setLevel] = useState<BatchLevel>(batch.queue?.level ?? 'ab');
  const [plan, setPlan] = useState<BatchPlan>();
  const [cancelDialog, setCancelDialog] = useState(false);
  const [exportDialog, setExportDialog] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const chosen = batch.queue?.level ?? level;
  const byId = new Map(works.map(work => [work.id, work]));
  const visibleIds = batch.workIds.filter(id => byId.has(id));
  const updating = visibleIds.length !== batch.count;
  const unavailable = busy || updating || !!loadError;
  const progress = batchProgress(visibleIds, works, chosen);
  const current = batch.queue?.current;
  const perform = async (action: () => Promise<void>) => {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError('');
    try { await action(); } catch (failure) { setError(failure instanceof Error ? failure.message : 'Não foi possível atualizar o lote.'); }
    finally { pending.current = false; setBusy(false); }
  };
  return <section className="works-container batch-management" aria-labelledby="batch-title">
    <button className="back-button" onClick={onBack}><ArrowLeft size={16}/>Voltar aos lotes</button>
    <h1 id="batch-title">{batch.filename}</h1>
    <p className="session-note">{batch.id} · <time dateTime={batch.importedAt}>{new Date(batch.importedAt).toLocaleString('pt-BR')}</time></p>
    <div className="writing-form">
      <p role="status">Lote: {stateLabels[batch.state]}{updating && ' · Atualizando trabalhos…'}</p>
      {loadError && <p role="alert" className="editorial-error">{loadError}</p>}
      <div className="batch-management-level">
        <label htmlFor="batch-level">Nível de processamento</label>
        <select id="batch-level" value={chosen} disabled={!!batch.queue || busy} onChange={event => setLevel(event.target.value as BatchLevel)}>
          {Object.entries(batchLevels).map(([value, item]) => <option key={value} value={value}>{item.label}</option>)}
        </select>
      </div>
      <dl className="batch-metrics">
        <div><dt>Trabalhos</dt><dd>{batch.count}</dd></div>
        <div><dt>Concluídos</dt><dd>{progress.done}</dd></div>
        <div><dt>Pendentes</dt><dd>{progress.pending}</dd></div>
        <div><dt>Com erro</dt><dd>{progress.errors}</dd></div>
      </dl>
      <p>{progress.completed.length} de {progress.total} etapas concluídas.</p>
      <p>Máximo de {progress.missing.length} chamadas restantes no nível escolhido.</p>
      <progress aria-label="Etapas concluídas" value={progress.completed.length} max={Math.max(1, progress.total)}/>
      {current && <p>Em execução · {byId.get(current.workId)?.settings.subject ?? current.workId} · {batchStageLabels[current.stage]}</p>}
      {batch.queue?.error && <p role={batch.state === 'error' ? 'alert' : undefined} className="editorial-error">{batch.queue.error}</p>}
      {error && !plan && !cancelDialog && <p role="alert" className="editorial-error">{error}</p>}
      <div className="batch-controls">
        <button className="secondary-button" disabled={unavailable} onClick={() => setExportDialog(true)}>Exportar lote</button>
        {(batch.state === 'waiting' || ['paused', 'cancelled', 'error', 'interrupted'].includes(batch.state)) && <button className="primary-button" disabled={unavailable} onClick={() => void perform(async () => setPlan(await onPlan(batch.id, chosen)))}>{batch.state === 'waiting' ? 'Iniciar lote' : 'Retomar'}</button>}
        {batch.state === 'running' && <button className="secondary-button" disabled={unavailable} onClick={() => void perform(() => onControl(batch.id, 'pause', {}))}>Pausar</button>}
        {batch.queue && batch.state !== 'success' && batch.state !== 'cancelled' && batch.state !== 'cancelling' && <button className="secondary-button" disabled={unavailable} onClick={() => { setError(''); setCancelDialog(true); }}>Cancelar lote</button>}
      </div>
      {batch.state === 'pausing' && <p className="session-note">A chamada atual termina antes da pausa.</p>}
      <ul className="batch-work-list">{visibleIds.map(id => {
        const work = byId.get(id)!;
        const count = progress.completed.filter(step => step.workId === id).length;
        return <li key={id}><button className="secondary-button" onClick={() => onOpenWork(id)}>{work.settings.subject}<span>{count} de {batchLevels[chosen].stages.length} etapas</span></button></li>;
      })}</ul>
    </div>
    {exportDialog && <BatchExportDialog batch={batch} onClose={() => setExportDialog(false)}/>}
    {(plan || cancelDialog) && <BatchConfirmation plan={plan} mode={mode} cancel={cancelDialog} busy={busy} error={error} onClose={() => { setPlan(undefined); setCancelDialog(false); setError(''); }} onConfirm={retry => void perform(async () => {
      if (cancelDialog) await onControl(batch.id, 'cancel', { confirmed: true });
      else if (plan) await onControl(batch.id, batch.state === 'waiting' ? 'start' : 'resume', { level: plan.level, planId: plan.id, confirmed: true, retryUncertain: retry });
      setPlan(undefined); setCancelDialog(false);
    })}/>}
  </section>;
}
