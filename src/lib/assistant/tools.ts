import { z } from 'zod'
import { GET as getAccounts } from '@/app/api/finance/accounts/route'
import { PUT as putDebtStatus } from '@/app/api/finance/debts/[id]/status/route'
import { GET as getDebts, POST as postDebt } from '@/app/api/finance/debts/route'
import { POST as postContribution } from '@/app/api/finance/goals/[id]/contributions/route'
import { GET as getGoals, POST as postGoal } from '@/app/api/finance/goals/route'
import { GET as getRecurring } from '@/app/api/finance/recurring/route'
import { GET as getReport } from '@/app/api/finance/report/route'
import { GET as getSummary } from '@/app/api/finance/summary/route'
import { PATCH as patchTag } from '@/app/api/finance/tags/[id]/route'
import { POST as postTagRule } from '@/app/api/finance/tags/[id]/rules/route'
import { GET as getTags, POST as postTag } from '@/app/api/finance/tags/route'
import { PUT as putTransactionTags } from '@/app/api/finance/transactions/[id]/tags/route'
import { GET as getTransactions } from '@/app/api/finance/transactions/route'
import { formatCurrency, formatDate } from '@/lib/format'
import { prisma } from '@/lib/prisma'
import { TAG_COLORS } from '@/lib/tags'

// Ferramentas do assistente. Cada uma chama a rota da própria API com os cookies do usuário,
// então valem as mesmas regras, validações e permissões das telas.
// "read" roda sozinha; "write" altera dados e só roda depois que o usuário confirma no chat.

// Nenhuma ferramenta apaga dados: exclusões ficam nas telas.

/** Requisição original do usuário: dela vêm a origem e os cookies da sessão */
export interface ToolContext {
	origin: string
	cookie: string
}

type Handler = (
	request: Request,
	context: { params: Promise<{ id: string }> },
) => Promise<Response | undefined>

async function callRoute(
	ctx: ToolContext,
	handler: Handler,
	path: string,
	options: { method?: string; query?: Record<string, unknown>; body?: unknown; id?: string } = {},
) {
	const url = new URL(path, ctx.origin)
	for (const [key, value] of Object.entries(options.query ?? {})) {
		if (value !== undefined && value !== null && value !== '')
			url.searchParams.set(key, String(value))
	}
	const headers = new Headers({ cookie: ctx.cookie })
	if (options.body !== undefined) headers.set('content-type', 'application/json')
	const request = new Request(url, {
		method: options.method ?? 'GET',
		headers,
		body: options.body === undefined ? undefined : JSON.stringify(options.body),
	})
	const response = await handler(request, { params: Promise.resolve({ id: options.id ?? '' }) })
	if (!response) throw new Error('A rota não respondeu')
	const text = await response.text()
	if (!response.ok) {
		throw new Error(`HTTP ${response.status}: ${text.slice(0, 500)}`)
	}
	return text || '{"ok":true}'
}

const month = z
	.string()
	.regex(/^\d{4}-(0[1-9]|1[0-2])$/)
	.describe('Mês no formato AAAA-MM')
const day = z
	.string()
	.regex(/^\d{4}-\d{2}-\d{2}$/)
	.describe('Data no formato AAAA-MM-DD')

interface ToolDef<S extends z.ZodType> {
	description: string
	kind: 'read' | 'write'
	schema: S
	/** Só nas de escrita: busca no banco os nomes dos ids (do usuário). null = algum id não existe */
	names?: (input: z.infer<S>, userId: string) => Promise<Record<string, string> | null>
	/** Só nas de escrita: o que será feito, em português, com os nomes reais vindos de `names` */
	summary?: (input: z.infer<S>, names: Record<string, string>) => string
	run: (input: z.infer<S>, ctx: ToolContext) => Promise<string>
}

/** Nome real da tag (do usuário dono); null se o id não existir */
async function lookupTag({ tagId }: { tagId: string }, userId: string) {
	const tag = await prisma.tag.findFirst({ where: { id: tagId, userId }, select: { name: true } })
	return tag ? { tag: tag.name } : null
}

function tool<S extends z.ZodType>(def: ToolDef<S>) {
	return def
}

export const ASSISTANT_TOOLS = {
	list_accounts: tool({
		kind: 'read',
		description:
			'Lista as contas bancárias e cartões do usuário (id, banco, tipo, saldo, data do saldo, número de transações).',
		schema: z.object({}),
		run: (_, ctx) => callRoute(ctx, getAccounts, '/api/finance/accounts'),
	}),
	get_summary: tool({
		kind: 'read',
		description:
			'Resumo dos últimos 12 meses (ou semanas): entradas, saídas e saldo por período, já sem transferências entre contas próprias.',
		schema: z.object({
			granularity: z.enum(['month', 'week']).optional().describe('Padrão: month'),
			accountId: z.string().optional().describe('Filtra por uma conta (id de list_accounts)'),
		}),
		run: (input, ctx) => callRoute(ctx, getSummary, '/api/finance/summary', { query: input }),
	}),
	get_report: tool({
		kind: 'read',
		description:
			'Relatório de um intervalo de datas: totais, gastos por tag e por estabelecimento, comparação com o período anterior de mesmo tamanho e sugestões de economia. Máximo de 2 anos.',
		schema: z.object({
			start: day.describe('Início, AAAA-MM-DD, inclusive'),
			end: day.describe('Fim, AAAA-MM-DD, inclusive'),
			accountId: z.string().optional(),
		}),
		run: (input, ctx) => callRoute(ctx, getReport, '/api/finance/report', { query: input }),
	}),
	list_transactions: tool({
		kind: 'read',
		description:
			'Busca transações com filtros e paginação. Valores negativos são saídas. Use q para procurar pela descrição (ex.: "uber", "ifood").',
		schema: z.object({
			month: month.optional(),
			q: z.string().max(100).optional().describe('Trecho da descrição'),
			type: z.enum(['income', 'expense']).optional(),
			tagId: z.string().optional().describe('Id da tag, ou "none" para transações sem tag'),
			accountId: z.string().optional(),
			page: z.number().int().min(1).optional(),
			pageSize: z.number().int().min(1).max(100).optional().describe('Padrão 50'),
		}),
		run: (input, ctx) =>
			callRoute(ctx, getTransactions, '/api/finance/transactions', { query: input }),
	}),
	list_tags: tool({
		kind: 'read',
		description:
			'Lista as tags (id, nome, cor, se fica fora dos totais, orçamento mensal, regras automáticas e quantas transações têm).',
		schema: z.object({}),
		run: (_, ctx) => callRoute(ctx, getTags, '/api/finance/tags'),
	}),
	list_debts: tool({
		kind: 'read',
		description:
			'Dívidas e contas cadastradas (fixas, recorrentes e parceladas) com a situação de cada mês e parcelas pagas.',
		schema: z.object({}),
		run: (_, ctx) => callRoute(ctx, getDebts, '/api/finance/debts'),
	}),
	list_recurring: tool({
		kind: 'read',
		description:
			'Contas recorrentes do mês (pagas ou pendentes, histórico de valores) e sugestões de contas que se repetem no extrato mas ainda não foram cadastradas.',
		schema: z.object({}),
		run: (_, ctx) => callRoute(ctx, getRecurring, '/api/finance/recurring'),
	}),
	list_goals: tool({
		kind: 'read',
		description:
			'Metas de economia: alvo, prazo, quanto já foi guardado, quanto falta e quanto guardar por mês.',
		schema: z.object({}),
		run: (_, ctx) => callRoute(ctx, getGoals, '/api/finance/goals'),
	}),

	create_goal: tool({
		kind: 'write',
		description: 'Cria uma meta de economia.',
		schema: z.object({
			name: z.string().min(1).max(60),
			targetAmount: z.number().positive().describe('Valor alvo em reais'),
			targetMonth: month.optional().describe('Mês-alvo AAAA-MM; omita se não houver prazo'),
		}),
		summary: (input) =>
			`Criar a meta "${input.name}" de ${formatCurrency(input.targetAmount)}${input.targetMonth ? ` até ${input.targetMonth}` : ''}`,
		run: (input, ctx) =>
			callRoute(ctx, postGoal, '/api/finance/goals', { method: 'POST', body: input }),
	}),
	add_goal_contribution: tool({
		kind: 'write',
		description:
			'Registra dinheiro guardado (valor positivo) ou retirado (negativo) de uma meta. Use o id de list_goals.',
		schema: z.object({
			goalId: z.string(),
			amount: z.number().refine((value) => value !== 0),
			date: day.optional().describe('Padrão: hoje'),
			note: z.string().max(120).optional(),
		}),
		names: async ({ goalId }, userId) => {
			const goal = await prisma.goal.findFirst({
				where: { id: goalId, userId },
				select: { name: true },
			})
			return goal ? { goal: goal.name } : null
		},
		summary: (input, names) => {
			const base = `${input.amount > 0 ? 'Guardar' : 'Retirar'} ${formatCurrency(Math.abs(input.amount))} ${input.amount > 0 ? 'na' : 'da'} meta "${names.goal}"`
			const date = input.date ? ` em ${formatDate(input.date)}` : ''
			const note = input.note ? ` (observação: "${input.note}")` : ''
			return `${base}${date}${note}`
		},
		run: ({ goalId, ...body }, ctx) =>
			callRoute(ctx, postContribution, `/api/finance/goals/${goalId}/contributions`, {
				method: 'POST',
				id: goalId,
				body,
			}),
	}),
	create_tag: tool({
		kind: 'write',
		description:
			'Cria uma tag. excludeFromTotals=true para transferências entre contas próprias e afins, que não devem contar nos totais.',
		schema: z.object({
			name: z.string().min(1).max(40),
			color: z.enum(TAG_COLORS).optional(),
			excludeFromTotals: z.boolean().optional(),
		}),
		summary: (input) =>
			`Criar a tag "${input.name}"${input.excludeFromTotals ? ' (fora dos totais)' : ''}`,
		run: (input, ctx) =>
			callRoute(ctx, postTag, '/api/finance/tags', { method: 'POST', body: input }),
	}),
	set_tag_budget: tool({
		kind: 'write',
		description: 'Define (ou remove, com null) o orçamento mensal de gastos de uma tag.',
		schema: z.object({
			tagId: z.string(),
			monthlyBudget: z.number().positive().nullable(),
		}),
		names: lookupTag,
		summary: (input, names) =>
			input.monthlyBudget === null
				? `Remover o orçamento da tag "${names.tag}"`
				: `Definir orçamento de ${formatCurrency(input.monthlyBudget)} por mês para a tag "${names.tag}"`,
		run: ({ tagId, monthlyBudget }, ctx) =>
			callRoute(ctx, patchTag, `/api/finance/tags/${tagId}`, {
				method: 'PATCH',
				id: tagId,
				body: { monthlyBudget },
			}),
	}),
	add_tag_rule: tool({
		kind: 'write',
		description:
			'Cria uma regra "descrição contém <pattern>" que aplica a tag automaticamente, inclusive nas transações já existentes.',
		schema: z.object({
			tagId: z.string(),
			pattern: z.string().min(2).max(60),
		}),
		names: lookupTag,
		summary: (input, names) =>
			`Marcar com "${names.tag}" toda transação cuja descrição contém "${input.pattern}" (inclusive as existentes)`,
		run: ({ tagId, pattern }, ctx) =>
			callRoute(ctx, postTagRule, `/api/finance/tags/${tagId}/rules`, {
				method: 'POST',
				id: tagId,
				body: { pattern },
			}),
	}),
	set_transaction_tags: tool({
		kind: 'write',
		description: 'Substitui as tags de uma transação (lista vazia remove todas).',
		schema: z.object({
			transactionId: z.string(),
			tagIds: z.array(z.string()).max(20),
		}),
		names: async ({ transactionId, tagIds }, userId) => {
			const transaction = await prisma.transaction.findFirst({
				where: { id: transactionId, account: { userId } },
				select: { description: true, date: true, amount: true },
			})
			if (!transaction) return null
			const unique = [...new Set(tagIds)]
			const tags = await prisma.tag.findMany({
				where: { id: { in: unique }, userId },
				select: { id: true, name: true },
			})
			if (tags.length < unique.length) return null
			const nameById = new Map(tags.map((tag) => [tag.id, tag.name]))
			return {
				transaction: `"${transaction.description}" de ${formatDate(transaction.date.toISOString())}, ${formatCurrency(Number(transaction.amount))}`,
				tags: tagIds.map((id) => `"${nameById.get(id)}"`).join(', '),
			}
		},
		summary: (input, names) =>
			input.tagIds.length === 0
				? `Tirar as tags de ${names.transaction}`
				: `Marcar ${names.transaction} com ${names.tags}`,
		run: ({ transactionId, tagIds }, ctx) =>
			callRoute(ctx, putTransactionTags, `/api/finance/transactions/${transactionId}/tags`, {
				method: 'PUT',
				id: transactionId,
				body: { tagIds },
			}),
	}),
	set_bill_status: tool({
		kind: 'write',
		description:
			'Marca à mão a situação do mês atual de uma conta fixa ou recorrente (não serve para parcelada). null volta para a situação calculada pelo extrato.',
		schema: z.object({
			debtId: z.string(),
			status: z.enum(['PAID', 'PENDING', 'SKIPPED']).nullable(),
		}),
		names: async ({ debtId }, userId) => {
			const debt = await prisma.debt.findFirst({
				where: { id: debtId, userId },
				select: { name: true },
			})
			return debt ? { debt: debt.name } : null
		},
		summary: (input, names) => {
			const label = { PAID: 'paga', PENDING: 'pendente', SKIPPED: 'não cobrada' }
			return input.status === null
				? `Voltar "${names.debt}" para a situação calculada pelo extrato`
				: `Marcar "${names.debt}" como ${label[input.status]} neste mês`
		},
		run: ({ debtId, status }, ctx) =>
			callRoute(ctx, putDebtStatus, `/api/finance/debts/${debtId}/status`, {
				method: 'PUT',
				id: debtId,
				body: { status },
			}),
	}),
	create_debt: tool({
		kind: 'write',
		description:
			'Cadastra uma conta ou dívida. FIXED: mesmo valor todo mês; RECURRING: todo mês com valor variável; INSTALLMENT: parcelas. pattern é o trecho da descrição (sem acento, minúsculo) que identifica os pagamentos no extrato; vários trechos separados por |, cada um com 3+ letras.',
		schema: z.object({
			name: z.string().min(1).max(60),
			kind: z.enum(['FIXED', 'RECURRING', 'INSTALLMENT']),
			amount: z.number().positive().describe('Valor mensal ou de cada parcela, em reais'),
			dueDay: z.number().int().min(1).max(31).nullable(),
			installments: z.number().int().min(1).max(480).nullable().describe('Só na INSTALLMENT'),
			paidBefore: z
				.number()
				.int()
				.min(0)
				.max(480)
				.optional()
				.describe('Parcelas pagas que não aparecem no extrato'),
			startMonth: month.describe('Mês do primeiro vencimento'),
			pattern: z.string().min(3).max(120),
		}),
		summary: (input) => {
			const kind = { FIXED: 'conta fixa', RECURRING: 'conta recorrente', INSTALLMENT: 'parcelada' }
			const parcels = input.kind === 'INSTALLMENT' ? ` em ${input.installments}x` : ''
			const due = input.dueDay ? `, vencimento dia ${input.dueDay}` : ''
			const paid = input.paidBefore ? `, ${input.paidBefore} já paga(s) fora do extrato` : ''
			return `Cadastrar ${kind[input.kind]} "${input.name}" de ${formatCurrency(input.amount)}${parcels}, a partir de ${input.startMonth}${due}${paid}, identificada no extrato por "${input.pattern}"`
		},
		run: (input, ctx) =>
			callRoute(ctx, postDebt, '/api/finance/debts', { method: 'POST', body: input }),
	}),
} satisfies Record<string, ToolDef<z.ZodType>>

export type AssistantToolName = keyof typeof ASSISTANT_TOOLS

export function getAssistantTool(name: string): ToolDef<z.ZodType> | undefined {
	return (ASSISTANT_TOOLS as Record<string, ToolDef<z.ZodType>>)[name]
}

/** Definições no formato MCP (tools/list) */
export function mcpToolDefinitions() {
	return Object.entries(ASSISTANT_TOOLS).map(([name, def]) => {
		const { $schema: _, ...inputSchema } = z.toJSONSchema(def.schema, { io: 'input' }) as Record<
			string,
			unknown
		>
		const note =
			def.kind === 'write'
				? ' Não altera na hora: registra a proposta e o usuário confirma ou cancela num cartão na tela.'
				: ''
		return {
			name,
			description: def.description + note,
			inputSchema: inputSchema as { type: 'object'; properties?: Record<string, unknown> },
			annotations: { readOnlyHint: def.kind === 'read' },
		}
	})
}

/** Resultado grande demais estoura o contexto: corta com aviso para o agente refinar a busca */
const MAX_RESULT_CHARS = 60_000

export function clampToolResult(text: string) {
	if (text.length <= MAX_RESULT_CHARS) return text
	return `${text.slice(0, MAX_RESULT_CHARS)}\n[resultado cortado: ${text.length} caracteres; use filtros ou paginação]`
}
