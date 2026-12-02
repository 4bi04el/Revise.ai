import { useEffect, useRef, useState } from 'react';

export function DeleteWorkDialog({ title, active, onCancel, onDelete }: {
  title: string;
  active: boolean;
  onCancel: () => void;
  onDelete: () => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    cancel.current?.focus();
    return () => modal.close();
  }, []);

  return <dialog ref={dialog} className="delete-work-dialog" aria-labelledby="delete-work-title" aria-describedby="delete-work-description" onCancel={event => {
    event.preventDefault();
    if (!pending.current) onCancel();
  }}>
    <h2 id="delete-work-title">Excluir trabalho?</h2>
    <div id="delete-work-description">
      <p><strong>{title}</strong></p>
      <p>A exclusão é definitiva e inclui as versões, a análise, a legenda e o arquivo editorial deste trabalho.</p>
      {active && <p>Cancele o processamento antes de excluir este trabalho.</p>}
    </div>
    {error && <p className="editorial-error" role="alert">{error}</p>}
    <div className="delete-work-actions">
      <button ref={cancel} type="button" className="secondary-button" disabled={busy} onClick={onCancel}>Cancelar</button>
      <button type="button" className="delete-confirm" disabled={busy || active} onClick={async () => {
        if (pending.current || active) return;
        pending.current = true;
        setBusy(true);
        setError('');
        try { await onDelete(); }
        catch (failure) { setError(failure instanceof Error ? failure.message : 'Não foi possível excluir o trabalho.'); }
        finally { pending.current = false; setBusy(false); }
      }}>{busy ? 'Excluindo…' : 'Excluir trabalho'}</button>
    </div>
  </dialog>;
}
