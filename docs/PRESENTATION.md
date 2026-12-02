# Revise.ai

**Subtítulo:** um fluxo editorial local, do briefing à preparação de conteúdo.

**Status:** Aplicativo editorial local com recursos funcionais e integração de IA opcional.

## Descrição para card

Ambiente local para criar e comparar versões de textos, organizar trabalhos e preparar pautas com apoio de IA opcional e revisão humana.

## Apresentação

Revise.ai reúne briefing, duas redações independentes, comparação crítica, revisão e exportação em uma interface editorial. Uma biblioteca conserva trabalhos e resumos, enquanto o Radar ajuda a organizar metadados, identificar relações entre notícias e preparar pautas. O executor simulado permite conhecer os fluxos sem chamadas de IA; a integração opcional com Codex CLI utiliza o acesso próprio do usuário.

## Problema e solução

Escrita e curadoria frequentemente envolvem materiais dispersos, versões difíceis de comparar e decisões que perdem contexto. O projeto oferece um fluxo local com estados visíveis, persistência e tarefas explícitas. A IA auxilia a elaboração; a verificação factual, os direitos de uso e a decisão de publicar permanecem humanos.

## Principais capacidades

- Redações A/B independentes, comparação crítica e revisão C com registro editorial.
- Presets de blog, legenda Instagram, biblioteca e resumos editáveis.
- Importação CSV, fila sequencial com confirmação e exportação de materiais.
- Radar com espaços e regiões configuráveis, RSS autorizado, classificação/filtros e vínculos entre pautas e trabalhos.
- Preparação de rascunhos, roteiros, campos sociais e CSV Canva, sem publicação automática.
- Markdown sanitizado, leitura responsiva, temas e navegação por teclado.

## Tecnologias e arquitetura

React 19 e TypeScript no frontend; Express 5 e Node.js no backend; Vite para desenvolvimento/build; contratos compartilhados; Python 3 para importar CSV e gerar arquivos ZIP usando bibliotecas padrão. Fontes e ícones são dependências de terceiros com licenças próprias.

O navegador se comunica com uma API de loopback. Serviços persistem arquivos locais e controlam a execução sequencial. Adaptadores separam simulação de chamadas externas ao Codex CLI. O Radar mantém armazenamento próprio e coleta restrita. Não há serviço SaaS nem arquitetura multiusuário autenticada.

## Fluxo e exemplos fictícios

Uma pessoa informa “Organização de tarefas no Projeto Exemplo”, compara A/B e solicita uma revisão antes de exportar o texto. Em outro fluxo, configura Região Exemplo e Município A, importa um RSS autorizado do Jornal Exemplo e aprova uma pauta antes de preparar um roteiro. Os nomes e cenários são inventados; não representam eventos ou fontes reais.

## Limites e evolução

Classificação e relevância são heurísticas. Metadados não substituem a leitura completa. A compatibilidade da integração real e de templates pode variar. Custos e disponibilidade de IA dependem do provedor; conteúdo enviado pode ser processado por terceiros. Dados locais não possuem criptografia própria da aplicação.

O [roadmap funcional](../ROADMAP.md) propõe aperfeiçoar classificação, organização, acessibilidade, estabilidade e preparação digital, além de avaliar agendamento local opcional sem IA automática. Não há prazos prometidos.
