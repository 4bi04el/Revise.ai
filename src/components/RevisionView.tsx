import { useRef, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import type { EditorialSettings } from '../../shared/editorial';
import type { EditorialRecord, RevisionTask } from '../../shared/revision';
import { ArticlePanel } from './ArticlePanel';

const labels = { not_started: 'Não iniciada', queued: 'Aguardando', processing: 'Processando', success: 'Concluída', error: 'Falhou', cancelled: 'Cancelada' } as const;
const recordLabels = [
  ['changes', 'Principais alterações'], ['fromA', 'Elementos aproveitados da Versão A'],
  ['fromB', 'Elementos aproveitados da Versão B'], ['appliedRecommendations', 'Recomendações aplicadas'],
  ['factCheckPending', 'Pendências de verificação factual'],
] as const;
function EditorialRecordView({ record }: { record: EditorialRecord }) {
  return <details className="revision-record"><summary>Registro editorial</summary>
    {recordLabels.map(([key, label]) => <section key={key}><h3>{label}</h3>{record[key].length ? <ul>{record[key].map((text, index) => <li key={index}>{text}</li>)}</ul> : <p>Nenhum item registrado.</p>}</section>)}
    <section><h3>Recomendações rejeitadas e justificativas</h3>{record.rejectedRecommendations.length ? <ul>{record.rejectedRecommendations.map((item, index) => <li key={index}><p>{item.recommendation}</p><p>Justificativa: {item.reason}</p></li>)}</ul> : <p>Nenhuma recomendação rejeitada.</p>}</section>
  </details>;
}

export function RevisionView({ revision = { state: 'not_started' }, comparisonComplete, mode, editorial, onStart, onCancel }: {
  revision?: RevisionTask; comparisonComplete: boolean; mode: 'codex' | 'simulated';
  editorial?: EditorialSettings;
  onStart?: () => Promise<void>; onCancel?: () => Promise<void>;
}) {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const running = ['queued','processing'].includes(revision.state);
  const action = async (callback?: () => Promise<void>) => {
    if (pending.current || !callback) return;
    pending.current = true; setBusy(true);
    try { await callback(); } finally { pending.current = false; setBusy(false); }
  };
  return <>
    <section className="analysis-controls revision-controls" aria-label="Revisão editorial">
      <div><h2>Versão C — Revisada</h2>
        <p>{(revision.mode ?? mode) === 'codex' ? 'Nova redação independente pelo Codex CLI, utilizando a franquia da conta. Sem verificação externa de fontes.' : 'Modo simulado: texto e registro de teste, sem revisão por IA ou consumo de franquia.'}</p>
        <p role="status" aria-live="polite">Revisão: {labels[revision.state]}{running && <> <LoaderCircle size={14} className="spinner" aria-hidden="true"/></>}</p>
        {revision.state === 'not_started' && <p id="revision-prerequisite">{comparisonComplete ? 'Solicite uma nova redação a partir do briefing, de A/B e da análise crítica. Os originais serão preservados.' : 'Conclua a comparação crítica em Análise crítica antes de gerar a versão revisada.'}</p>}
        {running && <p>A revisão continua no servidor ao navegar ou fechar a página.</p>}
        {revision.error && <p role={revision.state === 'error' ? 'alert' : undefined} className="field-error analysis-error">{revision.error}</p>}
      </div>
      {revision.state === 'not_started' && <button className="primary-button" disabled={!comparisonComplete || busy || !onStart} aria-describedby="revision-prerequisite" onClick={() => void action(onStart)}>Gerar versão revisada</button>}
      {running && <button className="secondary-button" disabled={busy || !onCancel} onClick={() => void action(onCancel)}>Cancelar revisão</button>}
    </section>
    {revision.state === 'success' && revision.result && <div className="revision-document">
      <ArticlePanel version={revision.result.article} hidden={false} demo={false} editorial={editorial}/>
      <EditorialRecordView record={revision.result.editorialRecord}/>
    </div>}
  </>;
}
