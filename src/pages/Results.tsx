import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ArrowLeft, Columns2 } from 'lucide-react';
import type { WritingWork } from '../../shared/contracts';
import { blogLabel } from '../../shared/editorial';
import { ArticlePanel } from '../components/ArticlePanel';
import { ComparisonControls, CriticalReport } from '../components/CriticalAnalysis';
import { RevisionView } from '../components/RevisionView';
import { InstagramView } from '../components/InstagramView';

interface ResultsProps {
  work: WritingWork;
  onBack: () => void;
  onCompare?: () => Promise<void>;
  onCancelComparison?: () => Promise<void>;
  onRevise?: () => Promise<void>;
  onCancelRevision?: () => Promise<void>;
  onGenerateInstagram?: () => Promise<void>;
  onCancelInstagram?: () => Promise<void>;
  comparisonMode?: 'codex' | 'simulated';
  editorialSummary?: ReactNode;
}
const mobileQuery = '(max-width: 760px)';
function navigateTabs(event: KeyboardEvent<HTMLButtonElement>, ids: string[], active: string, select: (id: string) => void) {
  if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
  event.preventDefault();
  const index = ids.indexOf(active);
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? ids.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : ids.length - 1)) % ids.length;
  select(ids[next]); document.getElementById(`tab-${ids[next]}`)?.focus();
}
export function Results({ work, onBack, onCompare, onCancelComparison, onRevise, onCancelRevision, onGenerateInstagram, onCancelInstagram, comparisonMode, editorialSummary }: ResultsProps) {
  const [area, setArea] = useState(work.revision?.state === 'success' ? 'revision' : 'versions');
  const previousRevision = useRef(work.revision?.state);
  const [version, setVersion] = useState(work.versions[0]?.id ?? 'a');
  const [mobile, setMobile] = useState(() => window.matchMedia(mobileQuery).matches);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const media = window.matchMedia(mobileQuery);
    const change = () => setMobile(media.matches);
    change(); media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  useEffect(() => {
    if (work.revision?.state === 'success' && previousRevision.current !== 'success') {
      setArea('revision'); document.getElementById('tab-revision')?.focus();
    }
    previousRevision.current = work.revision?.state;
  }, [work.revision?.state]);
  const canCompare = work.state === 'success' && work.mode !== 'demo' && work.versions.length === 2;
  const hasAnalysis = canCompare || !!work.comparison;
  const hasInstagram = work.mode !== 'demo';
  const hasTabs = hasAnalysis || hasInstagram;
  const mobileTabs = mobile && work.versions.length > 1;
  const areas = [{ id: 'versions', label: 'Versões' }];
  if (hasAnalysis) areas.push({ id: 'analysis', label: 'Análise crítica' });
  if (canCompare) areas.push({ id: 'revision', label: 'Versão revisada' });
  if (hasInstagram) areas.push({ id: 'instagram', label: 'Instagram' });
  const mode = comparisonMode ?? (work.mode === 'codex' ? 'codex' : 'simulated');
  const { editorial, depth, tone, formality } = work.settings;
  const preferences = [tone, formality, editorial ? blogLabel(editorial) : depth, 'Português brasileiro'].filter(Boolean).join(' · ');

  return <section aria-label="Resultados do trabalho" className={`results-container ${wide ? 'wide' : ''}`}>
    {work.versions.length > 0 && <>
    <button className="back-button" onClick={onBack}><ArrowLeft size={16}/> Voltar a Seus trabalhos</button>
    <div className="results-heading"><div><span className="eyebrow">DUAS PERSPECTIVAS, UMA IDEIA</span><h1>{work.settings.subject}</h1><p>{preferences}</p></div><button className="secondary-button width-control" aria-pressed={wide} onClick={() => setWide(!wide)}><Columns2 size={17}/>{wide ? 'Leitura confortável' : 'Ampliar leitura'}</button></div>
    <div className="demo-banner"><span className="status-dot"/><p>{work.mode === 'demo' ? <><strong>Demonstração da interface.</strong> Estes textos e a comparação são exemplos fixos. Nenhum conteúdo foi gerado por IA.</> : work.mode === 'simulated' ? 'Modo simulado: conteúdo de teste, sem chamadas de IA ou consumo de franquia.' : 'Versões geradas em execuções independentes do Codex CLI. Não houve pesquisa nem verificação externa de fontes.'}</p></div>
    </>}
    {editorialSummary}
    {hasTabs && <div className="version-tabs results-tabs" role="tablist" aria-label="Áreas dos resultados">
      {areas.map(tab => <button key={tab.id} id={`tab-${tab.id}`} role="tab" aria-selected={area === tab.id} aria-controls={`panel-${tab.id}`} tabIndex={area === tab.id ? 0 : -1} onKeyDown={event => navigateTabs(event, areas.map(item => item.id), area, setArea)} onClick={() => setArea(tab.id)}>{tab.label}</button>)}
    </div>}
    <section id="panel-versions" role={hasTabs ? 'tabpanel' : undefined} aria-labelledby={hasTabs ? 'tab-versions' : undefined} hidden={area !== 'versions'} className="results-area">
      {mobileTabs && <div className="version-tabs mobile-version-tabs" role="tablist" aria-label="Versões no celular">
        {work.versions.map(item => <button key={item.id} id={`tab-${item.id}`} role="tab" aria-selected={version === item.id} aria-controls={`panel-${item.id}`} tabIndex={version === item.id ? 0 : -1} onKeyDown={event => navigateTabs(event, work.versions.map(v => v.id), version, id => setVersion(id as 'a' | 'b'))} onClick={() => setVersion(item.id)}>Versão {item.id.toUpperCase()}</button>)}
      </div>}
      <div className="article-grid">{work.versions.map(item => <ArticlePanel key={`${work.id}-${item.id}`} version={item} editorial={editorial} demo={work.mode === 'demo'} tabbed={mobileTabs} hidden={mobileTabs && version !== item.id}/>)}</div>
      {work.versions.length === 0 && <p className="session-note">As versões ficam disponíveis aqui quando forem concluídas.</p>}
    </section>
    {hasAnalysis && <section id="panel-analysis" role="tabpanel" aria-labelledby="tab-analysis" hidden={area !== 'analysis'} className="analysis-panel results-area">
      {canCompare && <>
        <ComparisonControls analysis={work.analysis} mode={mode} onStart={onCompare} onCancel={onCancelComparison}/>
        {work.analysis?.state === 'success' && work.analysis.report ? <CriticalReport markdown={work.analysis.report}/> : <p className="session-note">{!work.analysis || work.analysis.state === 'not_started' ? 'Use Comparar versões para solicitar a análise. Ela não é iniciada automaticamente.' : ['queued','processing'].includes(work.analysis.state) ? 'A comparação continua no servidor. Você pode navegar e voltar depois.' : 'Nenhum relatório completo foi salvo. As versões A e B continuam disponíveis em Versões.'}</p>}
      </>}
      {work.comparison && <section className="comparison"><span className="eyebrow">LEITURA CRÍTICA · DEMONSTRAÇÃO</span><h2>O que muda entre os olhares?</h2><p>{work.comparison.introduction}</p><div className="comparison-grid">{work.comparison.points.map(point => <div key={point.label}><h3>{point.label}</h3><p><strong>A</strong>{point.a}</p><p><strong>B</strong>{point.b}</p></div>)}</div></section>}
    </section>}
    {canCompare && <section id="panel-revision" role="tabpanel" aria-labelledby="tab-revision" hidden={area !== 'revision'} className="results-area">
      <RevisionView revision={work.revision} comparisonComplete={work.analysis?.state === 'success'} mode={mode} editorial={editorial} onStart={onRevise} onCancel={onCancelRevision}/>
    </section>}
    {hasInstagram && <section id="panel-instagram" role="tabpanel" aria-labelledby="tab-instagram" hidden={area !== 'instagram'} className="results-area">
      <InstagramView task={work.instagram} revised={work.revision?.state === 'success'} mode={mode} onStart={onGenerateInstagram} onCancel={onCancelInstagram}/>
    </section>}
  </section>;
}
