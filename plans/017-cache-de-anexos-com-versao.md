# Plano 017: Anexos marcados como "não é extrato" são relidos quando os leitores mudam

> **Instruções ao executor**: siga este plano passo a passo. Rode cada comando de verificação
> e confirme o resultado esperado antes do próximo passo. Se acontecer algo da seção
> "Condições de PARADA", pare e reporte — não improvise. Ao terminar, atualize a linha deste
> plano em `plans/README.md`.
>
> **Checagem de deriva (rode primeiro)**: `git diff --stat 00ac905 -- src/lib/email/statement-status.ts`
> O plano 014 muda a chamada de `downloadAttachments` neste arquivo; isso é esperado.

## Status

- **Prioridade**: P1
- **Esforço**: S
- **Risco**: LOW (só muda o que fica guardado; pior caso é reler um anexo)
- **Depende de**: plans/014-anexo-so-de-extrato.md (mexe no mesmo arquivo; rode depois)
- **Categoria**: bug
- **Planejado em**: commit `00ac905`, 2026-11-30

## Por que isso importa

O botão "Buscar extratos no e-mail" lê cada anexo uma vez e guarda o resultado na tabela
`email_attachment_scan` para sempre. Qualquer erro de leitura (layout não reconhecido, "soma
não bate", erro do pdf.js) é guardado como `not-statement`, e esse cache não tem versão. Os
leitores da Pluxee e da fatura do Itaú foram criados há pouco: extratos desses tipos que
chegaram antes ficam para sempre no grupo "outros", sem seleção, e o usuário não os importa.
Depois deste plano, cada resultado guardado leva a versão dos leitores; ao subir a versão,
tudo é relido na próxima busca.

## Estado atual

`src/lib/email/statement-status.ts`:
- O tipo `Content` (~linha 12) é o que fica no JSON:
  `statement | payslip | { kind: 'password' | 'needs-info' | 'not-statement' | 'unreadable' }`.
- `fromJson(value)` (~linha 37) converte sem checar nada:
  ```ts
  function fromJson(value: unknown): Content {
  	const content = value as Content & { competence?: string | Date }
  	if (content.kind === 'payslip') return { ...content, competence: new Date(content.competence) }
  	return content
  }
  ```
- `readContent` (~linha 43): no `catch`, tudo que não é `PdfPasswordError` nem
  `MissingAccountInfoError` vira `{ kind: 'not-statement' }`. Os leitores lançam `Error`
  genérico para "layout não reconhecido", então não dá para separar "não é extrato" de "leitor
  falhou"; por isso a solução é por versão.
- `loadScans(userId, ids)` (~linha 126) lê a tabela e devolve `Map<attachmentId, Content>`.
- `checkAttachments` (~linha 150) só relê o que não está no mapa e grava com
  `prisma.emailAttachmentScan.upsert({ ..., create: { userId, attachmentId: id, content }, update: { content, scannedAt: new Date() } })`.
  `unreadable` não é gravado.
- Tabela (`prisma/schema/email.prisma`, modelo `EmailAttachmentScan`): `content Json`. **Não**
  precisa de migração: a versão vai dentro do JSON.

## Comandos

| Para quê | Comando | Esperado |
|---|---|---|
| Tudo | `bun run check` | exit 0 |

## Escopo

**Pode mexer**: `src/lib/email/statement-status.ts`; criar `src/lib/email/statement-status.test.ts`.

**Não mexer**: `prisma/schema/*` (sem migração), `inbox.ts`, os leitores em `src/lib/statements/`.

## Git

Não commitar nem fazer stash/checkout.

## Passos

### Passo 1: Versão dos leitores

No topo de `statement-status.ts`:
```ts
/**
 * Suba este número sempre que um leitor de extrato ou holerite for criado ou corrigido:
 * os anexos já lidos com outra versão são lidos de novo na próxima busca
 */
export const SCAN_VERSION = 2
```

### Passo 2: Gravar e ler com a versão

- Ao gravar (create e update do upsert), use `content: { ...content, v: SCAN_VERSION }`.
- Troque `fromJson` por uma função exportada que devolve `null` quando a versão não bate:
  ```ts
  /** Conteúdo gravado em JSON; null se foi lido por outra versão dos leitores */
  export function fromJson(value: unknown): Content | null {
  	const content = value as (Content & { v?: number; competence?: string | Date }) | null
  	if (!content || content.v !== SCAN_VERSION) return null
  	const { v: _, ...rest } = content
  	if (rest.kind === 'payslip') return { ...rest, competence: new Date(rest.competence as string) } as Content
  	return rest as Content
  }
  ```
- Em `loadScans`, só ponha no mapa as linhas com `fromJson(...) !== null`. Assim, linhas
  antigas (sem `v`) contam como "não lidas" e são relidas e regravadas (o upsert já cuida).

**Verifique**: `bun run typecheck` → exit 0.

### Passo 3: Testes de `fromJson`

Crie `statement-status.test.ts` (modelo: `src/lib/email/inbox.test.ts`). Importar este módulo
puxa `@/lib/prisma`; se o teste quebrar por isso, mova `SCAN_VERSION` e `fromJson` para um
arquivo novo `src/lib/email/scan-cache.ts` (sem Prisma) e importe de lá nos dois lugares.
Casos:
- `{ kind: 'not-statement' }` sem `v` → `null`;
- `{ kind: 'not-statement', v: SCAN_VERSION - 1 }` → `null`;
- `{ kind: 'not-statement', v: SCAN_VERSION }` → `{ kind: 'not-statement' }` (sem `v`);
- holerite com `competence: '2026-10-01T00:00:00.000Z'` e versão atual → `competence` é `Date`;
- `null` → `null`.

**Verifique**: `bun test src/lib/email` → todos passam, com os 5 novos.

## Critérios de pronto

- [ ] `bun run check` sai com 0
- [ ] `grep -n "SCAN_VERSION" src/lib/email/*.ts` mostra a definição, a gravação e a leitura
- [ ] `git status` mostra só arquivos do escopo (e `plans/README.md`)
- [ ] Linha do plano 017 atualizada em `plans/README.md`

## Condições de PARADA

- `fromJson` for usado fora de `statement-status.ts` (`grep -rn "fromJson" src`).
- O upsert não estiver mais em `checkAttachments` ou a tabela tiver mudado de formato.

## Notas de manutenção

- **Regra para quem mexer nos leitores** (`src/lib/statements/*`, `src/lib/payslips/*`): suba
  `SCAN_VERSION`. Vale anotar isso no README, seção "Desenvolvimento" (fora deste plano).
- Subir a versão faz a próxima busca baixar de novo todos os anexos do período: lento uma vez.
