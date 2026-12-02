import { RadarDraft } from './components/RadarDraft';
import { Radar } from './pages/Radar';
import { useEffect, useRef, useState } from 'react';
import { Header, type Area } from './components/Header';
import { Home } from './pages/Home';
import { ImportBatch } from './pages/ImportBatch';
import { BatchList, BatchView } from './pages/BatchView';
import { Results } from './pages/Results';
import { Works, WorkProgress } from './pages/Works';
import { Toast } from './components/Toast';
import { EditorialSummaryForm } from './components/EditorialSummaryForm';
import { useTheme } from './lib/theme';
import { previewBatch, useWorks } from './lib/useWorks';
import type { WritingSettings } from '../shared/contracts';
import type { BatchImport } from '../shared/batch';
import { activeBatchStates } from '../shared/batch-queue';

export default function App() {
  const { theme, setTheme } = useTheme();
  const { works, batches, batchesLoaded, batchError, planBatch, controlBatch, submit, importBatch, cancel, compare, cancelComparison, revise, cancelRevision, generateInstagram, cancelInstagram, saveEditorialSummary, deleteWork, error, submitting, mode } = useWorks();
  const [area, setArea] = useState<Area>('new');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message?: string; batchId?: string } | null>(null);
  const main = useRef<HTMLElement>(null);
  const firstRender = useRef(true);
  const work = works.find(entry => entry.id === selectedId);
  const batch = batches.find(entry => entry.id === selectedBatchId);
  const editorialSummary = work && <EditorialSummaryForm key={work.id} summary={work.editorialSummary} onSave={summary => saveEditorialSummary(work.id, summary)}/>;

  const showingResults = work?.state === 'success';

  useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return; }
    main.current?.focus();
    window.scrollTo({ top: 0 });
  }, [area, selectedId, selectedBatchId, showingResults]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(timer);
  }, [toast]);

  const navigate = (next: Area) => { setArea(next); setSelectedId(null); setSelectedBatchId(null); };
  const openBatch = (id: string) => { setArea('import'); setSelectedId(null); setSelectedBatchId(id); };
  const request = async (settings: WritingSettings) => {
    const id = await submit(settings);
    if (id) { setToast({}); navigate('works'); }
  };
  const confirmBatch = async (input: BatchImport) => {
    const batch = await importBatch(input);
    if (batch) {
      setToast({ message: `${batch.count} ${batch.count === 1 ? 'trabalho criado' : 'trabalhos criados'} em Aguardando.`, batchId: batch.id });
      navigate('works');
    }
  };

  return <>
    <a className="skip-link" href="#main">Pular para o conteúdo</a>
    <Header theme={theme} setTheme={setTheme} area={area} onNavigate={navigate}/>
    <main id="main" tabIndex={-1} ref={main}>
      {error && <p role="alert" className="global-error">{error}</p>}
      <div hidden={area !== 'new'}><Home onSubmit={request} busy={submitting} mode={mode}/></div>
      {area === 'radar' && <Radar onOpenWork={id=>{setArea('works');setSelectedId(id);}}/>}
      {area === 'import' && (batch
        ? <BatchView key={batch.id} batch={batch} works={works} mode={mode} onBack={() => setSelectedBatchId(null)} onOpenWork={id => { setArea('works'); setSelectedId(id); }} onPlan={planBatch} onControl={controlBatch} loadError={batchError}/>
        : <ImportBatch onImport={confirmBatch} onPreview={previewBatch}>
            {selectedBatchId && batchesLoaded && !batchError && <p role="alert" className="editorial-error">O lote selecionado não foi encontrado na lista atual.</p>}
            <BatchList batches={batches} onOpen={setSelectedBatchId} loaded={batchesLoaded} error={batchError}/>
          </ImportBatch>)}
      {area === 'works' && (work ? (
        work.state === 'draft' ? <RadarDraft key={work.id} work={work} mode={mode}/> : work.state === 'success'
          ? <Results key={work.id} work={{ ...work, state: 'success' }} onCompare={() => compare(work.id)} onCancelComparison={() => cancelComparison(work.id)} onRevise={() => revise(work.id)} onCancelRevision={() => cancelRevision(work.id)} onGenerateInstagram={() => generateInstagram(work.id)} onCancelInstagram={() => cancelInstagram(work.id)} comparisonMode={mode} onBack={() => setSelectedId(null)} editorialSummary={editorialSummary}/>
          : <WorkProgress work={work} onCancel={cancel} onBack={() => setSelectedId(null)} editorialSummary={editorialSummary} onOpenBatch={openBatch}/>
      ) : <Works works={works} onOpen={setSelectedId} onNew={() => navigate('new')} onDelete={deleteWork} onOpenBatch={openBatch} activeBatchIds={batches.filter(batch => activeBatchStates.includes(batch.state)).map(batch => batch.id)}/>)}
    </main>
    {toast && <Toast message={toast.message} onDismiss={() => setToast(null)} onOpenBatch={toast.batchId ? () => { openBatch(toast.batchId!); setToast(null); } : undefined}/>}
    <footer className="site-footer"><span className="footer-brand">Revise.ai</span><span>Um espaço para pensar com palavras.</span><span>Feito para escrever com calma.</span></footer>
  </>;
}
