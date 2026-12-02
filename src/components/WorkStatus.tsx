import type { WorkEntry } from '../../shared/contracts';

const labels = { draft: 'Rascunho — aguarda confirmação', waiting: 'Aguardando', queued: 'Aguardando', processing: 'Processando', success: 'Concluído', error: 'Falhou', cancelled: 'Cancelado', interrupted: 'Interrompido' } as const;
export function WorkStatus({ state }: { state: WorkEntry['state'] }) {
  return <span className={`work-status work-status-${state}`}><span className="status-dot"/>{labels[state]}</span>;
}

export function workDescription(work: WorkEntry) {
  switch (work.state) {
    case 'draft': return 'Pauta aprovada. Escolha a extensão e confirme para iniciar A/B.';
    case 'waiting': return work.versions.length ? 'Versão A salva. Aguardando continuação do lote.' : 'Trabalho importado. A geração ainda não foi iniciada.';
    case 'queued': return 'Solicitação salva. Aguardando início do processamento no servidor.';
    case 'processing': return `Gerando Versão ${work.stage.toUpperCase()}. ${work.stage === 'b' ? 'Versão A já salva.' : 'As versões são geradas uma por vez.'}`;
    case 'success': return 'As duas versões foram salvas e estão disponíveis para leitura.';
    case 'error': case 'cancelled': case 'interrupted': return work.error;
  }
}
