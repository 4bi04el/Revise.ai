# Revise.ai

Ambiente editorial local para desenvolver duas versões de um texto, compará-las, preparar uma revisão e organizar conteúdos em uma biblioteca. O Radar reúne metadados de notícias e apoia a curadoria e a preparação de pautas. O aplicativo é executado localmente; não é um serviço hospedado.

## Visão geral

Criado para pessoas que escrevem, revisam e organizam textos em português brasileiro e precisam acompanhar decisões editoriais, fontes e versões. O fluxo reúne briefing, redação, comparação, revisão e exportação, mantendo a decisão de publicação com o usuário.

## Funcionalidades

- Briefing com tom, formalidade, público e presets de extensão para blog.
- Duas redações independentes A/B, leitura lado a lado ou por abas, Markdown sanitizado, cópia e exportação.
- Comparação crítica manual, revisão C e legenda para Instagram a partir da revisão.
- Biblioteca de trabalhos, resumo editorial editável, persistência e exclusão com confirmação.
- Importação CSV, fila sequencial com planejamento e confirmação, pausa, retomada, cancelamento e exportação ZIP/CSV dos materiais disponíveis.
- Radar com espaços, cadastro de fontes RSS para importação autorizada de arquivos, entrada manual, municípios configuráveis, classificação heurística, filtros e decisões editoriais.
- Associação explícita de trabalhos ao Radar, análise local de relevância/similaridade e análise assistida de até cinco notícias selecionadas.
- Pautas aprovadas podem gerar rascunhos do editor, roteiros e campos sociais/Canva; a geração e a publicação não são automáticas.
- Temas claro, escuro e do sistema; controles de teclado e interface responsiva.

Operações com IA usam respostas simuladas por padrão. Sem Codex CLI, o aplicativo inicia no modo simulado e não tenta autenticar ou chamar IA. Organização editorial, biblioteca e persistência local, Radar, importação RSS autorizada e exportações disponíveis continuam utilizáveis sem geração real. Ações de redação, comparação, revisão e análise assistida exigem configuração do executor e confirmação explícita quando iniciadas.

## Requisitos e instalação

Requer Node.js, npm e Python 3. Codex CLI é opcional. Consulte [requisitos e instalação](docs/INSTALLATION.md).

A partir da raiz do projeto:

```bash
npm ci
npm run dev
```

Abra **http://127.0.0.1:5173**. O backend usa **http://127.0.0.1:3001**. Utilize os endereços exatos: a API restringe Host e Origin. O modo padrão é `simulated`, sem chamadas de IA. A instalação de pacotes exige acesso ao registro npm; não é instalação offline.

Para gerar e iniciar o build local:

```bash
npm test -- --maxWorkers=1
npm run build
npm start
```

Depois de `npm start`, interface e API ficam em **http://127.0.0.1:3001**. Não abra `index.html` diretamente e não exponha a porta publicamente.

## Configuração e privacidade

`REVISE_EXECUTOR` aceita `simulated` ou `codex`. Não há suporte implementado a APIs alternativas, chaves de API ou carregamento automático de `.env`. Consulte [configuração](docs/CONFIGURATION.md).

O executor Codex usa a instalação e a autenticação do próprio usuário. Habilitá-lo não gera textos sozinho; enviar uma solicitação ou confirmar uma tarefa pode consumir a franquia do serviço. Disponibilidade, limites e custos dependem do provedor e do plano.

Briefings, textos e contextos usados nas operações podem ser enviados a serviços de terceiros quando o executor externo está habilitado. Não compartilhe autenticação nem envie material confidencial sem autorização.

Trabalhos, biblioteca e Radar persistem em `data/`, criado em execução. A instalação nova tem espaços neutros, sem notícias, fontes cadastradas ou municípios particulares. Cada usuário configura seu recorte. Dados não são criptografados pela aplicação; proteja os arquivos, faça backup com o servidor parado e revise exportações antes de compartilhar. Consulte [arquitetura](docs/ARCHITECTURE.md).

## Limitações

Classificação geográfica e relevância são estimativas, não checagem factual. A coleta de rede usa conectores gerais previamente definidos; fontes personalizadas aceitam arquivos autorizados, sem busca arbitrária. Preparar CSV Canva não significa integração com a conta nem publicação automática. Veja [limitações conhecidas](docs/LIMITATIONS.md).

## Evolução, contribuições e segurança

O [roadmap](ROADMAP.md) distingue melhorias propostas dos recursos existentes, sem prazos. Veja [como contribuir](CONTRIBUTING.md) e a [política de segurança](SECURITY.md). O repositório disponibiliza o canal Private Vulnerability Reporting na aba Security do GitHub; não publique dados sensíveis em relatos abertos.

## Licenciamento

O código próprio está sob licença MIT. `LICENSE` contém o texto da licença e `Copyright (c) 2026 4bi04el`. A licença do projeto não substitui as licenças de bibliotecas, fontes, ícones ou outros recursos de terceiros; os avisos aplicáveis estão em [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Documentação

- [Instalação](docs/INSTALLATION.md), [configuração](docs/CONFIGURATION.md) e [uso](docs/USAGE.md).
- [Arquitetura](docs/ARCHITECTURE.md) e [limitações](docs/LIMITATIONS.md).
- [Changelog](CHANGELOG.md), [roadmap](ROADMAP.md) e [contribuições](CONTRIBUTING.md).
- [Apresentação do projeto](docs/PRESENTATION.md).
