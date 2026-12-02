import { useState } from 'react';
import { parseEditorialSummary, summarySentenceLimit, type EditorialSummary } from '../../shared/subject';

const empty: EditorialSummary = ['', '', ''];

export function EditorialSummaryForm({ summary, onSave }: {
  summary?: EditorialSummary;
  onSave: (summary: EditorialSummary) => Promise<void>;
}) {
  const [draft, setDraft] = useState<EditorialSummary>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const lines = draft ?? summary ?? empty;

  return <details className="editorial-summary">
    <summary>Resumo editorial <span>· {summary ? 'Registrado' : 'Pendente'}</span></summary>
    <form onSubmit={async event => {
      event.preventDefault();
      if (busy || !draft) return;
      setFeedback('');
      setError('');
      try {
        const validated = parseEditorialSummary(lines);
        setBusy(true);
        await onSave(validated ?? empty);
        setDraft(undefined);
        setFeedback(validated ? 'Resumo editorial salvo.' : 'Resumo editorial marcado como pendente.');
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : 'Não foi possível salvar o resumo editorial.');
      } finally { setBusy(false); }
    }}>
      <p id="editorial-summary-help">Escreva três frases, uma por campo. Para voltar a Pendente, salve os três campos vazios.</p>
      {lines.map((line, index) => <label key={index} htmlFor={`editorial-summary-${index}`}>
        Frase {index + 1}
        <input id={`editorial-summary-${index}`} type="text" value={line} maxLength={summarySentenceLimit} disabled={busy} aria-describedby="editorial-summary-help" onChange={event => {
          const next: EditorialSummary = [...lines];
          next[index] = event.target.value;
          setDraft(next);
          setError('');
          setFeedback('');
        }}/>
      </label>)}
      {error && <p className="editorial-error" role="alert">{error}</p>}
      {feedback && <p role="status">{feedback}</p>}
      <button className="secondary-button" type="submit" disabled={busy || !draft}>{busy ? 'Salvando…' : 'Salvar resumo'}</button>
    </form>
  </details>;
}
