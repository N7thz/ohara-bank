# Plano 019: Só uma resposta do assistente roda por vez em cada conversa

> **Instruções ao executor**: siga este plano passo a passo. Rode cada comando de verificação
> e confirme o resultado esperado antes do próximo passo. Se acontecer algo da seção
> "Condições de PARADA", pare e reporte — não improvise. Ao terminar, atualize a linha deste
> plano em `plans/README.md`.
>
> **Checagem de deriva (rode primeiro)**: `git diff --stat 00ac905 -- src/lib/assistant src/app/api/assistant/conversations`
> O plano 016 acrescenta `userId` em `runTurn`/`TurnContext`; isso é esperado.

## Status

- **Prioridade**: P2
- **Esforço**: S
- **Risco**: LOW
- **Depende de**: plans/016-cartao-de-confirmacao-fiel.md (mesmos arquivos; rode depois)
- **Categoria**: bug
- **Planejado em**: commit `00ac905`, 2026-11-30

## Por que isso importa

Cada pergunta ao assistente roda `claude -p --resume <sessionId>` num processo. Se o
navegador cai, o turno continua de propósito ("o turno segue até o fim e fica salvo"), mas o
cliente libera o botão de enviar; com duas abas acontece o mesmo. Nada no servidor impede um
segundo turno na mesma conversa enquanto o primeiro roda: dois processos retomam a mesma sessão
do Claude Code ao mesmo tempo, as respostas se misturam no banco e podem sair propostas
duplicadas. Depois deste plano, o servidor recusa com 409 uma pergunta enquanto a conversa já
tem um turno rodando.

## Estado atual

- `src/app/api/assistant/conversations/[id]/messages/route.ts` (~linhas 24-49): confere só
  propostas `PENDING`, grava a pergunta e chama
  `ndjsonResponse((emit) => runTurn({ conversationId: id, sessionId: conversation.sessionId, resume: true, prompt, ctx, emit }))`.
  Já devolve 409 com `{ error: 'Confirme ou cancele a alteração pendente antes de continuar' }`
  — use o mesmo formato.
- `src/app/api/assistant/conversations/route.ts` (POST): cria a conversa e roda o primeiro
  turno. Conversa nova não tem turno anterior, então não precisa de trava.
- `src/lib/assistant/run.ts` — `runTurn(options)` com `try { ... } catch { ... } finally { turn.close(); ... }`.
- `src/lib/assistant/bridge.ts` guarda os turnos num `Map` global que sobrevive ao hot reload:
  ```ts
  const globalForTurns = globalThis as unknown as { assistantTurns?: Map<string, TurnContext> }
  if (!globalForTurns.assistantTurns) globalForTurns.assistantTurns = new Map()
  ```
  Siga o mesmo padrão. O app roda num único processo Node (`next start`/`next dev`), então uma
  trava em memória basta.
- O cliente (`src/hooks/assistant/index.ts`) já mostra a mensagem de `error` de respostas
  não-OK? Confira como ele trata o 409 de "pendente" e reaproveite.

## Comandos

| Para quê | Comando | Esperado |
|---|---|---|
| Tudo | `bun run check` | exit 0 |

## Escopo

**Pode mexer**: `src/lib/assistant/bridge.ts`, `src/lib/assistant/run.ts`,
`src/app/api/assistant/conversations/[id]/messages/route.ts`; criar `src/lib/assistant/bridge.test.ts`.

**Não mexer**: a UI do painel, o schema do Prisma.

## Git

Não commitar nem fazer stash/checkout.

## Passos

### Passo 1: Trava por conversa em `bridge.ts`

```ts
const globalForBusy = globalThis as unknown as { assistantBusy?: Set<string> }
if (!globalForBusy.assistantBusy) globalForBusy.assistantBusy = new Set()
const busy = globalForBusy.assistantBusy

/** Marca a conversa como ocupada; false se já havia um turno rodando nela */
export function claimConversation(conversationId: string) {
	if (busy.has(conversationId)) return false
	busy.add(conversationId)
	return true
}

export function releaseConversation(conversationId: string) {
	busy.delete(conversationId)
}
```

### Passo 2: A rota de mensagens usa a trava

Em `messages/route.ts`, **antes** de contar as propostas pendentes:
```ts
if (!claimConversation(id)) {
	return NextResponse.json({ error: 'O assistente ainda está respondendo nesta conversa' }, { status: 409 })
}
```
Todo `return` entre o `claim` e o `ndjsonResponse` precisa chamar `releaseConversation(id)`
antes (o 409 de pendente, e erros de validação se vierem depois). Prefira pôr o `claim` logo
antes do `count` de pendentes, depois da validação do corpo.

### Passo 3: O turno libera a trava ao terminar

Em `runTurn`, no `finally`, chame `releaseConversation(conversationId)`. Para a primeira
mensagem (rota POST de conversas), chamar `claimConversation(conversation.id)` antes de
`runTurn` também, para o caso de o cliente mandar a segunda pergunta antes da primeira acabar.

**Verifique**: `bun run typecheck` → exit 0.

### Passo 4: Testes

`bridge.test.ts` (modelo: `src/lib/assistant/tools.test.ts`):
- `claimConversation('c1')` → `true`; de novo → `false`;
- depois de `releaseConversation('c1')` → `true` de novo;
- `claimConversation('c2')` não é afetado por `c1`.
Limpe com `releaseConversation` no fim de cada teste.

**Verifique**: `bun test src/lib/assistant` → todos passam.

## Critérios de pronto

- [ ] `bun run check` sai com 0
- [ ] `grep -n "releaseConversation" src/lib/assistant/run.ts` → 1 linha dentro do `finally`
- [ ] `git status` mostra só arquivos do escopo (e `plans/README.md`)
- [ ] Linha do plano 019 atualizada em `plans/README.md`

## Condições de PARADA

- O app rodar em mais de um processo (ex.: cluster, vários workers): a trava em memória não basta.
- `runTurn` não tiver mais um `finally` que sempre roda.

## Notas de manutenção

- Se o servidor reiniciar no meio de um turno, a trava some junto (está em memória): correto.
- Fora deste plano: a corrida em que um turno em segundo plano cria uma proposta PENDING logo
  depois da checagem fica resolvida de quebra, porque não há segundo turno.
