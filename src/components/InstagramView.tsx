import { useRef, useState } from 'react';
import { Copy, Download, LoaderCircle } from 'lucide-react';
import type { InstagramTask } from '../../shared/instagram';
import { exportInstagramText } from '../lib/export';

const labels = { not_started: 'Não iniciada', queued: 'Aguardando', processing: 'Processando', success: 'Concluída', error: 'Falhou', cancelled: 'Cancelada' } as const;

export function InstagramView({ task, revised, mode, onStart, onCancel }: {
  task?: InstagramTask;
  revised: boolean;
  mode: 'codex' | 'simulated';
  onStart?: () => Promise<void>;
  onCancel?: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const pending = useRef(false);
  const state = task?.state ?? 'not_started';
  const running = state === 'queued' || state === 'processing';
  const retry = state === 'error' || state === 'cancelled';
  const content = task?.state === 'success' ? task.content : undefined;
  const run = async (action?: () => Promise<void>) => {
    if (!action || pending.current) return;
    pending.current = true;
    setBusy(true);
    try { await action(); } finally { pending.current = false; setBusy(false); }
  };
  return <>
    <section className="analysis-controls" aria-label="Legenda para Instagram">
      <div>
        <h2>Legenda para Instagram</h2>
        <p role="status">Legenda: {labels[state]}{running && <LoaderCircle size={14} className="spinner" aria-hidden="true"/>}</p>
        {!revised && <p>Conclua a revisão do artigo em Versão revisada para gerar a legenda.</p>}
        {revised && (task?.mode ?? mode) === 'simulated' && <p>Modo simulado · texto de exemplo.</p>}
        {revised && mode === 'codex' && (state === 'not_started' || retry) && <p>A geração pelo Codex CLI utiliza a franquia da conta.</p>}
        {running && <p>A geração continua no servidor ao mudar de aba.</p>}
        {task && 'error' in task && <p className="analysis-error" role={state === 'error' ? 'alert' : undefined}>{task.error}</p>}
      </div>
      {revised && (state === 'not_started' || retry) && <button className="primary-button" disabled={busy || !onStart} onClick={() => void run(onStart)}>{retry ? 'Tentar novamente' : 'Gerar legenda'}</button>}
      {running && <button className="secondary-button" disabled={busy || !onCancel} onClick={() => void run(onCancel)}>Cancelar legenda</button>}
    </section>
    {content && <section className="article-panel instagram-caption" aria-label="Texto da legenda">
      <div className="article-toolbar">
        <span className="version-label">{Array.from(content).length.toLocaleString('pt-BR')} caracteres</span>
        <div className="article-actions">
          <button title="Copiar legenda" aria-label="Copiar legenda" onClick={async () => {
            try { await navigator.clipboard.writeText(content); setFeedback('Legenda copiada.'); }
            catch { setFeedback('Não foi possível copiar a legenda.'); }
          }}><Copy size={17}/></button>
          <button title="Exportar TXT" aria-label="Exportar legenda em TXT" onClick={() => {
            try { exportInstagramText(content); setFeedback('Arquivo TXT exportado.'); }
            catch { setFeedback('Não foi possível exportar a legenda.'); }
          }}><Download size={17}/></button>
        </div>
      </div>
      <div className="article-feedback" role="status">{feedback}</div>
      <div className="article-content instagram-caption-text">{content}</div>
    </section>}
  </>;
}
