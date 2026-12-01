# Plano 014: As rotas de e-mail só baixam anexos de extrato (OFX, CSV, PDF)

> **Instruções ao executor**: siga este plano passo a passo. Rode cada comando de verificação
> e confirme o resultado esperado antes do próximo passo. Se acontecer algo da seção
> "Condições de PARADA", pare e reporte — não improvise. Ao terminar, atualize a linha deste
> plano em `plans/README.md`.
>
> **Checagem de deriva (rode primeiro)**: `git diff --stat 00ac905 -- src/lib/email/inbox.ts src/lib/email/inbox.test.ts src/app/api/finance/email-statements`
> Se algum arquivo mudou, compare os trechos de "Estado atual" com o código; se não baterem, PARE.

## Status

- **Prioridade**: P1
- **Esforço**: S
- **Risco**: LOW
- **Depende de**: nenhum
- **Categoria**: security
- **Planejado em**: commit `00ac905`, 2026-11-30

## Por que isso importa

O app lê o Gmail do usuário por IMAP para achar extratos anexados. As rotas
`GET /api/finance/email-statements/attachment?id=<uid>:<parte>` e
`POST /api/finance/email-statements/check` aceitam **qualquer** `uid:parte` que tenha o formato
certo e baixam essa parte da pasta "Todos os e-mails". Nada confere se a parte é mesmo um anexo
`.ofx/.csv/.pdf`. Quem tiver uma sessão do app (inclusive roubada) consegue, variando o uid,
ler o corpo de qualquer e-mail: códigos de banco, links de redefinição de senha etc. A sessão
do app de finanças vira acesso de leitura ao Gmail inteiro. Depois deste plano, o download só
acontece se a parte pedida for um dos anexos que `findStatementParts` reconhece naquela mensagem.

## Estado atual

- `src/lib/email/inbox.ts` — cliente IMAP.
  - `findStatementParts(node)` (~linha 61) percorre o `bodyStructure` e devolve
    `{ part, fileName, size }[]` só para anexos com extensão `.ofx`, `.csv` ou `.pdf`.
  - `download(client, uid, part)` (~linha 140) baixa sem conferir nada:
    ```ts
    async function download(client: ImapFlow, uid: number, part: string) {
    	const result = await client.download(String(uid), part, {
    		uid: true,
    		maxBytes: MAX_ATTACHMENT_SIZE + 1,
    	})
    	if (!result.content) return null
    	...
    	return { fileName: result.meta?.filename ?? 'anexo', content: Buffer.concat(chunks) }
    }
    ```
  - `downloadAttachment(uid, part)` e `downloadAttachments(ids, onContent)` chamam `download`.
    O segundo já trata `null` como "anexo sumido" (passa `null` para `onContent`).
  - A listagem já busca a estrutura assim (~linha 100):
    ```ts
    for await (const message of client.fetch(recent, { envelope: true, bodyStructure: true, internalDate: true }, { uid: true })) {
    ```
- `src/app/api/finance/email-statements/attachment/route.ts` — devolve 404 quando
  `downloadAttachment` retorna `null`. Não precisa mudar.
- `src/app/api/finance/email-statements/check/route.ts` — recebe `{ id, fileName }[]`; o
  `fileName` vem do navegador e é usado para escolher o leitor
  (`src/lib/email/statement-status.ts`, `readContent(buffer, names.get(id))`).
- Testes existentes: `src/lib/email/inbox.test.ts` testa `findStatementParts` e
  `parseAttachmentId` com estruturas inventadas — use como modelo.
- Convenções: comentários e mensagens em pt-BR; tabs; aspas simples; sem ponto e vírgula
  (Biome). Funções puras ficam exportadas para teste.

## Comandos

| Para quê | Comando | Esperado |
|---|---|---|
| Tudo | `bun run check` | exit 0 |
| Só estes testes | `bun test src/lib/email/inbox.test.ts` | tudo passa |

## Escopo

**Pode mexer**: `src/lib/email/inbox.ts`, `src/lib/email/inbox.test.ts` e, só no passo 3,
a chamada de `downloadAttachments` em `src/lib/email/statement-status.ts`.

**Não mexer**: as rotas em `src/app/api/finance/email-statements/` (o contrato fica igual),
o resto de `statement-status.ts` (o plano 017 mexe nele), `.env`, a pasta `extratos/`, `src/components/ui/`.

## Git

Não commitar nem fazer stash/checkout: o dono commita. Há trabalho não commitado de outras
sessões na árvore.

## Passos

### Passo 1: Função pura que decide se a parte é um anexo de extrato

Em `inbox.ts`, exporte:
```ts
/** A parte pedida é um dos anexos de extrato da mensagem? Devolve o nome do arquivo ou null */
export function statementPartOf(node: MessageStructureObject | undefined, part: string) {
	return findStatementParts(node).find((found) => found.part === part) ?? null
}
```

**Verifique**: `bun run typecheck` → exit 0.

### Passo 2: `download` confere a estrutura antes de baixar

No começo de `download`, busque a estrutura da mensagem e recuse partes que não sejam anexo:
```ts
const message = await client.fetchOne(String(uid), { bodyStructure: true }, { uid: true })
const attachment = message ? statementPartOf(message.bodyStructure, part) : null
if (!attachment) return null
```
e use `attachment.fileName` como nome do arquivo devolvido (em vez de `result.meta?.filename`).
`fetchOne` existe no imapflow 2.x (confira em `node_modules/imapflow/lib/imap-flow.d.ts` ou
`.../dist/*.d.ts`); ele devolve `false` quando a mensagem não existe.

**Verifique**: `bun run typecheck` → exit 0.

### Passo 3: O check usa o nome do servidor, não o do navegador

`downloadAttachments` passa só o conteúdo para `onContent`. Mude a assinatura para
`onContent(id, file: { fileName: string; content: Buffer } | null)` e ajuste a única chamada
em `src/lib/email/statement-status.ts` (`checkAttachments`) para usar `file?.fileName` no lugar
de `names.get(id)` e `file?.content` no lugar de `buffer`.
**Exceção de escopo autorizada**: esta é a única alteração permitida em `statement-status.ts`.

**Verifique**: `bun run typecheck` → exit 0; `grep -n "names.get" src/lib/email/statement-status.ts` → nenhuma linha.

### Passo 4: Testes

Em `inbox.test.ts`, acrescente testes de `statementPartOf` com uma estrutura inventada
(mesmo formato dos testes de `findStatementParts` que já existem):
- parte de um PDF anexo → devolve `{ part, fileName: 'extrato.pdf', ... }`;
- parte `1` (corpo de texto, sem filename) → `null`;
- parte de uma imagem `foto.jpg` → `null`;
- parte inexistente `9.9` → `null`;
- estrutura `undefined` → `null`.

**Verifique**: `bun test src/lib/email/inbox.test.ts` → todos passam, incluindo os 5 novos.

## Critérios de pronto

- [ ] `bun run check` sai com 0
- [ ] `grep -n "statementPartOf" src/lib/email/inbox.ts` mostra a definição e o uso em `download`
- [ ] `git status` mostra modificados só `inbox.ts`, `inbox.test.ts`, `statement-status.ts` (e `plans/README.md`)
- [ ] Linha do plano 014 atualizada em `plans/README.md`

## Condições de PARADA

- `client.fetchOne` não existir na versão instalada do imapflow, ou tiver outra assinatura.
- O trecho de `download` não bater com o "Estado atual".
- Precisar mudar o formato do id (`<uid>:<parte>`) ou a resposta das rotas.

## Notas de manutenção

- Cada download agora faz um `FETCH BODYSTRUCTURE` a mais na mesma conexão: custo pequeno.
- Se um dia aceitar outro formato de arquivo, o filtro fica só em `ACCEPTED_EXTENSIONS`.
- Fora deste plano: lista de remetentes permitidos e checagem de "magic bytes" antes de ler o
  PDF (defesa em profundidade; anotado no índice como não planejado).
