import { X } from 'lucide-react';

export function Toast({ message = 'Solicitação recebida. Acompanhe em Seus trabalhos.', onDismiss, onOpenBatch }: { message?: string; onDismiss: () => void; onOpenBatch?: () => void }) {
  return <div className="toast"><p role="status">{message}</p>{onOpenBatch && <button className="toast-open-batch" onClick={onOpenBatch}>Abrir lote</button>}<button onClick={onDismiss} aria-label="Fechar notificação"><X size={16}/></button></div>;
}
