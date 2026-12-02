import { useRef, useState } from 'react';
import { LoaderCircle, Copy, Download, Code2, BookOpen } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import rehypeSanitize from 'rehype-sanitize';
import type { CriticalAnalysis } from '../../shared/critical';
import { exportCriticalMarkdown } from '../lib/export';

export const analysisLabels = { not_started: 'Não iniciada', queued: 'Aguardando', processing: 'Processando', success: 'Concluída', error: 'Falhou', cancelled: 'Cancelada' } as const;

export function ComparisonControls({ analysis = { state: 'not_started' }, mode, onStart, onCancel }: {
  analysis?: CriticalAnalysis;
  mode: 'codex' | 'simulated';
  onStart?: () => Promise<void>;
  onCancel?: () => Promise<void>;
}) {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const running = analysis.state === 'queued' || analysis.state === 'processing';
  const action = async (callback?: () => Promise<void>) => {
    if (pending.current || !callback) return;
    pending.current = true; setBusy(true);
    try { await callback(); } finally { pending.current = false; setBusy(false); }
  };
  return <section className="analysis-controls" aria-label="Comparação das versões">
    <div><h2>Análise crítica</h2><p>{(analysis.mode ?? mode) === 'codex' ? 'Uma execução independente do Codex CLI. Utiliza a franquia da conta, sem pesquisa externa.' : 'Modo simulado: relatório de teste, sem análise por IA ou consumo de franquia.'}</p>
      <p role="status" aria-live="polite">Comparação: {analysisLabels[analysis.state]}{running && <> <LoaderCircle size={14} className="spinner" aria-hidden="true"/></>}</p>
      {analysis.error && <p role={analysis.state === 'error' ? 'alert' : undefined} className="field-error analysis-error">{analysis.error}</p>}
    </div>
    {analysis.state === 'not_started' && <button className="primary-button" disabled={busy || !onStart} onClick={() => void action(onStart)}>Comparar versões</button>}
    {running && <button className="secondary-button" disabled={busy || !onCancel} onClick={() => void action(onCancel)}>Cancelar comparação</button>}
  </section>;
}

export function CriticalReport({ markdown }: { markdown: string }) {
  const [source, setSource] = useState(false);
  const [feedback, setFeedback] = useState('');
  return <div className="critical-report article-panel">
    <div className="article-toolbar critical-toolbar"><span className="version-label">ANÁLISE CRÍTICA</span><div className="article-actions">
      <button aria-label={source ? 'Ler análise crítica' : 'Ver Markdown original da análise'} aria-pressed={source} onClick={() => setSource(!source)}>{source ? <BookOpen size={17}/> : <Code2 size={17}/>}</button>
      <button aria-label="Copiar análise crítica" onClick={async () => { try { await navigator.clipboard.writeText(markdown); setFeedback('Análise copiada.'); } catch { setFeedback('Não foi possível copiar. Use o Markdown original para selecionar o relatório.'); } }}><Copy size={17}/></button>
      <button aria-label="Exportar análise crítica em Markdown" onClick={() => { try { exportCriticalMarkdown(markdown); setFeedback('Relatório Markdown exportado.'); } catch { setFeedback('Não foi possível exportar o relatório. Tente novamente.'); } }}><Download size={17}/></button>
    </div></div>
    <div role="status" className="article-feedback">{feedback}</div>
    <div className="article-content">{source ? <pre aria-label="Markdown original da análise">{markdown}</pre> : <ReactMarkdown rehypePlugins={[rehypeSanitize]} components={{ img: () => null }}>{markdown}</ReactMarkdown>}</div>
  </div>;
}
