# Configuração

O aplicativo usa o executor simulado por padrão. Não é necessário configurar autenticação para usar os fluxos locais.

## Opções disponíveis

| Opção | Comportamento |
| --- | --- |
| `REVISE_EXECUTOR=simulated` | Padrão quando a variável não está definida. Gera respostas sintéticas, sem chamar um modelo. |
| `REVISE_EXECUTOR=codex` | Seleciona o Codex CLI instalado e autenticado pelo usuário. Operações explícitas podem consumir a franquia do serviço. |
| Portas | Backend em `127.0.0.1:3001`; Vite em `127.0.0.1:5173`. Não há variável `PORT` implementada. |
| Persistência | `data/` relativo à raiz de execução; não há seletor de banco ou diretório na interface. |

A aplicação lê o ambiente do processo. Não carrega automaticamente `.env`. Não grave credenciais em exemplos, arquivos do projeto ou comandos compartilhados. Não há integração configurável com APIs alternativas nem campo para chave de API.

## Modo simulado

```bash
REVISE_EXECUTOR=simulated npm run dev
```

Essa sintaxe é para shell compatível com POSIX. Respostas de demonstração permitem conferir filas, decisões e exportações; não são avaliação ou redação factual por IA. Os dados continuam sendo persistidos localmente. A coleta de rede, quando solicitada e configurada para conectores permitidos, é independente do modo de IA.

## Executor Codex CLI opcional

Requer a instalação do Codex CLI e acesso próprio do usuário ao serviço. Consulte a documentação oficial de [instalação do Codex CLI](https://developers.openai.com/codex/cli/) e [autenticação](https://learn.chatgpt.com/docs/auth). O aplicativo usa autenticação individual pelo login ChatGPT; não integra autenticação por chave de API. O usuário pode iniciar o login com `codex login` e concluir o fluxo apresentado pela CLI. Nunca compartilhe sessões ou copie arquivos de autenticação para o projeto.

O Revise.ai não executa login nem autenticação durante a inicialização. O processo inicia em modo simulado por padrão e não exige Codex CLI. A CLI é localizada pelo `PATH` do usuário; ela própria gerencia a sessão. O adaptador não recebe nem armazena cookies, tokens, arquivos de sessão ou chaves de API. Instalar ou autenticar a CLI não faz chamadas de geração até uma operação ser iniciada explicitamente.

A compatibilidade depende das opções aceitas pela versão instalada do Codex CLI. O adaptador usa um conjunto de argumentos e recursos da CLI; não há garantia de compatibilidade com todas as versões. Consulte a ajuda da sua instalação e a implementação disponível antes de habilitar o executor. O aplicativo não instala nem atualiza a CLI e não oferece seletor de modelo.

Para iniciar com o executor Codex:

```bash
REVISE_EXECUTOR=codex npm run dev
```

Ou, após gerar o build:

```bash
REVISE_EXECUTOR=codex npm start
```

Iniciar o servidor não gera textos. Uma nova escrita solicita A e B em execuções sequenciais independentes. Comparação, revisão C, legenda e tarefas do Radar dependem de ações e confirmações próprias; lotes executam apenas o plano explicitamente autorizado. Algumas falhas podem ocorrer depois de o provedor já ter processado a solicitação. Confira os resultados e o consumo antes de repetir uma operação.

## Dados enviados e limites

| Operação externa | Contexto enviado |
| --- | --- |
| Escrita A/B | Briefing e preferências; B não recebe A. |
| Comparação | Briefing e artigos completos A/B. |
| Revisão C | Briefing, A/B e relatório crítico. |
| Legenda Instagram | Briefing e artigo revisado, com título/subtítulo quando disponível. |
| Análise de pautas Radar | Espaço/interesses, metadados das notícias escolhidas e trechos pertinentes da biblioteca associada. |
| Roteiro e campos sociais/Canva | Pauta aprovada ou título/resumo/URL da notícia e contexto editorial aplicável. |

O serviço externo pode processar esses dados segundo suas condições. Limites, retenção, disponibilidade e custos dependem do provedor e do plano. A aplicação não garante franquia gratuita, acesso ilimitado, orçamento por token ou isolamento completo do processo externo. Revise direitos de uso e confidencialidade antes do envio.

## Configuração do Radar

Na interface, configure espaços, marque as regiões que usam classificação geográfica e cadastre municípios com UF explícita. Fontes RSS personalizadas exigem ID, nome e URL HTTPS e ficam com coleta automática desativada; a URL define a origem dos links aceitos na importação de arquivo.

A nova instalação tem dois espaços neutros sem fontes, notícias ou municípios; o espaço regional inicia inativo. Ative o espaço antes de solicitar produção assistida. O conjunto de municípios é compartilhado pelo Radar, não independente por região. Aliases são aceitos pela configuração, mas sua edição completa não é oferecida pelo formulário de inclusão de município.

Os conectores gerais existentes têm definições fixas e podem ser configurados explicitamente pela API, respeitando validação de ID, tipo e URL. A interface de cadastro personalizado não é um gerenciador universal de conectores. Não edite arquivos de armazenamento com o servidor em execução. Consulte [uso](USAGE.md) e [limitações](LIMITATIONS.md).
