# Plano 016: O cartão de confirmação do assistente mostra o que vai mudar de verdade

> **Instruções ao executor**: siga este plano passo a passo. Rode cada comando de verificação
> e confirme o resultado esperado antes do próximo passo. Se acontecer algo da seção
> "Condições de PARADA", pare e reporte — não improvise. Ao terminar, atualize a linha deste
> plano em `plans/README.md`.
>
> **Checagem de deriva (rode primeiro)**: `git diff --stat 00ac905 -- src/lib/assistant src/app/api/assistant`
> Se algum arquivo mudou, compare os trechos de "Estado atual" com o código; se não baterem, PARE.
> Os planos 019 e 020 também mexem em `src/lib/assistant/run.ts`: rode um de cada vez.

## Status

- **Prioridade**: P1
- **Esforço**: M
- **Risco**: LOW (muda o texto do cartão; o que é gravado e aplicado continua igual)
- **Depende de**: nenhum (rodar antes de 019/020 evita conflito em `run.ts`)
- **Categoria**: security
- **Planejado em**: commit `00ac905`, 2026-11-30

## Por que isso importa

O assistente propõe alterações (aporte em meta, tags, orçamento, conta paga, dívida nova) e o
usuário confirma num cartão. A promessa do app é "nada muda sem você confirmar". Mas o texto do
cartão é montado com nomes que **o próprio modelo escreve** (`goalName`, `tagName`, `tagNames`,
`transactionLabel`, `debtName`), enquanto a alteração usa os **ids**. Nada confere uns contra os
outros. Um engano do modelo, ou um texto plantado na descrição de uma transação, gera um cartão
"Marcar 'Netflix' como paga" que na verdade mexe em outra dívida. Além disso, alguns campos
aplicados nem aparecem no cartão (`pattern`, `dueDay`, `paidBefore` da dívida; `date`, `note` do
aporte). Depois deste plano, o servidor busca os nomes reais pelos ids (só do usuário dono),
recusa ids desconhecidos e mostra todos os campos que serão aplicados.

## Estado atual

- `src/lib/assistant/tools.ts` — ferramentas do assistente.
  ```ts
  // ~linha 71
  interface ToolDef<S extends z.ZodType> {
  	description: string
  	kind: 'read' | 'write'
  	schema: S
  	/** Só nas de escrita: o que será feito, em português, para o usuário confirmar */
  	summary?: (input: z.infer<S>) => string
  	run: (input: z.infer<S>, ctx: ToolContext) => Promise<string>
  }
  ```
  Ferramentas de escrita e os campos "de exibição" que vêm do modelo:
  | Ferramenta | id usado | nome vindo do modelo |
  |---|---|---|
  | `add_goal_contribution` | `goalId` | `goalName` |
  | `set_tag_budget` | `tagId` | `tagName` |
  | `add_tag_rule` | `tagId` | `tagName` |
  | `set_transaction_tags` | `transactionId`, `tagIds` | `transactionLabel`, `tagNames` |
  | `set_bill_status` | `debtId` | `debtName` |
  | `create_tag`, `create_debt`, `create_goal`(se existir) | — | — (criam algo novo) |

  Exemplo (~linha 171):
  ```ts
  add_goal_contribution: tool({
  	kind: 'write',
  	schema: z.object({
  		goalId: z.string(),
  		goalName: z.string().describe('Nome da meta, para mostrar na confirmação'),
  		amount: z.number().refine((value) => value !== 0),
  		date: day.optional().describe('Padrão: hoje'),
  		note: z.string().max(120).optional(),
  	}),
  	summary: (input) =>
  		`${input.amount > 0 ? 'Guardar' : 'Retirar'} ${formatCurrency(Math.abs(input.amount))} ${input.amount > 0 ? 'na' : 'da'} meta "${input.goalName}"`,
  	run: ({ goalId, goalName: _, ...body }, ctx) => callRoute(...),
  }),
  ```
- `src/app/api/assistant/mcp/route.ts` (~linhas 55-80): quando uma ferramenta de escrita é
  chamada, valida com `tool.schema.safeParse`, monta `const summary = tool.summary?.(input.data) ?? name`
  e grava um `assistantMessage` com `role: 'ACTION'`, `content: summary`, `toolInput: input.data`,
  `status: 'PENDING'`. O cartão mostra `content`.
- `src/lib/assistant/bridge.ts` — `TurnContext { conversationId, tool, onTool, onAction }`;
  **não tem `userId`**. `openTurn` é chamado em `src/lib/assistant/run.ts` (`runTurn`, ~linha 86).
  `runTurn` é chamado em `src/app/api/assistant/conversations/route.ts` (POST) e
  `src/app/api/assistant/conversations/[id]/messages/route.ts` (POST); os dois têm
  `session.user.id` à mão.
- A rota de confirmar (`.../actions/[actionId]/route.ts:51`) revalida `action.toolInput` com
  `tool.schema.safeParse`. O zod v4 descarta chaves desconhecidas em `z.object`, então
  propostas antigas que ainda têm `goalName` etc. continuam válidas.
- Modelos (todos com `userId` e `name`): `Goal` (`prisma/schema/goals.prisma`), `Tag`
  (`tags.prisma`), `Debt` (`debts.prisma`). `Transaction` pertence ao usuário via
  `account.userId` e tem `description`, `date`, `amount`.
- Testes: `src/lib/assistant/tools.test.ts` tem o teste
  `'resumo em português com valor formatado'` que chama `summary` com `goalName` — vai mudar.
- Convenções: pt-BR, tabs, aspas simples, sem ponto e vírgula. Dinheiro formatado com
  `formatCurrency` de `@/lib/format`; datas `YYYY-MM-DD` mostradas como `DD/MM/YYYY`
  (veja se `src/lib/format.ts` tem um helper de data; use-o se existir).

## Comandos

| Para quê | Comando | Esperado |
|---|---|---|
| Tudo | `bun run check` | exit 0 |
| Testes do assistente | `bun test src/lib/assistant` | tudo passa |

## Escopo

**Pode mexer**: `src/lib/assistant/tools.ts`, `src/lib/assistant/tools.test.ts`,
`src/lib/assistant/bridge.ts`, `src/lib/assistant/run.ts` (só para repassar `userId`),
`src/app/api/assistant/mcp/route.ts`, `src/app/api/assistant/conversations/route.ts` e
`.../conversations/[id]/messages/route.ts` (só para passar `userId` ao `runTurn`).

**Não mexer**: as rotas de finanças chamadas por `run` (o que é aplicado fica igual), o
schema do Prisma (sem migração), a UI do cartão.

## Git

Não commitar nem fazer stash/checkout.

## Passos

### Passo 1: `userId` no turno

Acrescente `userId: string` em `TurnContext` (`bridge.ts`) e nas opções de `runTurn`
(`run.ts`), repassando para `openTurn`. Passe `session.user.id` nas duas rotas que chamam
`runTurn`.

**Verifique**: `bun run typecheck` → exit 0.

### Passo 2: Nova forma de montar o resumo

Em `ToolDef`, troque `summary` por duas funções:
```ts
/** Só nas de escrita: busca no banco os nomes dos ids (do usuário). null = algum id não existe */
names?: (input: z.infer<S>, userId: string) => Promise<Record<string, string> | null>
/** Só nas de escrita: o que será feito, em português, com os nomes reais vindos de `names` */
summary?: (input: z.infer<S>, names: Record<string, string>) => string
```
Para cada ferramenta com id, escreva `names` com `prisma` (importe de `@/lib/prisma`),
sempre filtrando pelo dono, por exemplo:
```ts
names: async ({ goalId }, userId) => {
	const goal = await prisma.goal.findFirst({ where: { id: goalId, userId }, select: { name: true } })
	return goal ? { goal: goal.name } : null
},
```
- `set_transaction_tags`: busque a transação com `where: { id, account: { userId } }` e monte o
  rótulo `"<descrição>" de DD/MM/AAAA, R$ x` a partir do banco; busque as tags com
  `findMany({ where: { id: { in: tagIds }, userId } })` e devolva `null` se vierem menos tags
  que `tagIds.length`. Mostre as tags na ordem de `tagIds`.
- Remova dos schemas os campos `goalName`, `tagName`, `tagNames`, `transactionLabel`,
  `debtName` (e do destructuring em `run`, como `goalName: _`).
- Mostre todos os campos aplicados:
  - `add_goal_contribution`: acrescente a data (se vier) e a observação (se vier).
  - `create_debt`: acrescente o dia de vencimento (se houver), as parcelas já pagas (se > 0) e
    `identificada no extrato por "<pattern>"`.

**Verifique**: `bun run typecheck` → exit 0;
`grep -nE "goalName|tagName|tagNames|transactionLabel|debtName" src/lib/assistant/tools.ts` → nenhuma linha.

### Passo 3: O servidor MCP usa os nomes reais

Em `mcp/route.ts`, no ramo `tool.kind === 'write'`, antes de gravar:
```ts
const names = tool.names ? await tool.names(input.data, turn.userId) : {}
if (names === null) {
	return rpcResult(message.id, toolText('Algum id não existe ou não é deste usuário. Consulte de novo com as ferramentas de leitura.', true))
}
const summary = tool.summary?.(input.data, names) ?? name
```

**Verifique**: `bun run typecheck` → exit 0.

### Passo 4: Testes

Em `tools.test.ts`:
- Atualize `'resumo em português com valor formatado'` para chamar
  `tool?.summary?.(input, { goal: 'Viagem' })` com `input` sem `goalName`. Esperado:
  `'Guardar R$ 250,00 na meta "Viagem"'`.
- Novo: `summary` de `create_debt` contém o `pattern`.
- Novo: `summary` de `add_goal_contribution` com `note: 'bônus'` contém `bônus`.
- Novo: o schema de `set_transaction_tags` aceita `{ transactionId: 't1', tagIds: [] }` (sem
  campos de nome) e descarta `tagNames` se vier.
- Novo: toda ferramenta de escrita cujo schema tem um campo terminado em `Id`/`Ids` tem `names`.
(`names` usa o banco; não teste com banco aqui.)

**Verifique**: `bun test src/lib/assistant` → todos passam.

## Critérios de pronto

- [ ] `bun run check` sai com 0
- [ ] O grep do passo 2 não acha nada
- [ ] `grep -n "turn.userId" src/app/api/assistant/mcp/route.ts` → pelo menos 1 linha
- [ ] `git status` mostra só arquivos do escopo (e `plans/README.md`)
- [ ] Linha do plano 016 atualizada em `plans/README.md`

## Condições de PARADA

- Algum modelo citado não tiver `userId` direto (nem via `account`).
- O texto do system prompt do assistente (`src/lib/assistant/agent.ts`) mandar o modelo
  preencher os campos de nome de um jeito que dependa deles para outra coisa além do resumo.
- A tela do cartão (`assistant-panel.tsx`) usar `toolInput.goalName` etc. diretamente
  (`grep -rn "goalName\|tagNames\|debtName" "src/app/(pages)"` deve vir vazio).

## Notas de manutenção

- Toda ferramenta de escrita nova precisa de `names` se receber ids; o teste do passo 4 cobra isso.
- O nome é lido na hora da proposta. Se o usuário renomear a meta antes de confirmar, o cartão
  mostra o nome antigo; aceitável.
- Relacionado e fora deste plano: limite de propostas por turno e expiração de propostas
  antigas (ver índice, "não planejados").
