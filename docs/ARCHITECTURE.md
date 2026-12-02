# Arquitetura

**ALPHA FUNCIONAL LOCAL.** Aplicação de usuário local, com frontend e backend separados em desenvolvimento e servidos pelo mesmo backend após build. Não há arquitetura de SaaS ou serviço público multiusuário.

## Componentes

| Camada | Responsabilidade |
| --- | --- |
| `src/` | React, páginas de escrita/trabalhos/lotes/Radar, leitura, temas, confirmações e exportações pelo navegador. |
| `shared/` | Contratos e validação de artigos, tarefas editoriais, lotes, Radar, CSV e campos sociais. |
| `server/app.ts` | Express, endpoints, restrições de origem, limites HTTP e respostas de erro controladas. |
| `server/works.ts` e serviços de lotes | Ciclo editorial, slot global de execução, planejamento e persistência de resultados parciais. |
| `server/store.ts` e `server/subjects.ts` | Snapshot de trabalhos/lotes e biblioteca Markdown, com locks/escritas controladas. |
| `server/radar/` | Armazenamento próprio, conectores restritos, normalização/deduplicação, análise local, classificação e produção assistida. |
| `server/codex/` | Prompts/schemas e adaptadores simulado e real por processo filho. |
| Python 3 | Processos locais para leitura CSV e montagem ZIP com bibliotecas padrão. |

```text
Navegador → API local Express → serviços → arquivos em data/
                               ├─ executor simulado
                               ├─ Codex CLI opcional → serviço externo
                               └─ Radar → importação de arquivo / conectores permitidos
```

## Fluxo editorial e persistência

A solicitação é validada e salva antes da execução. A e B são chamadas independentes e sequenciais com o mesmo briefing; B não recebe A. Comparação, revisão e legenda são tarefas separadas com pré-condições. Fila de lotes e produção Radar compartilham o controle global de geração. Estados e resultados parciais são persistidos; reinício marca tarefas ativas como interrompidas, sem retomada automática com consumo.

| Caminho gerado | Conteúdo |
| --- | --- |
| `data/works.json` | Trabalhos, versões, tarefas editoriais e lotes. |
| `data/assuntos/` | Markdown da biblioteca com identificação do trabalho e resumo editorial. |
| `data/radar/radar.json` | Espaços, fontes, municípios, notícias, vínculos, coletas, avaliações e tarefas. |
| `data/writer/` | Diretórios temporários de schemas usados pelo executor externo, removidos ao terminar a operação. |

Locks evitam instâncias concorrentes sobre o mesmo armazenamento. Escrita atômica reduz risco de snapshot parcial; não é garantia de durabilidade contra toda falha de disco. Arquivo inválido bloqueia a abertura em vez de ser substituído por demonstrações. Não há banco remoto, criptografia própria ou sincronização entre dispositivos.

## Radar

Importação/coletores normalizam metadados e URLs. Notícia deduplicada pode manter múltiplas referências de fonte; decisões e avaliações são vinculadas ao espaço. A análise local usa critérios lexicais e similaridade determinística; geografia depende dos municípios/aliases configurados. Trabalhos entram nas relações somente por associação explícita.

Fontes personalizadas ficam desabilitadas para rede e permitem importação autorizada. Conectores gerais de rede conferem definições fixas antes do fetch, limitam origem/redirecionamentos, bytes, tempo e registros. O armazenamento inicial é neutro; não há seed particular ou reinserção de configuração regional durante migração.

## Fronteiras de confiança

Briefings, notícias, arquivos RSS/CSV e saídas de IA são dados não confiáveis. Schemas validam forma, não verdade. O frontend sanitiza Markdown. O executor envia prompts por stdin, usa processo sem shell, limita tempo/saída e solicita ferramentas desabilitadas. Ele resolve autenticação via CLI, sem copiar credenciais para o aplicativo. Essas proteções não equivalem a isolamento completo do computador.

A API restringe loopback/origens, mas não autentica usuários individuais. Acesso de outros processos ao computador e dados enviados a um provedor externo exigem cuidados próprios. Veja [Segurança](../SECURITY.md), [Configuração](CONFIGURATION.md) e [Limitações](LIMITATIONS.md).
