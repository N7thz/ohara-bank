# Plano 020: Falhas do processo `claude` nunca derrubam o servidor

> **Instruções ao executor**: siga este plano passo a passo. Rode cada comando de verificação
> e confirme o resultado esperado antes do próximo passo. Se acontecer algo da seção
> "Condições de PARADA", pare e reporte — não improvise. Ao terminar, atualize a linha deste
> plano em `plans/README.md`.
>
> **Checagem de deriva (rode primeiro)**: `git diff --stat 00ac905 -- src/lib/assistant/run.ts`
> Os planos 016 e 019 mexem neste arquivo (`userId`, `releaseConversation`); isso é esperado.

## Status

- **Prioridade**: P2
- **Esforço**: S
- **Risco**: LOW
- **Depende de**: plans/019-um-turno-por-conversa.md (mesmo arquivo; rode depois)
- **Categoria**: bug
- **Planejado em**: commit `00ac905`, 2026-11-30

## Por que isso importa

O assistente roda o Claude Code com `spawn`. Justamente quando o Claude Code está quebrado
(não instalado, sem login, flag errada), o processo sai antes de ler a pergunta, e três coisas
podem derrubar ou poluir o servidor Next:
1. `child.stdin.end(prompt)` sem ouvinte de `'error'`: o EPIPE vira exceção não tratada.
2. A promise `exited` é rejeitada (erro do `spawn`, ex. ENOENT) enquanto o código ainda está
   no `for await` do stdout; ninguém trata a rejeição até depois, e o Node reclama de
   `unhandledRejection`.
3. O `clearTimeout(timer)` só roda no caminho de sucesso; no erro, o timer de 5 minutos fica
   vivo e depois chama `kill()` num processo morto.
A mensagem amigável "Claude Code não encontrado nesta máquina" existe para esse caso, mas
hoje ele pode não chegar até ela.

## Estado atual

`src/lib/assistant/run.ts`, dentro de `runTurn` (~linhas 95-152):
```ts
const child = spawn(claudeBin(), claudeArgs({...}), { cwd: assistantWorkdir(), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
const timer = setTimeout(() => child.kill(), TURN_TIMEOUT_MS)
let stderr = ''
child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-2000) })
const exited = new Promise<number | null>((resolve, reject) => {
	child.on('error', reject)
	child.on('close', resolve)
})
child.stdin.end(options.prompt)

for await (const raw of createInterface({ input: child.stdout })) { ... }

const code = await exited
clearTimeout(timer)
```
O `catch` (~linha 158) trata `ENOENT` com a mensagem amigável; o `finally` fecha o turno.
`timer` e `child` são declarados dentro do `try`.

## Comandos

| Para quê | Comando | Esperado |
|---|---|---|
| Tudo | `bun run check` | exit 0 |

## Escopo

**Pode mexer**: `src/lib/assistant/run.ts`.

**Não mexer**: `agent.ts` (argumentos do CLI), as rotas.

## Git

Não commitar nem fazer stash/checkout.

## Passos

### Passo 1: Timer limpo sempre

Declare `let timer: ReturnType<typeof setTimeout> | undefined` antes do `try` e, no `finally`,
`clearTimeout(timer)`. Remova o `clearTimeout(timer)` que fica depois de `await exited`.

### Passo 2: stdin com ouvinte de erro

Antes de `child.stdin.end(options.prompt)`:
```ts
// O CLI pode sair antes de ler a pergunta (sem login, flag errada): o erro aparece no resultado
child.stdin.on('error', () => {})
```

### Passo 3: `exited` nunca fica rejeitada sem dono

Logo depois de criar `exited`:
```ts
// Evita "unhandledRejection" enquanto o stdout ainda está sendo lido; o erro é relido abaixo
exited.catch(() => {})
```
Mantenha o `await exited` depois do laço: ele ainda lança o erro original (ENOENT) para o `catch`.

**Verifique**: `bun run check` → exit 0.

### Passo 4: Conferência manual do caso ENOENT

Com `bun run dev` e `CLAUDE_BIN=nao-existe` no ambiente do processo (não edite `.env`; rode
`CLAUDE_BIN=nao-existe bun run dev` no Bash ou `$env:CLAUDE_BIN='nao-existe'; bun run dev` no
PowerShell), mande uma pergunta ao assistente. Esperado: o chat mostra "Claude Code não
encontrado nesta máquina..." e o terminal do servidor não mostra `unhandledRejection` nem
`Uncaught`. Pare o servidor depois.

## Critérios de pronto

- [ ] `bun run check` sai com 0
- [ ] `grep -n "stdin.on('error'" src/lib/assistant/run.ts` → 1 linha
- [ ] `grep -c "clearTimeout" src/lib/assistant/run.ts` → 1 (só no `finally`)
- [ ] `git status` mostra só `run.ts` (e `plans/README.md`)
- [ ] Linha do plano 020 atualizada em `plans/README.md`

## Condições de PARADA

- O trecho do `spawn` não bater com o "Estado atual".
- No passo 4 o servidor ainda registrar `unhandledRejection`.

## Notas de manutenção

- Relacionado e fora deste plano: `describeResult` usa regex soltas (`/auth/` casa com
  "author"); a URL do MCP vem do `Host` da requisição; o token do turno aparece na linha de
  comando do processo. Ver índice, "não planejados".
