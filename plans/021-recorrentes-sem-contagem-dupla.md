# Plano 021: Na página Recorrentes, cada pagamento conta para uma conta só

> **Instruções ao executor**: siga este plano passo a passo. Rode cada comando de verificação
> e confirme o resultado esperado antes do próximo passo. Se acontecer algo da seção
> "Condições de PARADA", pare e reporte — não improvise. Ao terminar, atualize a linha deste
> plano em `plans/README.md`.
>
> **Checagem de deriva (rode primeiro)**: `git diff --stat 00ac905 -- src/app/api/finance/recurring/route.ts src/lib/debts/match.ts`
> Atenção: no momento do planejamento, `src/lib/recurring.ts` tinha mudanças não commitadas de
> outra tarefa. Este plano **não** mexe nele.

## Status

- **Prioridade**: P2
- **Esforço**: S
- **Risco**: LOW (os números da página Recorrentes podem mudar; é a intenção)
- **Depende de**: nenhum
- **Categoria**: bug
- **Planejado em**: commit `00ac905`, 2026-11-30

## Por que isso importa

As contas cadastradas acham seus pagamentos procurando um trecho da descrição (`pattern`, ex.
`"telefonica|vivo-rj"`). A página de Dívidas já usa `assignPayments`, que dá cada transação a
**uma** dívida só (a de padrão mais longo que casar). A página Recorrentes não usa: filtra as
saídas por cada padrão separadamente. Com as contas "vivo" e "telefonica|vivo-rj", o mesmo
pagamento entra no histórico, na média e no "pago este mês" das duas. Uma compra parcelada
cujo padrão casa com uma conta também conta como pagamento dela. Resultado: as duas páginas
mostram números diferentes, e Recorrentes infla os totais do mês. Depois deste plano, as duas
usam a mesma regra.

## Estado atual

- `src/app/api/finance/recurring/route.ts`:
  - Carrega em paralelo (~linha 21): `transactions`, `expenses = loadExpenses(userId, since)`,
    `debts` só com `kind: { in: ['FIXED', 'RECURRING'] }` (com `id, name, kind, amount, dueDay,
    pattern, statusOverrides`), `latest` e `cards`.
  - Monta as contas (~linha 56):
    ```ts
    // Contas já cadastradas: o padrão da dívida junta os nomes diferentes da mesma empresa
    // ("telefonica|vivo-rj"); o histórico vem do extrato inteiro, não só desde o cadastro
    const bills = debts.map((debt) => {
    	const patterns = splitPattern(debt.pattern)
    	const payments = expenses.filter((tx) => patterns.some((pattern) => tx.text.includes(pattern)))
    	const history = billHistory(payments, today, { dueDay: debt.dueDay })
    	...
    ```
  - `suggestBills(..., debts.map((debt) => debt.pattern))` no fim: os padrões passados são só
    das contas fixas/recorrentes. **Mantenha assim.**
- `src/lib/debts/match.ts` (~linha 62):
  ```ts
  export function assignPayments(
  	debts: { id: string; startMonth: Date; pattern: string }[],
  	expenses: Expense[],
  ) // → Map<debtId, Set<transactionId>>
  ```
  Ignora transações anteriores a `monthStart(debt.startMonth)` e, em empate de tamanho, fica
  com a primeira dívida da lista. `Expense` tem `id`.
- **Detalhe importante**: o comentário da rota diz que o histórico vem "do extrato inteiro, não
  só desde o cadastro". Para manter isso nas contas fixas/recorrentes, passe
  `startMonth: new Date(0)` para elas; para as parceladas, use o `startMonth` real (assim a
  parcela só "rouba" pagamentos a partir do início dela).
- Testes existentes de `assignPayments`: `src/lib/debts/match.test.ts`.

## Comandos

| Para quê | Comando | Esperado |
|---|---|---|
| Tudo | `bun run check` | exit 0 |
| Testes de dívidas | `bun test src/lib/debts` | tudo passa |

## Escopo

**Pode mexer**: `src/app/api/finance/recurring/route.ts`, `src/lib/debts/match.test.ts`.

**Não mexer**: `src/lib/recurring.ts` (outra tarefa em andamento), `src/lib/debts/match.ts`
(a regra já está certa), `overview.ts`, a UI.

## Git

Não commitar nem fazer stash/checkout.

## Passos

### Passo 1: Carregar também as parceladas

No `Promise.all`, acrescente uma consulta:
```ts
// Parceladas não aparecem aqui, mas disputam os pagamentos (ex.: compra parcelada na mesma loja)
prisma.debt.findMany({
	where: { userId, kind: 'INSTALLMENT' },
	select: { id: true, startMonth: true, pattern: true },
}),
```

### Passo 2: Dividir os pagamentos com `assignPayments`

Antes de `const bills = ...`:
```ts
// Cada pagamento fica com uma conta só (a de padrão mais longo), como na página de Dívidas
const owned = assignPayments(
	[
		...debts.map((debt) => ({ id: debt.id, startMonth: new Date(0), pattern: debt.pattern })),
		...installments,
	],
	expenses,
)
```
e troque o filtro por:
```ts
const mine = owned.get(debt.id) ?? new Set<string>()
const payments = expenses.filter((tx) => mine.has(tx.id))
```
Importe `assignPayments` de `@/lib/debts/match`. Se `splitPattern` ficar sem uso, remova o import.
Atualize o comentário acima de `bills` para mencionar a divisão.

**Verifique**: `bun run check` → exit 0.

### Passo 3: Teste do caso que motivou o plano

Em `match.test.ts`, se ainda não existir, acrescente um teste de `assignPayments` com duas
dívidas `startMonth: new Date(0)`, padrões `'vivo'` e `'telefonica|vivo-rj'`, e uma saída com
texto `'pagamento vivo-rj fatura'`: o id da transação aparece só no conjunto da segunda
(padrão mais longo). Use o formato de `Expense` dos testes que já existem no arquivo.

**Verifique**: `bun test src/lib/debts` → todos passam.

## Critérios de pronto

- [ ] `bun run check` sai com 0
- [ ] `grep -n "assignPayments" src/app/api/finance/recurring/route.ts` → import e uso
- [ ] `grep -n "patterns.some" src/app/api/finance/recurring/route.ts` → nenhuma linha
- [ ] `git status` mostra só os 2 arquivos do escopo (e `plans/README.md`)
- [ ] Linha do plano 021 atualizada em `plans/README.md`

## Condições de PARADA

- A assinatura de `assignPayments` for diferente da descrita.
- O modelo `Debt` não tiver `startMonth` (confira em `prisma/schema/debts.prisma`).

## Notas de manutenção

- Relacionado e fora deste plano: "importado até" é calculado de três jeitos (e-mails, Dívidas,
  Recorrentes) e as sugestões de contas existem em dois motores (`debts/suggestions.ts` e
  `recurring.ts#suggestBills`). Ver índice.
