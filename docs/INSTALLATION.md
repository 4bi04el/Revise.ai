# Instalação e execução local

Use os comandos abaixo na raiz de uma cópia do código-fonte do Revise.ai, onde estão `package.json` e `package-lock.json`.

## Requisitos

| Componente | Requisito |
| --- | --- |
| Node.js | Série 22, versão 22.12 ou posterior recomendada; outras séries podem exigir validação de compatibilidade. |
| npm | Versão compatível com o lockfile v3 do projeto. |
| Python 3 | `python3` disponível no `PATH`; usado para importar CSV e gerar ZIP com módulos da biblioteca padrão, sem pacotes Python adicionais. |
| Navegador | Necessário para usar a interface local. |
| Codex CLI | Opcional, somente para o executor externo; não é necessário no modo simulado. |

O backend usa subprocessos e sinais do sistema operacional; os exemplos de shell abaixo são POSIX. Em outros sistemas, confirme a disponibilidade do comando `python3` e o comportamento local de processos antes de usar os recursos de CSV e ZIP.

O executor Codex usa a instalação e a autenticação individual do usuário. O Revise.ai não instala a CLI, não inicia o login e não copia arquivos de sessão. Consulte a documentação oficial de [instalação do Codex CLI](https://developers.openai.com/codex/cli/) e [autenticação](https://learn.chatgpt.com/docs/auth). Sem Codex CLI, o aplicativo inicia em modo simulado.

## Dependências

Na raiz do projeto, instale as dependências declaradas no lockfile:

```bash
node --version
npm --version
python3 --version
npm ci
```

`npm ci` instala as versões do `package-lock.json` e requer acesso ao registro npm. O comando substitui um `node_modules` existente; use uma pasta de trabalho apropriada. Não é necessário instalar ferramentas globalmente nem configurar chave de API.

## Desenvolvimento

```bash
npm run dev
```

O comando inicia backend e Vite. Abra **http://127.0.0.1:5173**; o proxy encaminha `/api` para **http://127.0.0.1:3001**. Se uma porta estiver ocupada, encerre a instância conflitante. As origens aceitas pela API são fixas; não use uma porta alternativa do Vite sem ajustar a configuração e revisar as regras de segurança.

Também existem `npm run dev:server` e `npm run dev:client` para terminais separados. Execute ambos a partir da mesma raiz. Use `Ctrl+C` e aguarde os processos terminarem antes de iniciar outra instância.

## Build e execução local compilada

```bash
npm test -- --maxWorkers=1
npm run build
npm start
```

O build verifica tipos e gera `dist/` e `dist-backend/`. `npm start` serve interface e API em **http://127.0.0.1:3001**. Esse modo é local; não exponha a porta na rede. Não abra o HTML diretamente.

## Dados e solução de problemas

A aplicação cria `data/works.json`, `data/assuntos/` e `data/radar/radar.json`. Diretórios temporários do executor ficam sob `data/writer/`. Os dados ficam no computador local; proteja-os e faça backup com o servidor parado. O modo simulado usa a mesma persistência que o modo externo.

- CSV/ZIP falha: confira `python3` e a permissão de escrita local.
- Backend inacessível: confirme processo, portas e endereço com `127.0.0.1`.
- Lock ou arquivo inválido: não apague automaticamente; encerre instâncias e preserve os dados para investigação.
- IA externa indisponível: volte ao modo simulado; não remova as guardas de segurança.

Não há migração automática para banco externo nem ferramenta de backup/restauração. Antes de restaurar dados, confira compatibilidade e mantenha uma cópia do estado anterior. Consulte [configuração](CONFIGURATION.md) e [uso](USAGE.md).
