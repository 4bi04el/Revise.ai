# Limitações

O Revise.ai oferece fluxos editoriais locais. Não há garantia de estabilidade ou compatibilidade universal entre plataformas.

## Implementado

Escrita A/B, comparação, revisão C, legenda, biblioteca, lotes, exportação e curadoria Radar têm serviços, contratos e interface. O executor simulado permite percorrer os fluxos sem IA real. [Uso](USAGE.md).

## Parcial / experimental

- **IA real:** depende de CLI compatível, autenticação própria e disponibilidade do provedor. Testes com subprocessos locais não demonstram compatibilidade de uma versão externa nem qualidade factual. Não há API alternativa, seletor de modelo ou controle financeiro por token.
- **Classificação:** município, relevância, similaridade, opinião/publicidade e relação com trabalhos são heurísticas. Falsos positivos e omissões precisam de revisão humana; aliases complexos exigem revisão específica de segurança e limites.
- **Fontes:** o cadastro personalizado importa arquivos autorizados; não habilita coleta arbitrária. Conectores de rede têm lista restrita. Termos e direitos de uso continuam responsabilidade de quem utiliza a fonte.
- **Conteúdo integral:** não há extração universal, scraping HTML ou garantia de resumo completo. Texto colado no painel regional é temporário e não alimenta automaticamente a IA.
- **Digital/Canva:** campos, CSV, legendas e roteiros são preparação editorial. Não há upload, conexão com a conta ou publicação automática. Duração de vídeo é estimada e não há compatibilidade universal garantida com templates.
- **Plataformas:** validação automatizada em Linux; outros sistemas e navegadores precisam de verificação própria. Testes DOM não provam todo comportamento visual.

## Limites operacionais

CSV: até 30 registros e 128 KiB. RSS: 2 MiB, inclusive descompactado, e até 20 itens por fonte considerados pelo parser. Análise assistida do Radar: até cinco notícias por seleção. Há limites adicionais de contexto, texto e armazenamento; o aplicativo pode rejeitar conjuntos grandes. Presets de palavras orientam os prompts e exibem avisos, sem garantir que o modelo cumpra a extensão.

A geração é controlada por um slot global. Não há filas distribuídas ou múltiplos usuários isolados. Dados ficam em arquivos locais sem criptografia da aplicação; locks não substituem backup e permissões do sistema. Reinício não retoma operações de IA automaticamente. Erro/cancelamento não prova que o provedor não consumiu recursos.

## Planejado, sem implementação atual

Agendamento local opcional de coleta e evolução da configuração/qualidade do Radar dependem de projeto próprio. Não há agenda de IA, publicação em redes sociais ou serviço hospedado. [Roadmap](../ROADMAP.md).

[Segurança](../SECURITY.md) descreve como relatar vulnerabilidades.
