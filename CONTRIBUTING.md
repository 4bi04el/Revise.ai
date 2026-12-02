# Como contribuir

Obrigado pelo interesse em contribuir com o Revise.ai. O projeto está sob a licença MIT descrita em [`LICENSE`](LICENSE). Contribuições devem respeitar essa licença e as licenças dos materiais de terceiros incluídos.

## Preparar o ambiente

Siga [Instalação](docs/INSTALLATION.md), use o executor `simulated` e trabalhe com dados sintéticos. Não utilize seu armazenamento editorial como fixture. Para conferir uma mudança, execute:

```bash
npm test -- --maxWorkers=1
npm run build
```

Os testes incluem processos filhos locais que simulam o executor. Não execute teste de IA real como parte da validação comum. Não aumente timeouts nem remova asserts para esconder uma falha.

## Enviar uma correção ou melhoria

Descreva o problema reproduzível, o comportamento esperado e o alcance da mudança. Inclua os passos para reproduzir um bug e os testes relevantes. Envie a alteração pelo canal de contribuição disponível no local onde obteve o projeto; não inclua dados pessoais nem materiais sem autorização.

Para um bug, informe versões de Node/npm/Python, sistema operacional, modo do executor, passos com entradas fictícias e resultado observado. Remova nomes, caminhos pessoais, IDs de trabalhos, notícias, prompts confidenciais e credenciais. Se houver suspeita de vulnerabilidade, siga [Segurança](SECURITY.md).

## Qualidade

O projeto usa TypeScript, módulos ES, componentes funcionais React e serviços Express separados dos contratos em `shared/`. Preserve tipos, validação de entradas, integridade das referências, persistência e mensagens de erro controladas. Não há comando de lint ou formatação configurado em `package.json`; siga o estilo do arquivo e evite refatorações sem relação com o problema.

Mudanças de comportamento importantes devem ter testes úteis em Vitest; testes de interface usam Testing Library. Preserve ambos os temas, navegação por teclado, responsividade, cancelamento e resultados já concluídos. Não enfraqueça sanitização Markdown, limites XML/GZIP, regras de origem, guardas da CLI ou confirmações de consumo.

## Fixtures, documentação e privacidade

Use Município A, Região Exemplo, Jornal Exemplo e domínios `example.com`, `example.org`, `.example` ou `.test`. Manchetes e textos devem ser inventados. Ataques simulados podem conter protocolos/URLs perigosos apenas como dados inertes para testar rejeição; não os execute. Utilize fetch injetado ou mock e processos locais de teste, nunca serviços pagos.

Não inclua `data/`, configurações privadas, históricos, credenciais, logs ou builds de uma instalação. `.gitignore` ajuda a prevenir inclusão acidental, mas não substitui revisão. Atualize os guias afetados e o [changelog](CHANGELOG.md), sem copiar dados privados. Preserve avisos de terceiros e confira direitos sobre todo material proposto.
