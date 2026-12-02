# Segurança

## Reportar vulnerabilidades

Use o canal privado de segurança informado pelo repositório ou distribuidor da cópia que você utiliza. Se o repositório no GitHub oferecer **Private Vulnerability Reporting**, use o botão **Report a vulnerability** na página Security. Se nenhum canal privado tiver sido fornecido, solicite um ao distribuidor antes de divulgar detalhes técnicos; não publique informações que permitam explorar a falha em issues públicas.

Ao reportar, inclua componente e versão afetados, pré-condições, impacto, passos mínimos para reproduzir, comportamento esperado e observado e uma mitigação conhecida. Use dados fictícios e anexe somente as evidências necessárias. Não inclua tokens, caminhos pessoais, prompts ou dados editoriais.

Se credenciais forem expostas, revogue-as ou substitua-as nos controles do provedor; apagar uma cópia do texto não as invalida. Interrompa o uso afetado e preserve os dados locais para análise, sem compartilhá-los publicamente.

## Proteções e limites

- O backend escuta em loopback e valida Host, Origin e Fetch Metadata; define limites de requisição e cabeçalhos de segurança.
- Schemas validam entradas e saídas; Markdown é renderizado com sanitização; caminhos de exportação são controlados.
- A persistência usa locks e escrita atômica. Operações de IA interrompidas não são retomadas automaticamente.
- RSS tem limites de bytes e registros, rejeita DTD e restringe coleta de rede a conectores definidos. Fontes personalizadas usam importação de arquivos autorizados, sem fetch arbitrário.
- O executor real usa processo filho sem shell, limites de tempo e saída, schemas de resposta e ferramentas desabilitadas. A autenticação vem da CLI do próprio usuário; não copie arquivos de login.
- Campos textuais de CSV Canva com prefixos que podem ser interpretados como fórmulas recebem um apóstrofo antes do quoting CSV. Importadores podem exibir esse caractere ou tratá-lo de forma diferente. A compatibilidade visual dessa neutralização com o importador Canva não foi validada; Excel e Google Sheets também podem variar, especialmente após abrir e salvar o CSV. Não há estratégia CSV universal para todos os aplicativos; consulte [OWASP CSV Injection](https://community.owasp.org/attacks/CSV_Injection) e revise o arquivo exportado antes de usá-lo.

O aplicativo não oferece autenticação multiusuário ou criptografia própria para os dados locais. Pessoas ou processos com acesso ao mesmo computador podem alcançar recursos locais e arquivos conforme as permissões do sistema. As proteções descritas não são uma certificação nem garantia de isolamento completo.

## Operação responsável

Use o aplicativo localmente. Não altere bind, proxy ou origens para expô-lo na rede sem uma revisão de segurança apropriada. Proteja `data/`, backups e arquivos exportados com os mecanismos do sistema. Pare o servidor antes de copiar ou restaurar armazenamento; não remova locks sem investigar sua origem.

Conteúdo recebido de feeds, usuários ou IA é não confiável. Aprovação editorial não comprova fatos ou direitos de uso. Quando a IA externa está habilitada, os dados necessários à operação podem ser processados por terceiros. Revise o material antes do envio e consulte [Configuração](docs/CONFIGURATION.md) e [Limitações](docs/LIMITATIONS.md).
