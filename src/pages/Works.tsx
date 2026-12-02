import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, BookOpen, Trash2 } from 'lucide-react';
import type { WorkEntry } from '../../shared/contracts';
import { blogLabel, wordRange } from '../../shared/editorial';
import { workHasActiveTask } from '../../shared/subject';
import { DeleteWorkDialog } from '../components/DeleteWorkDialog';
import { WorkStatus, workDescription } from '../components/WorkStatus';
import { Results } from './Results';

interface WorksProps {
  works: WorkEntry[];
  onOpen: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => Promise<void>;
  activeBatchIds?: string[];
  onOpenBatch?: (id: string) => void;
}
export function Works({ works, onOpen, onNew, onDelete, onOpenBatch, activeBatchIds = [] }: WorksProps) {
  const [target, setTarget] = useState<WorkEntry>();
  const [feedback, setFeedback] = useState('');
  const trigger = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const restoreFocus = useRef<'trigger' | 'heading' | undefined>(undefined);
  useEffect(() => {
    if (target || !restoreFocus.current) return;
    const previous = restoreFocus.current === 'trigger' ? trigger.current : null;
    (previous?.isConnected ? previous : heading.current)?.focus();
    restoreFocus.current = undefined;
  }, [target]);
  const close = (focus: 'trigger' | 'heading') => {
    restoreFocus.current = focus;
    setTarget(undefined);
  };
  const current = works.find(work => work.id === target?.id);
  return <section className="works-container" aria-labelledby="works-title">
    <div className="works-heading"><h1 id="works-title" ref={heading} tabIndex={-1}>Seus trabalhos</h1><span>{works.length} {works.length === 1 ? 'trabalho salvo' : 'trabalhos salvos'}</span></div>
    <p className="session-note">Histórico local persistente · O processamento continua no servidor ao navegar ou fechar o navegador.</p>
    <p className="work-delete-feedback" role="status">{feedback}</p>
    {works.length ? <ul className="work-list">{works.map(work => <li key={work.id}>
      <button className="work-open" onClick={() => onOpen(work.id)} aria-label={`Abrir trabalho: ${work.settings.subject}`}>
        <div className="work-summary"><span className="eyebrow">{work.batchId ? `Lote ${work.batchId.slice(0, 8)}` : work.mode === 'codex' ? 'CODEX CLI' : 'SIMULAÇÃO · SEM IA'}</span><h2>{work.settings.subject}</h2>{work.settings.blogSubtitle && <p className="batch-original-text">{work.settings.blogSubtitle}</p>}<p>{[work.settings.tone, work.settings.editorial ? blogLabel(work.settings.editorial) : work.settings.depth].filter(Boolean).join(' · ')}</p><p><time dateTime={work.createdAt}>{new Date(work.createdAt).toLocaleString('pt-BR')}</time></p><p>{workDescription(work)}</p></div>
        <div className="work-access"><WorkStatus state={work.state}/><span>{work.versions.length ? `Ver versões salvas (${work.versions.length}/2)` : 'Acompanhar trabalho'} <ArrowRight size={16}/></span></div>
      </button>
      <button type="button" className="work-delete" aria-label={`Excluir trabalho: ${work.settings.subject}`} title="Excluir trabalho" onClick={event => {
        trigger.current = event.currentTarget;
        setFeedback('');
        setTarget(work);
      }}><Trash2 size={16} aria-hidden="true"/></button>
      {work.batchId && onOpenBatch && <button className="work-batch-link" type="button" aria-label={`Gerenciar lote do trabalho: ${work.settings.subject}`} onClick={() => onOpenBatch(work.batchId!)}>Gerenciar lote <ArrowRight size={15} aria-hidden="true"/></button>}
    </li>)}</ul> : <div className="empty-state"><BookOpen size={25} strokeWidth={1.3}/><div><h2>Sua primeira página está por vir.</h2><p>Crie uma solicitação em Nova escrita para acompanhar o trabalho aqui.</p><button className="secondary-button" onClick={onNew}>Nova escrita <ArrowRight size={16}/></button></div></div>}
    {target && <DeleteWorkDialog title={target.settings.subject} active={!!current && (workHasActiveTask(current) || !!current.batchId && activeBatchIds.includes(current.batchId))} onCancel={() => close('trigger')} onDelete={async () => {
      await onDelete(target.id);
      setFeedback('Trabalho excluído.');
      close('heading');
    }}/>}
  </section>;
}

export function WorkProgress({ work, onBack, onCancel, editorialSummary, onOpenBatch }: { work: WorkEntry; onBack: () => void; onCancel: (id: string) => Promise<void>; editorialSummary?: ReactNode; onOpenBatch?: (id: string) => void }) {
  const { subject, blogSubtitle, editorial, tone, customTone, formality, audience, context } = work.settings;
  return <section className="works-container" aria-labelledby="progress-title">
    <button className="back-button" onClick={onBack}><ArrowLeft size={16}/> Voltar a Seus trabalhos</button>
    <div className="work-progress"><span className="eyebrow">{work.batchId ? `Lote ${work.batchId}` : work.mode === 'codex' ? 'CODEX CLI' : 'SIMULAÇÃO · SEM IA'}</span><h1 id="progress-title" className={blogSubtitle ? 'batch-original-text' : undefined}>{subject}</h1>
      {blogSubtitle && <p className="batch-original-text">{blogSubtitle}</p>}
      <div role="status" aria-live="polite"><WorkStatus state={work.state}/><p>{workDescription(work)}</p></div>
      {work.batchId && onOpenBatch && <button type="button" className="secondary-button" onClick={() => onOpenBatch(work.batchId!)}>Gerenciar lote <ArrowRight size={15} aria-hidden="true"/></button>}
      {work.state === 'waiting' ? <dl className="batch-work-settings">
        {editorial && <div><dt>Formato e extensão</dt><dd>{blogLabel(editorial)} · {wordRange(editorial)}</dd></div>}
        <div><dt>Tom de voz</dt><dd>{tone === 'Personalizado' ? customTone : tone}</dd></div>
        <div><dt>Formalidade</dt><dd>{formality}</dd></div>
        {audience && <div><dt>Público-alvo</dt><dd>{audience}</dd></div>}
        {context && <div><dt>Instruções adicionais</dt><dd>{context}</dd></div>}
      </dl> : <p className="session-note">{work.mode === 'codex' ? 'Execuções independentes do Codex CLI, sem pesquisa ou comparação crítica.' : 'Executor simulado: nenhuma IA está sendo executada.'}</p>}
      {['queued','processing'].includes(work.state) && <button className="secondary-button" onClick={() => void onCancel(work.id)}>Cancelar processamento</button>}
      {editorialSummary}
    </div>
    <Results key={work.id} work={{ ...work, state: 'processing' }} onBack={onBack}/>
  </section>;
}
