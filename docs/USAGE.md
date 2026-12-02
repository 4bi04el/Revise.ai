# Guia de uso

**ALPHA FUNCIONAL LOCAL.** Comece pelo executor simulado para conhecer o fluxo sem chamadas de IA. [Instalação](INSTALLATION.md) e [Configuração](CONFIGURATION.md).

## Escrita, comparação e revisão

1. Em **Nova escrita**, informe assunto e contexto. Exemplo fictício: “Organização de tarefas no Projeto Exemplo”. Selecione tom, formalidade, público e extensão.
2. Solicite duas versões. No modo externo, essa ação usa a franquia da conta; no simulado, retorna conteúdo de teste. Acompanhe **Seus trabalhos**; o backend continua processando se você navegar para outra página.
3. Abra o trabalho. A pode ficar disponível antes de B; resultados concluídos são preservados em caso de falha/cancelamento posterior. Leia em colunas ou abas, copie ou exporte Markdown.
4. Com A/B concluídas, solicite **Comparar versões** na área de análise crítica. A comparação é uma execução separada, não uma verificação externa de fatos.
5. Depois da comparação, solicite a revisão C. Confira o registro de mudanças e as pendências factuais; a revisão não apaga os originais.
6. Com C pronta, solicite a legenda Instagram. Revise, copie ou exporte. O aplicativo não publica na rede social.

Estados, erros e cancelamento ficam visíveis. Reinício pode marcar tarefas como interrompidas; não retoma IA automaticamente. Não reenvie operações com resultado incerto sem conferir o histórico.

## Biblioteca e lotes

O resumo editorial de três frases pode ser editado dentro do trabalho. A biblioteca gera documentos Markdown locais vinculados aos IDs. Exclusão exige confirmação e pode ser bloqueada por processamento ativo; não substitui política de backup.

Para lotes, use CSV UTF-8 com cabeçalhos `titulo_blog` e `subtitulo_blog`, até 30 registros e 128 KiB. Vírgula ou ponto e vírgula são reconhecidos. Exemplo inventado:

```csv
titulo_blog,subtitulo_blog
Projeto Exemplo,Um exercício fictício de organização
Revisão do exemplo,Comparação de duas abordagens inventadas
```

Confira a prévia e os erros antes de importar. A importação cria trabalhos aguardando; não autoriza geração por si só. Escolha o nível de produção, confira o máximo planejado de chamadas e confirme. Pausar aguarda a etapa corrente; cancelar solicita sua interrupção. Resultados já concluídos são preservados. Retomada de etapa incerta exige autorização específica.

A exportação de lote oferece prévia e ZIP com os materiais disponíveis conforme as opções, incluindo artigos, legendas, assuntos e CSV. Confira avisos de conteúdo ausente; exportar não gera material faltante. Não inclua dados confidenciais ao compartilhar o pacote.

## Radar editorial

### Configuração inicial

Uma instalação nova não contém fontes cadastradas, notícias ou municípios particulares. Há espaços neutros editáveis. Crie/edite um espaço como **Região Exemplo**, marque classificação geográfica quando pertinente, cadastre **Município A** e **Município B** com UF escolhida e ative o espaço para produção assistida. Os nomes são fictícios; cada usuário configura seu recorte.

Cadastre **Jornal Exemplo** como fonte RSS de importação com URL HTTPS em domínio reservado apenas para demonstração, como `https://example.com/feed.xml`. Isso não cria um feed real nem habilita consulta de rede. Vincule a fonte ao espaço para a configuração editorial desejada.

### Entrada manual e RSS

No espaço regional, **Adicionar notícia** aceita título, resumo factual, nome da fonte, URL e município opcional. Exemplo: “Atividade fictícia no Município A”, `https://example.com/noticia`. O cadastro guarda metadados e não consulta ou verifica a URL.

Para RSS, selecione a fonte cadastrada, escolha um arquivo XML ou GZIP obtido legitimamente e confirme a autorização. Há limite de 2 MiB, inclusive após descompressão, validação UTF-8/XML, DTD proibido e controle dos links pela origem HTTPS configurada. Até 20 itens por fonte são considerados pelo parser; entradas inválidas/excedentes são contabilizadas. Deduplicação normaliza a URL e mantém referências das fontes sem sobrescrever a manchete editorial existente.

A importação depende das condições de uso da fonte; a confirmação não concede licença sobre conteúdo de terceiros. Fontes personalizadas não recebem fetch automático. Coleta de rede, quando usada com os conectores gerais previstos no código, é solicitada manualmente e segue uma allowlist. Não há agendador implementado.

### Curadoria e produção assistida

Use filtros de fonte, relevância, estado, título e, no espaço regional, município/tipo. Guarde, ignore ou reconsidere pautas. Classificação por nomes/aliases, suspeita de publicidade e relevância lexical podem errar. **Guardar** é decisão editorial, não checagem factual ou autorização de uso.

Associe trabalhos ao espaço explicitamente e execute **Analisar notícias** para atualizar relações locais sem IA. Notícias não geram vínculos automáticos com todos os trabalhos antigos.

Para IA, selecione de uma a cinco notícias no espaço ativo e confirme **Analisar com IA**. A resposta usa metadados, não a leitura universal de matérias completas. Aprove ou descarte as pautas propostas. Pauta aprovada pode criar um rascunho de blog, que exige outra confirmação antes da escrita, ou solicitar roteiro. A duração de roteiro é uma estimativa por contagem de palavras.

Notícias guardadas também podem preparar campos Canva e legendas sociais. Revise campos, avisos e fontes; CSV usa cabeçalhos separados para notícia regional, geral e futebol regional. Não há upload ao Canva, integração com templates da conta ou publicação automática.

### Conteúdo completo

O painel regional informa quando só há metadados. O botão de obtenção não implementa extração automática universal. Texto completo pode ser fornecido manualmente se o usuário tiver autorização; no painel atual, fica apenas na sessão da página e não é salvo nem enviado ao servidor. Atualizar a página o remove, e esse texto não é incorporado automaticamente à análise de IA.

## Comandos auxiliares

Com o servidor parado, para evitar disputa de lock, existem comandos explícitos como `npm run radar:analyze` para análise local e `npm run radar:collect` para a coleta configurada. O segundo pode acessar a rede; não o execute como passo de instalação. Associação por CLI usa `npm run radar:associate-work -- <id-do-espaço> <uuid-do-trabalho>`, substituindo os parâmetros por IDs da própria instalação. Nenhum desses comandos agenda execução futura.
