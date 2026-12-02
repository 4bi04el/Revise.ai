import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export function RadarConfirmDialog({ children, busy, onCancel }: {
  children: ReactNode; busy: boolean; onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const modal = dialog.current!;
    modal.showModal();
    cancel.current?.focus();
    return () => { modal.close(); if (previous?.isConnected) previous.focus(); };
  }, []);
  return createPortal(<dialog ref={dialog} className="radar-confirm" aria-labelledby="radar-confirm-title" aria-describedby="radar-confirm-description" onCancel={event => {
    event.preventDefault(); if (!busy) onCancel();
  }}>
    {children}
    <button ref={cancel} type="button" className="secondary-button" disabled={busy} onClick={onCancel}>Cancelar</button>
  </dialog>, document.body);
}
