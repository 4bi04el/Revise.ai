import type { WritingSettings, WritingWork } from '../../shared/contracts';

// Synthetic display fixture. No persisted work, real event or external source is used.
export function createDemoWork(settings: WritingSettings): WritingWork {
  return {
    id: crypto.randomUUID(), createdAt: new Date().toISOString(), mode: 'demo', settings, state: 'success',
    versions: [
      {
        id: 'a', label: 'Demonstração fictícia A', title: 'Demonstração A: organizar tarefas',
        markdown: `## Um plano fictício

DEMONSTRAÇÃO FICTÍCIA — NÃO PUBLICAR. O Projeto Exemplo é um cenário inventado para testar a leitura e a exportação de textos.

### Etapas do exemplo

A Equipe Exemplo separa três cartões sem dados reais. Cada cartão representa uma tarefa imaginária, sem vínculo com pessoas, empresas ou acontecimentos existentes.

- Criar o cartão de teste.
- Conferir o rótulo fictício.
- Encerrar a demonstração.

> Este bloco demonstra a apresentação de uma citação; não é uma fala atribuída a alguém.

Nenhuma fonte externa foi consultada. O exemplo não contém resultados de uma atividade real.`,
      },
      {
        id: 'b', label: 'Demonstração fictícia B', title: 'Demonstração B: revisar tarefas',
        markdown: `## Uma alternativa fictícia

DEMONSTRAÇÃO FICTÍCIA — NÃO PUBLICAR. Esta versão apresenta outra organização para o mesmo Projeto Exemplo, inteiramente inventado.

### Revisão do exemplo

A Equipe Exemplo começa pela conferência dos cartões imaginários. Depois, agrupa os rótulos de teste e encerra o exercício. A ordem diferente permite comparar dois textos sem descrever uma experiência real.

- Ler os cartões de teste.
- Agrupar os rótulos fictícios.
- Finalizar o exercício.

Nenhum evento, local, pessoa ou resultado real é representado. Este conteúdo existe apenas para validar os controles de leitura.`,
      },
    ],
    comparison: {
      introduction: 'Comparação fictícia: as duas versões descrevem um exercício inventado com ordens diferentes de apresentação.',
      points: [
        { label: 'Estrutura', a: 'Apresenta a criação antes da conferência.', b: 'Apresenta a conferência antes do agrupamento.' },
        { label: 'Sequência', a: 'Organiza os cartões por etapas.', b: 'Organiza os cartões pela revisão.' },
        { label: 'Limitação', a: 'Não representa uma atividade real.', b: 'Não representa uma avaliação externa.' },
      ],
    },
  };
}
