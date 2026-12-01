# Plano 018: Importar um extrato grava tudo ou nada (conta, transações e tags)

> **Instruções ao executor**: siga este plano passo a passo. Rode cada comando de verificação
> e confirme o resultado esperado antes do próximo passo. Se acontecer algo da seção
> "Condições de PARADA", pare e reporte — não improvise. Ao terminar, atualize a linha deste
> plano em `plans/README.md`.
>
> **Checagem de deriva (rode primeiro)**: `git diff --stat 00ac905 -- src/lib/statements/save.ts src/lib/tags.ts`

## Status

- **Prioridade**: P2
- **Esforço**: S
- **Risco**: MED (mexe no caminho de toda importação; testar importando um arquivo de verdade)
- **Depende de**: nenhum
- **Categoria**: bug
- **Planejado em**: commit `00ac905`, 2026-11-30

## Por que isso importa

`saveStatement` grava a conta, as transações, aplica as regras de tag e, na Pluxee
(vale-alimentação), põe uma tag "fora dos totais", tudo em comandos separados. Se algo falhar
depois de criar as transações (queda do banco, corrida no `upsert` da tag), elas ficam sem a
tag. Na Pluxee isso faz o vale-alimentação contar nos totais, relatório, orçamentos e
sugestões. E importar de novo não conserta: as transações já existem (`skipDuplicates`), então
`created` vem vazio e nenhuma tag é aplicada. Depois deste plano, tudo roda numa transação do
banco, e a tag da conta separada também é aplicada a transações antigas da conta que estejam sem ela.

## Estado atual

- `src/lib/statements/save.ts` (arquivo inteiro, ~57 linhas): `saveStatement(userId, statement)`
  faz, em sequência e fora de transação:
  1. `prisma.bankAccount.upsert(...)`;
  2. `prisma.bankAccount.update(...)` do saldo, se o arquivo for mais novo;
  3. `const created = await prisma.transaction.createManyAndReturn({ data, skipDuplicates: true, select: { id: true } })`;
  4. `await applyTagRules({ userId, transactionIds: created.map((tx) => tx.id) })`;
  5. se `statement.separateTag && created.length > 0`: `prisma.tag.upsert(...)` com
     `excludeFromTotals: true` e `prisma.transactionTag.createMany({ data: created.map(...), skipDuplicates: true })`;
  6. `prisma.transaction.count(...)` das novas sem tag (`untagged`).
  Comentário importante a manter: "Regras de tag valem só para as transações novas: uma tag
  removida à mão não volta".
- `src/lib/tags.ts` (~linha 31): `applyTagRules({ userId, ruleIds?, transactionIds? })` usa o
  `prisma` global (`tagRule.findMany`, `transaction.findMany`, `transactionTag.createMany`).
  É usado também pela rota de criar regra (`grep -rn "applyTagRules" src`).
- Único chamador de `saveStatement`: `src/app/api/finance/import/route.ts:99`.
- Prisma 7 com adapter `pg` (`src/lib/prisma.ts`). Transação interativa:
  `prisma.$transaction(async (tx) => { ... }, { timeout: 30_000 })`. O tipo do cliente da
  transação é `Prisma.TransactionClient`, importado do cliente gerado — veja como
  `src/app/api/assistant/mcp/route.ts` importa `Prisma` (`'../../../../../prisma/generated/client'`)
  e procure um alias melhor com `grep -rn "generated/client" src | head`.

## Comandos

| Para quê | Comando | Esperado |
|---|---|---|
| Tudo | `bun run check` | exit 0 |

## Escopo

**Pode mexer**: `src/lib/statements/save.ts`, `src/lib/tags.ts`.

**Não mexer**: a rota de importação (a resposta fica igual), o schema do Prisma, `extratos/`.

## Git

Não commitar nem fazer stash/checkout.

## Passos

### Passo 1: `applyTagRules` aceita um cliente de transação

Acrescente `db?: Prisma.TransactionClient` em `ApplyRulesOptions` e use
`const client = db ?? prisma` nas três chamadas. Os chamadores atuais continuam iguais.

**Verifique**: `bun run typecheck` → exit 0.

### Passo 2: `saveStatement` dentro de `prisma.$transaction`

Envolva os passos 1 a 6 em `prisma.$transaction(async (tx) => { ... }, { timeout: 30_000 })`,
trocando `prisma.` por `tx.` e passando `db: tx` para `applyTagRules`. Devolva o mesmo objeto
`{ account, imported, duplicates, untagged }`.

**Verifique**: `bun run typecheck` → exit 0.

### Passo 3: A tag da conta separada vale para a conta toda

Troque a condição `statement.separateTag && created.length > 0` por só `statement.separateTag`,
e aplique a tag a **todas** as transações da conta que ainda não têm essa tag:
```ts
const missing = await tx.transaction.findMany({
	where: { accountId: account.id, tags: { none: { tagId: tag.id } } },
	select: { id: true },
})
```
e use `missing` no `createMany`. Mantenha o `upsert` da tag com `update: {}` (a escolha do
usuário sobre "fora dos totais" fica). Comente: "Inclui transações antigas que ficaram sem a
tag (importação interrompida antes)".

**Atenção**: isso recoloca a tag se o usuário a tiver tirado à mão de uma transação da Pluxee.
É aceitável porque a conta inteira é separada; deixe isso no comentário.

**Verifique**: `bun run check` → exit 0.

### Passo 4: Conferência manual

Com o banco local e `bun run dev`, importe de novo um extrato já importado (qualquer um que o
dono tenha à mão; **não abra a pasta `extratos/`** por conta própria — peça ao dono). Esperado:
resposta com `imported: 0` e o mesmo número de duplicatas de antes, sem erro.

## Teste automatizado

Não há testes com banco neste repositório (os testes são puros, `bun test`). Não crie
infraestrutura de banco de teste neste plano.

## Critérios de pronto

- [ ] `bun run check` sai com 0
- [ ] `grep -n "\$transaction" src/lib/statements/save.ts` → 1 linha
- [ ] `grep -n "created.length > 0" src/lib/statements/save.ts` → nenhuma linha
- [ ] `git status` mostra só `save.ts` e `tags.ts` (e `plans/README.md`)
- [ ] Linha do plano 018 atualizada em `plans/README.md`

## Condições de PARADA

- O adapter `pg` do Prisma 7 não suportar transação interativa (erro em tempo de execução).
- Importar um extrato grande (centenas de linhas) passar do `timeout` de 30 s.
- Outro chamador de `applyTagRules` quebrar no typecheck.

## Notas de manutenção

- Qualquer gravação nova na importação (ex.: notificação de "importado") deve entrar no mesmo
  `tx`, ou ficar depois da transação se puder falhar sem problema.
