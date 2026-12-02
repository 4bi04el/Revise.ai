import { blogLabel, wordRange, type EditorialSettings } from '../../shared/editorial.js';

export function blogPrompt(settings: EditorialSettings) {
  return `Formato ${blogLabel(settings)} (${settings.version}). Faixa aproximada de ${wordRange(settings)} no artigo principal, incluindo título e intertítulos e excluindo referências. Desenvolva o tema com profundidade compatível com o escopo e essa extensão.
Use um título claro e informativo no campo title. Ele será publicado como H1. Comece o corpo com um subtítulo descritivo se agregar informação, seguido de uma introdução específica que apresente o assunto e sua relevância.
Organize o desenvolvimento em H2 e use H3 apenas quando necessário. Inclua explicações, contexto, exemplos, diferenças conceituais e ressalvas quando pertinentes. Conclua sintetizando o argumento. Use parágrafos completos e evite subtítulos em excesso.
Inclua referências apenas para fontes reais identificáveis. Evite afirmações categóricas sem sustentação, introduções genéricas e conclusões motivacionais.
Evite repetições ou conteúdo inventado para atingir a faixa. Se o escopo for estreito demais ou o briefing impuser um teto de palavras mais baixo, registre a limitação editorial e entregue um artigo proporcional a esse limite.`;
}
