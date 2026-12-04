# Ohara Bank

Finanças pessoais para um único usuário: importa extratos, faturas de cartão e holerites, classifica as
transações com tags e acompanha dívidas, contas recorrentes, metas de economia e resumos por período. Interface em pt-BR.

## Funcionalidades

- **Resumo**: o número principal é quanto você gastou no mês (ou na semana), com entradas, saldo e até que
  data os extratos estão importados.
- **Dívidas**: calendário de vencimentos do mês, com o que falta pagar nos próximos 7 dias e as atrasadas.
- **Recorrentes**: contas fixas e variáveis com histórico mensal. Dá para marcar à mão uma conta como paga
  (quando o pagamento não aparece no extrato) ou como não cobrada no mês. O campo **Até** encerra uma conta
  (mudança de casa, assinatura cancelada): ela sai da previsão, dos lembretes e do calendário a partir do mês
  seguinte, mas o histórico fica, e os pagamentos depois do fim vão para a conta nova com o mesmo trecho.
- **Relatório**: escolha um intervalo de datas e veja para onde foi o dinheiro, os maiores gastos e
  sugestões de economia (tags e lugares que cresceram frente à média dos últimos 90 dias, compras pequenas
  frequentes, assinaturas, tarifas e juros).
- **Assistente (Claude)**: botão "Assistente" no topo do dashboard abre um chat que responde perguntas sobre
  as suas finanças e propõe alterações (metas, tags, contas pagas, dívidas). Nada muda sem você clicar em
  Confirmar no cartão da alteração; o cartão mostra os nomes reais do que será alterado e todos os campos
  aplicados. As conversas ficam salvas no banco.

## Requisitos

- [bun](https://bun.sh)
- PostgreSQL

## Instalação

1. `git clone https://github.com/N7thz/ohara-bank.git && cd ohara-bank`
2. `bun install`
3. Copie `.env.example` para `.env` e preencha (`BETTER_AUTH_SECRET` com `openssl rand -base64 32`;
   `ADMIN_EMAIL` é o e-mail do único usuário — errar esse valor tranca você fora do app).
4. `bun run db:migrate`
5. `bun run db:seed` — cria o usuário e imprime um QR code: escaneie no app autenticador.
6. `bun run dev` e entre com o código de 6 dígitos do autenticador.
7. Em Dashboard → Segurança, cadastre uma passkey (passa a ser o login principal; o código fica de reserva).

## Recuperar acesso

Perdeu a passkey e o autenticador? No servidor, rode `bun run auth:reset-totp`: ele gera um novo
autenticador e imprime um novo QR code.

## Importação

- **Nubank**: CSV e OFX da conta e do cartão.
- **Itaú**: PDF do extrato da conta e PDF da fatura do cartão (a fatura tem senha: os 5 primeiros dígitos do CPF).
- **Pluxee**: PDF do extrato do vale-alimentação. Todas as transações da conta recebem uma tag fora dos
  totais, para não misturar com a conta corrente.

Cada importação grava tudo ou nada: se algo falhar no meio, nenhuma transação fica salva sem as tags.
- **Outros bancos**: CSV/OFX (o app pede o banco e o tipo da conta).
- **Holerite**: PDF.
- **Do e-mail**: o botão "Buscar extratos no e-mail" lista os anexos OFX, CSV e PDF recebidos no Gmail
  (30 dias, 90 dias ou 6 meses) e diz, para cada um, se já foi importado, quantas transações ainda faltam
  ou se não é extrato. Os escolhidos passam pela mesma importação dos arquivos locais. A leitura é por IMAP,
  com as mesmas `SMTP_USER` e `SMTP_PASS` (senha de app do Gmail); fora do Gmail, defina `IMAP_HOST` e
  `IMAP_PORT`. O que cada anexo contém fica guardado (tabela `email_attachment_scan`), então só a primeira
  busca baixa os arquivos; quando um leitor de extrato muda, os anexos são lidos de novo. Só partes que são
  anexos OFX, CSV ou PDF podem ser baixadas, nunca o corpo de um e-mail.

## E-mails

Saem por um agendador dentro do servidor (`src/lib/email/scheduler.ts`, `src/instrumentation.ts`): só são
enviados enquanto o app está rodando, a cada 15 minutos. Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER` e
`SMTP_PASS`; sem elas os e-mails ficam desligados. `bun run email` abre a pré-visualização na porta 3001.
Além dos avisos de contas e dos resumos, aos sábados chega um lembrete para importar os extratos da semana
(também aparece nas notificações do app; dá para desligar na tela de Notificações).

## Assistente

Roda no [Claude Code](https://docs.claude.com/claude-code) instalado na mesma máquina do servidor, com o login
(assinatura) dele: não precisa de chave de API. Basta ter rodado `claude` uma vez e feito login. Cada pergunta
executa `claude -p` isolado (sem as suas configurações, hooks ou acesso a arquivos), e o Claude consulta os
dados por um servidor MCP do próprio app (`/api/assistant/mcp`), com um token que só vale durante a resposta.
O uso conta no limite da sua assinatura. Opcionais no `.env`: `CLAUDE_BIN` (caminho do executável) e
`ASSISTANT_MODEL` (`sonnet`, `haiku`, `opus`). Cada conversa responde uma pergunta por vez, e as respostas
não carregam imagens nem links externos (só links para telas do próprio app).

## Desenvolvimento

- `bun run check` roda typecheck, lint e testes. `bun run dev:trace` sobe o servidor com o trace interno do
  Next (os perfis ficam em `.next-profiles/`, fora do git).
- Criou ou corrigiu um leitor de extrato ou holerite? Suba `SCAN_VERSION` em `src/lib/email/scan-cache.ts`
  para os anexos do e-mail serem lidos de novo.
- Planos de melhoria e o que já foi feito: [`plans/README.md`](plans/README.md).
- O schema do Prisma fica dividido por domínio em `prisma/schema/*.prisma` (nunca um arquivo único).
- Mapa rápido: `src/lib/statements` (leitores de extrato), `src/lib/payslips`, `src/lib/debts`,
  `src/lib/recurring.ts`, `src/lib/bill-status.ts`, `src/lib/report.ts`, `src/lib/goals.ts`, `src/lib/email`, `src/lib/assistant` (assistente: CLI, MCP e ferramentas), API em `src/app/api/finance`, hooks em `src/hooks`.
- Design: [`DESIGN.md`](DESIGN.md). Regras para agentes: [`AGENTS.md`](AGENTS.md).

## Privacidade

A pasta `extratos/` e o arquivo `.env` ficam fora do git. Nunca commite dados reais. Ao usar o assistente,
os dados que ele consulta são enviados à Anthropic pelo Claude Code.
