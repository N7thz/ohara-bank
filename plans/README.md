# Planos de implementação

Gerados pela skill `improve` em 2026-11-14, a partir do commit `84bba39` mais a árvore de
trabalho não commitada daquele momento. Execute na ordem abaixo, a menos que as dependências
digam outra coisa. Cada executor: leia o plano inteiro antes de começar, respeite as
"Condições de PARADA" e atualize a sua linha ao terminar.

Regras que valem para todos os planos:
- Não commitar, não fazer stash nem checkout sem instrução do dono (há trabalho não commitado
  de outras tarefas).
- Nunca abrir `.env` nem a pasta `extratos/` (dados reais); fixtures de teste são inventadas.
- Nunca rodar `biome --write`/`format --write` sobre `src/components/ui/` (gerado pelo shadcn).
- O schema do Prisma fica dividido por domínio em `prisma/schema/*.prisma`.
- Portão de verificação: `bun run check` (criado no plano 001).

## Ordem de execução e status

| Plano | Título | Prioridade | Esforço | Depende de | Status |
|------|-------|----------|--------|------------|--------|
| 001 | Comando único de verificação (`bun run check`) | P1 | S | — | DONE |
| 002 | Testes dos leitores de extrato e do dinheiro | P1 | M | 001 | DONE |
| 003 | Helpers comuns: datas, "fora dos totais", sessão | P2 | M | 001, 002 | DONE |
| 004 | CSV exportado sem fórmulas | P1 | S | 001 | DONE |
| 005 | Corrigir leitores de extrato (sinal, OFX, valores BR) | P1 | S | 002 | DONE |
| 006 | Dívidas sem contagem dupla | P1 | M | 001 | DONE |
| 007 | "Hoje" sempre no horário de Brasília | P2 | M | 003 | DONE |
| 008 | Endurecer o login por código (TOTP) | P2 (P1 se publicado) | M | 001 | DONE |
| 009 | Limites do upload e PDF lido uma vez | P2 | S | 001 | DONE |
| 010 | E-mails sem duplicar e resumos com todas as contas | P2 | M | 001 | DONE |
| 011 | Holerite de 13º/férias guardado | P3 | M | 001 (009 ajuda) | DONE |
| 012 | `.env.example` e README | P2 | S | — | DONE |
| 013 | Desempenho da lista de Transações | P3 | M | 001 (003 ajuda) | DONE |
| 014 | Rotas de e-mail só baixam anexos de extrato | P1 | S | — | DONE (revisado e integrado em `2f86175`) |
| 015 | Assistente sem imagens nem links externos | P1 | S | — | DONE (revisado e integrado em `2f86175`) |
| 016 | Cartão de confirmação mostra o que muda de verdade | P1 | M | — | DONE (revisado e integrado em `2f86175`) |
| 017 | Cache de anexos com versão dos leitores | P1 | S | 014 | DONE (revisado e integrado em `2f86175`) |
| 018 | Importação grava tudo ou nada | P2 | S | — | DONE (revisado e integrado em `2f86175`) |
| 019 | Um turno do assistente por conversa | P2 | S | 016 | DONE (revisado e integrado em `2f86175`) |
| 020 | Falhas do processo `claude` não derrubam o servidor | P2 | S | 019 | DONE (revisado e integrado em `2f86175`) |
| 021 | Recorrentes: cada pagamento para uma conta só | P2 | S | — | DONE (revisado e integrado em `2f86175`) |

Valores de status: TODO | IN PROGRESS | DONE | BLOCKED (com motivo de uma linha) | REJECTED (com justificativa de uma linha)

## Segunda rodada (2026-11-30, commit `00ac905`)

Auditoria do que entrou depois da primeira: assistente, extratos pelo e-mail, Pluxee,
relatório, recorrentes e metas. Planos 014 a 021.

- **014 antes de 017**: os dois mexem em `src/lib/email/statement-status.ts`.
- **016 → 019 → 020**: os três mexem em `src/lib/assistant/run.ts`; rode nessa ordem, um por vez.
- **015, 018 e 021** são independentes e podem rodar em paralelo com os outros.
- **021** não toca em `src/lib/recurring.ts` (tinha mudança não commitada de outra tarefa).

## Terceira rodada (2026-12-02, commit `fe866a2`)

Feito direto, sem plano: "importado até" com uma regra só (`src/lib/import-coverage.ts`, usada por
e-mails, Dívidas, Recorrentes e Resumo; conta toda fora dos totais, como o Pluxee, não segura a data),
gasto do mês no topo do Resumo e calendário de vencimentos em Dívidas.

Achados ainda não planejados, em ordem de valor:
- Conversa do assistente trava se o primeiro turno falhar (`--resume` de sessão que não existe).
- Uma chave de e-mail presa (`email_key_claim` sem `email_log`) bloqueia todos os e-mails de contas.
- Conta cadastrada sem histórico vale R$ 0 em Recorrentes (`src/lib/bill-status.ts`).
- Parceladas cadastradas voltam como sugestão em Recorrentes (`recurring/route.ts`).
- Potencial de economia do Relatório soma o mesmo dinheiro em tag e lugar (`src/lib/report.ts`).
- Sem CI e sem `.gitattributes` (arquivos aparecem modificados sem diff).
- Ideias: backup do banco, saldo previsto até o fim do mês, conferir o caixa fixo da empresa,
  juntar/renomear contas.

Rejeitado: "IMAP sem timeout" (o imapflow corta após 5 min sem atividade).

## Notas de dependência

- **001 antes de tudo**: cria `bun run check`, o portão de todos os outros.
- **002 antes de 005**: o 002 trava o comportamento atual dos leitores (inclusive os bugs, com
  comentário `BUG conhecido — muda no plano 005`); o 005 corrige e inverte esses testes.
- **002 antes de 003**: o 002 move `normalizeText` para `src/lib/text.ts`; o 003 cria
  `src/lib/dates.ts` no mesmo espírito (módulos puros, sem Prisma).
- **003 antes de 007**: o 007 acrescenta `localToday()` etc. em `src/lib/dates.ts`.
- **009 e 011** mexem em `src/lib/payslips/index.ts`: se o 009 rodar antes, o 011 aplica as
  mudanças em `parsePayslipRows`.
- **008, 010, 011** criam migrações Prisma — rode um de cada vez (não em paralelo).
- **013** mexe em `transactions-view.tsx`, arquivo que outras sessões editam com frequência —
  confira reservas antes.

## Achados considerados e rejeitados (para não reauditar)

- **Dependência `cn` sem uso**: falso — é importada em `src/components/ui/chart.tsx` e
  `empty.tsx` (gerados pelo shadcn). O ponto real (importar `cn` de um pacote externo em vez de
  `@/lib/utils`) é cosmético.
- **Pagamento de fatura contado em dobro**: resolvido no Itaú (regra "fatura paga itau" na tag
  "Transferências próprias" desde a importação das faturas do cartão); no Nubank não se aplica
  (o cartão do Nubank não é importado).
- **N+1 no job de e-mails**: o app tem um usuário só; não vale o esforço.
- **Seed imprime o segredo TOTP**: é o fluxo de instalação proposital de um app local.
- **IDOR / atribuição em massa**: auditado e limpo — toda rota `[id]` confere o dono e todo
  `create/update` usa objeto validado por zod.
- **Índices do banco**: datas, conta e tags estão cobertos; só a busca por texto não tem índice
  (ver nota no plano 013).

## Achados de prioridade baixa não planejados

Segunda rodada (em ordem aproximada de valor):
- Pluxee (pouco usada) segura o "importado até" dos resumos e do lembrete de sábado
  (`src/lib/email/reports.ts:128`); "importado até" tem três definições (e-mails, Dívidas,
  Recorrentes) — unificar num `importCoverage(userId)`.
- Dois motores de sugestão de contas (`src/lib/debts/suggestions.ts` e
  `src/lib/recurring.ts#suggestBills`); unificar depois de testes de `recurring.ts`.
- Sem testes: `src/lib/recurring.ts` (442 linhas), `statements/itau-pdf.ts` (gera o
  `externalId` que evita duplicatas), `debts/overview.ts`, agregações dentro das rotas.
- Mesmo extrato do Itaú em PDF e OFX vira duas contas/duplicatas (ids e número de conta
  diferentes) — confirmar com um OFX real antes de planejar.
- Diálogo de e-mail faz um login IMAP por lote (15+ seguidos) e o IMAP não tem timeout
  (`src/lib/email/inbox.ts:25-40`); consultas de status 1–2 por anexo.
- Assistente: limite de propostas por turno; propostas PENDING não expiram; conversa quebra
  se o primeiro turno falhar antes de criar a sessão; URL do MCP vem do `Host`; token do turno
  na linha de comando; `describeResult` com regex soltas; comentários "Managed Agents"
  desatualizados em `prisma/schema/assistant.prisma`.
- E-mail: lista corta em 60 mensagens sem avisar; ids de anexo sem UIDVALIDITY; aceitar PDFs
  de qualquer remetente (lista de remetentes + checagem de magic bytes).
- Contas recorrentes: total do mês ignora o valor cadastrado e marcações PENDING à mão
  (`src/lib/bill-status.ts:30-47`).
- Aporte de meta aceita frações de centavo (`src/app/api/finance/goals/schema.ts`); somas em
  float em `goals.ts`, `recurring-view.tsx`, `report.ts`.
- Sem CI nem hook de pre-commit rodando `bun run check`.
- **Correção da primeira rodada**: o `shadcn` **não** pode ir para `devDependencies`:
  `src/app/globals.css:4` importa `shadcn/tailwind.css`.

Primeira rodada:

Cabeçalhos de segurança HTTP (CSP, frame-ancestors) — só importam se publicado; mensagens de
erro cruas de bibliotecas devolvidas ao cliente; limite de frequência no e-mail de teste;
checar se as migrações batem com o schema (`prisma migrate diff`); fixar `better-auth` na mesma
versão exata de `@better-auth/passkey`; mover o CLI `shadcn` para `devDependencies`.
