import { merchantKey, merchantLabel, merchantName } from './merchants'
import {
	absMoney,
	add,
	compare,
	divideMoney,
	isPositive,
	type Money,
	multiply,
	subtract,
	toMoney,
	toReais,
	zeroMoney,
} from './money'
import { normalizeText } from './text'

// Relatório de um intervalo livre de datas e sugestões de economia. Sem Prisma aqui, para
// testar: a rota busca as transações e entrega já no formato abaixo. Valores em reais
// (number) na entrada e na saída; por dentro, centavos (Money)

const DAY_MS = 86_400_000
/** Dias de um "mês" para levar valores do período a um valor mensal */
const MONTH_DAYS = 30
/** Lugares na lista "para onde foi" */
const MERCHANT_LIMIT = 8
/** Maiores gastos isolados */
const BIGGEST_LIMIT = 5

/** Abaixo disso a sugestão não vale o aviso (reais no período) */
const MIN_POTENTIAL = 20
/**
 * Crescimento a partir do qual uma tag ou um lugar entra nas sugestões. A base é a média do
 * histórico antes do período (não o período anterior sozinho, que pode ter poucos dados)
 */
const GROWTH_RATIO = 0.2
const GROWTH_MIN = 50
/** Base de gasto mínima, levada ao tamanho do período: abaixo disso é gasto novo, não aumento */
const BASELINE_MIN = 50
/** Histórico usado como base: 90 dias, ou o tamanho do período se for maior */
export const BASELINE_DAYS = 90
/** Com menos histórico que isso, a base não é confiável */
const BASELINE_MIN_DAYS = 28
/** Compras pequenas e frequentes: delivery, café, apps */
const SMALL_PURCHASE_MAX = 60
const SMALL_PURCHASE_MIN_COUNT = 4
/** Fatia que dá para cortar das compras pequenas */
const SMALL_PURCHASE_CUT = 0.5
/** Mesma cobrança repetida: assinatura */
const SUBSCRIPTION_MAX = 200
/** Sem tag acima disso das saídas: o relatório fica cego */
const UNTAGGED_SHARE = 0.3

// Tarifas, juros e multas: dinheiro que some sem comprar nada
const FEE_PATTERN =
	/\b(tarifa|juros|iof|multa|mora|anuidade|encargo|encargos|rotativo|cesta de servicos|taxa de manutencao)\b/

export interface ReportTransaction {
	date: Date
	/** Negativo nas saídas */
	amount: number
	description: string
	tagIds: string[]
	/** Alguma tag "fora dos totais" (transferência entre contas próprias) */
	excluded: boolean
}

export interface ReportTag {
	id: string
	name: string
	monthlyBudget: number | null
	excludeFromTotals: boolean
}

export interface ReportRange {
	/** Primeiro e último dia, inclusive, à meia-noite UTC */
	start: Date
	end: Date
}

/** Período anterior de mesmo tamanho, terminando na véspera do início */
export function previousRange({ start, end }: ReportRange): ReportRange {
	const days = rangeDays({ start, end })
	return {
		start: new Date(start.getTime() - days * DAY_MS),
		end: new Date(start.getTime() - DAY_MS),
	}
}

/** Dias do intervalo, contando o primeiro e o último */
export function rangeDays({ start, end }: ReportRange) {
	return Math.round((end.getTime() - start.getTime()) / DAY_MS) + 1
}

interface Totals {
	income: Money
	expense: Money
	count: number
	excludedIn: Money
	excludedOut: Money
}

function totalsOf(transactions: ReportTransaction[]): Totals {
	const totals: Totals = {
		income: zeroMoney(),
		expense: zeroMoney(),
		count: 0,
		excludedIn: zeroMoney(),
		excludedOut: zeroMoney(),
	}
	for (const tx of transactions) {
		const amount = toMoney(tx.amount)
		if (tx.excluded) {
			if (isPositive(amount)) totals.excludedIn = add(totals.excludedIn, amount)
			else totals.excludedOut = add(totals.excludedOut, absMoney(amount))
			continue
		}
		totals.count++
		if (isPositive(amount)) totals.income = add(totals.income, amount)
		else totals.expense = add(totals.expense, absMoney(amount))
	}
	return totals
}

function serializeTotals(totals: Totals, days: number) {
	const income = toReais(totals.income)
	const expense = toReais(totals.expense)
	const balance = toReais(subtract(totals.income, totals.expense))
	return {
		income,
		/** Positivo */
		expense,
		balance,
		/** Saldo ÷ entradas; null sem entradas */
		savingsRate: income > 0 ? balance / income : null,
		/** Saídas por dia do intervalo */
		dailyExpense: toReais(divideMoney(totals.expense, days)),
		count: totals.count,
		excludedIn: toReais(totals.excludedIn),
		excludedOut: toReais(totals.excludedOut),
	}
}

export type ReportTotals = ReturnType<typeof serializeTotals>

/** Saídas que contam nos totais, em valor positivo */
function expensesOf(transactions: ReportTransaction[]) {
	return transactions
		.filter((tx) => !tx.excluded && tx.amount < 0)
		.map((tx) => ({ ...tx, value: absMoney(toMoney(tx.amount)) }))
}

type Expense = ReturnType<typeof expensesOf>[number]

function sumBy(expenses: Expense[], keyOf: (tx: Expense) => string[]) {
	const sums = new Map<string, Money>()
	for (const tx of expenses) {
		for (const key of keyOf(tx)) sums.set(key, add(sums.get(key) ?? zeroMoney(), tx.value))
	}
	return sums
}

interface MerchantGroup {
	name: string
	/** Trecho da descrição para buscar na lista de transações */
	query: string
	total: Money
	count: number
	previous: Money
	/** Valores das compras no período, para achar assinaturas e compras pequenas */
	amounts: Money[]
	tagCounts: Map<string, number>
}

function groupMerchants(current: Expense[], previous: Expense[]) {
	const groups = new Map<string, MerchantGroup>()
	const groupOf = (description: string) => {
		const name = merchantName(description)
		const key = merchantKey(name)
		let group = groups.get(key)
		if (!group) {
			group = {
				name: merchantLabel(name),
				query: name,
				total: zeroMoney(),
				count: 0,
				previous: zeroMoney(),
				amounts: [],
				tagCounts: new Map(),
			}
			groups.set(key, group)
		}
		return group
	}

	for (const tx of current) {
		const group = groupOf(tx.description)
		group.total = add(group.total, tx.value)
		group.count++
		group.amounts.push(tx.value)
		for (const tagId of tx.tagIds) group.tagCounts.set(tagId, (group.tagCounts.get(tagId) ?? 0) + 1)
	}
	for (const tx of previous) {
		const group = groupOf(tx.description)
		group.previous = add(group.previous, tx.value)
	}
	return [...groups.values()]
}

export type SuggestionKind =
	| 'budget'
	| 'tag-growth'
	| 'merchant-growth'
	| 'small-purchases'
	| 'subscription'
	| 'fees'
	| 'untagged'
	| 'negative-balance'

export interface Suggestion {
	kind: SuggestionKind
	title: string
	detail: string
	/** Quanto daria para economizar no período; null quando é só um alerta */
	potential: number | null
	/** O mesmo valor levado a 30 dias */
	monthlyPotential: number | null
	/** Busca na lista de transações */
	query?: string
	tagId?: string
}

const brl = (value: Money) =>
	toReais(value).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

const percent = (ratio: number) => `${Math.round(ratio * 100)}%`

/** Começo do histórico que a rota precisa buscar: cobre o período anterior e a base */
export function historyStart(range: ReportRange) {
	return new Date(range.start.getTime() - Math.max(rangeDays(range), BASELINE_DAYS) * DAY_MS)
}

/**
 * Gasto médio do histórico antes do período, por chave, levado ao tamanho do período. null
 * com menos de BASELINE_MIN_DAYS de histórico
 */
function baselineOf(
	transactions: ReportTransaction[],
	range: ReportRange,
	days: number,
	keysOf: (tx: Expense) => string[],
) {
	const windowStart = historyStart(range)
	const before = transactions.filter((tx) => tx.date >= windowStart && tx.date < range.start)
	if (before.length === 0) return null
	// O histórico começa na primeira transação, se ela vier depois do começo da janela
	const first = Math.min(...before.map((tx) => tx.date.getTime()))
	const coveredDays = Math.round(
		(range.start.getTime() - Math.max(first, windowStart.getTime())) / DAY_MS,
	)
	if (coveredDays < BASELINE_MIN_DAYS) return null

	const sums = sumBy(expensesOf(before), keysOf)
	return {
		coveredDays,
		values: new Map(
			[...sums].map(([key, sum]) => [key, divideMoney(multiply(sum, days), coveredDays)]),
		),
	}
}

/**
 * Relatório do intervalo: totais contra o período anterior de mesmo tamanho, gastos por tag
 * e por lugar, maiores gastos e sugestões de economia. `transactions` traz o período e o
 * histórico antes dele, desde historyStart(range)
 */
export function buildReport({
	range,
	transactions,
	tags,
}: {
	range: ReportRange
	transactions: ReportTransaction[]
	tags: ReportTag[]
}) {
	const days = rangeDays(range)
	const previous = previousRange(range)
	const endExclusive = range.end.getTime() + DAY_MS

	const currentTx = transactions.filter(
		(tx) => tx.date >= range.start && tx.date.getTime() < endExclusive,
	)
	const previousTx = transactions.filter((tx) => tx.date >= previous.start && tx.date < range.start)
	const totals = totalsOf(currentTx)
	const previousTotals = totalsOf(previousTx)
	const hasPrevious = previousTx.length > 0

	const expenses = expensesOf(currentTx)
	const previousExpenses = expensesOf(previousTx)
	const countedTags = tags.filter((tag) => !tag.excludeFromTotals)

	// Uma transação com duas tags conta nas duas
	const byTag = sumBy(expenses, (tx) => tx.tagIds)
	const previousByTag = sumBy(previousExpenses, (tx) => tx.tagIds)
	const untagged = sumBy(expenses, (tx) => (tx.tagIds.length === 0 ? ['none'] : [])).get('none')

	const tagRows = countedTags
		.map((tag) => {
			const total = byTag.get(tag.id) ?? zeroMoney()
			const prev = previousByTag.get(tag.id) ?? zeroMoney()
			// Orçamento mensal proporcional aos dias do intervalo
			const budget =
				tag.monthlyBudget === null
					? null
					: divideMoney(multiply(toMoney(tag.monthlyBudget), days), MONTH_DAYS)
			return { tag, total, previous: prev, budget }
		})
		.filter((row) => isPositive(row.total) || isPositive(row.previous))
		.sort((a, b) => compare(b.total, a.total))

	const merchants = groupMerchants(expenses, previousExpenses)
		.filter((merchant) => merchant.count > 0)
		.sort((a, b) => compare(b.total, a.total))

	const biggest = [...expenses]
		.sort((a, b) => compare(b.value, a.value))
		.slice(0, BIGGEST_LIMIT)
		.map((tx) => ({
			date: tx.date.toISOString().slice(0, 10),
			description: tx.description,
			name: merchantLabel(merchantName(tx.description)),
			amount: toReais(tx.value),
			tagIds: tx.tagIds,
		}))

	const suggestions = suggest({
		days,
		totals,
		tagBaseline: baselineOf(transactions, range, days, (tx) => tx.tagIds),
		merchantBaseline: baselineOf(transactions, range, days, (tx) => [
			merchantKey(merchantName(tx.description)),
		]),
		tagRows,
		merchants,
		expenses,
		untagged: untagged ?? zeroMoney(),
	})

	return {
		start: range.start.toISOString().slice(0, 10),
		end: range.end.toISOString().slice(0, 10),
		days,
		previous: {
			start: previous.start.toISOString().slice(0, 10),
			end: previous.end.toISOString().slice(0, 10),
			/** null quando não há transação no período anterior */
			totals: hasPrevious ? serializeTotals(previousTotals, days) : null,
		},
		totals: serializeTotals(totals, days),
		byTag: tagRows.map((row) => ({
			tagId: row.tag.id,
			total: toReais(row.total),
			previous: hasPrevious ? toReais(row.previous) : null,
			budget: row.budget && toReais(row.budget),
		})),
		untagged: toReais(untagged ?? zeroMoney()),
		merchants: merchants.slice(0, MERCHANT_LIMIT).map((merchant) => ({
			name: merchant.name,
			query: merchant.query,
			total: toReais(merchant.total),
			count: merchant.count,
			previous: hasPrevious ? toReais(merchant.previous) : null,
			tagId: [...merchant.tagCounts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
		})),
		otherMerchants: {
			count: Math.max(merchants.length - MERCHANT_LIMIT, 0),
			total: toReais(
				merchants
					.slice(MERCHANT_LIMIT)
					.reduce((sum, merchant) => add(sum, merchant.total), zeroMoney()),
			),
		},
		biggest,
		suggestions,
		/** Soma das sugestões com valor, sem contar duas vezes o mesmo dinheiro */
		potential: suggestionsTotal(suggestions, toReais(totals.expense), days),
	}
}

export type Report = ReturnType<typeof buildReport>

function suggest({
	days,
	totals,
	tagBaseline,
	merchantBaseline,
	tagRows,
	merchants,
	expenses,
	untagged,
}: {
	days: number
	totals: Totals
	tagBaseline: ReturnType<typeof baselineOf>
	merchantBaseline: ReturnType<typeof baselineOf>
	tagRows: { tag: ReportTag; total: Money; previous: Money; budget: Money | null }[]
	merchants: MerchantGroup[]
	expenses: Expense[]
	untagged: Money
}) {
	const suggestions: Suggestion[] = []
	const monthly = (value: Money) => toReais(divideMoney(multiply(value, MONTH_DAYS), days))
	const push = (suggestion: Omit<Suggestion, 'potential' | 'monthlyPotential'>, value?: Money) => {
		if (value && toReais(value) < MIN_POTENTIAL) return
		suggestions.push({
			...suggestion,
			potential: value ? toReais(value) : null,
			monthlyPotential: value ? monthly(value) : null,
		})
	}
	const tagsWithSuggestion = new Set<string>()

	// 1. Tag acima do orçamento: o excesso é o que dá para economizar
	for (const { tag, total, budget } of tagRows) {
		if (!budget || compare(total, budget) <= 0) continue
		const excess = subtract(total, budget)
		tagsWithSuggestion.add(tag.id)
		push(
			{
				kind: 'budget',
				title: `${tag.name} passou do orçamento`,
				detail: `Gasto de ${brl(total)} contra ${brl(budget)} de orçamento para ${days} dias. Voltar ao limite economiza ${brl(excess)}.`,
				tagId: tag.id,
			},
			excess,
		)
	}

	/** Crescimento sobre a base; null quando não passa dos limites */
	const growthOver = (total: Money, base: Money | undefined) => {
		if (!base || toReais(base) < BASELINE_MIN) return null
		const growth = subtract(total, base)
		const ratio = toReais(growth) / toReais(base)
		if (ratio < GROWTH_RATIO || toReais(growth) < GROWTH_MIN) return null
		return { growth, ratio }
	}
	const baseText = (base: Money, coveredDays: number) =>
		`a média de ${brl(base)} para ${days} ${days === 1 ? 'dia' : 'dias'} nos ${coveredDays} dias antes`

	// 2. Tag acima da média do histórico
	if (tagBaseline) {
		for (const { tag, total } of tagRows) {
			if (tagsWithSuggestion.has(tag.id)) continue
			const base = tagBaseline.values.get(tag.id)
			const over = base && growthOver(total, base)
			if (!base || !over) continue
			tagsWithSuggestion.add(tag.id)
			push(
				{
					kind: 'tag-growth',
					title: `${tag.name} subiu ${percent(over.ratio)}`,
					detail: `Foram ${brl(total)}, contra ${baseText(base, tagBaseline.coveredDays)}. Voltar à média economiza ${brl(over.growth)}.`,
					tagId: tag.id,
				},
				over.growth,
			)
		}
	}

	const merchantsWithSuggestion = new Set<string>()

	// 3. Cobrança repetida com o mesmo valor: assinatura ou mensalidade para revisar
	for (const merchant of merchants) {
		const repeated = new Map<number, number>()
		for (const amount of merchant.amounts) {
			const reais = toReais(amount)
			if (reais <= SUBSCRIPTION_MAX) repeated.set(reais, (repeated.get(reais) ?? 0) + 1)
		}
		const [value, count] = [...repeated].sort((a, b) => b[1] - a[1])[0] ?? []
		// Em período curto uma cobrança só não diz nada; a partir de 2 iguais é padrão
		if (!value || !count || count < 2 || count !== merchant.count) continue
		merchantsWithSuggestion.add(merchant.query)
		const charge = toMoney(value)
		push(
			{
				kind: 'subscription',
				title: `Cobrança repetida em ${merchant.name}`,
				detail: `${count} cobranças de ${brl(charge)} no período. Se for assinatura que você não usa, cancelar economiza ${brl(merchant.total)}.`,
				query: merchant.query,
			},
			merchant.total,
		)
	}

	// 4. Muitas compras pequenas no mesmo lugar
	for (const merchant of merchants) {
		if (merchantsWithSuggestion.has(merchant.query)) continue
		const small = merchant.amounts.filter((amount) => toReais(amount) <= SMALL_PURCHASE_MAX)
		if (small.length < SMALL_PURCHASE_MIN_COUNT) continue
		const smallTotal = small.reduce((sum, amount) => add(sum, amount), zeroMoney())
		const cut = divideMoney(smallTotal, 1 / SMALL_PURCHASE_CUT)
		merchantsWithSuggestion.add(merchant.query)
		push(
			{
				kind: 'small-purchases',
				title: `${small.length} compras pequenas em ${merchant.name}`,
				detail: `Somam ${brl(smallTotal)}. Gasto pequeno e frequente pesa no fim do mês: comprar metade das vezes economiza ${brl(cut)}.`,
				query: merchant.query,
			},
			cut,
		)
	}

	// 5. Lugar acima da média do histórico
	if (merchantBaseline) {
		for (const merchant of merchants) {
			if (merchantsWithSuggestion.has(merchant.query)) continue
			const base = merchantBaseline.values.get(merchantKey(merchant.query))
			const over = base && growthOver(merchant.total, base)
			if (!base || !over) continue
			// A tag do lugar já tem sugestão: não conta o mesmo aumento duas vezes
			const tagId = [...merchant.tagCounts].sort((a, b) => b[1] - a[1])[0]?.[0]
			if (tagId && tagsWithSuggestion.has(tagId)) continue
			push(
				{
					kind: 'merchant-growth',
					title: `Gasto em ${merchant.name} subiu ${percent(over.ratio)}`,
					detail: `Foram ${brl(merchant.total)}, contra ${baseText(base, merchantBaseline.coveredDays)}.`,
					query: merchant.query,
				},
				over.growth,
			)
		}
	}

	// 6. Tarifas, juros e multas
	const fees = expenses.filter((tx) => FEE_PATTERN.test(normalizeText(tx.description)))
	if (fees.length > 0) {
		const feesTotal = fees.reduce((sum, tx) => add(sum, tx.value), zeroMoney())
		push(
			{
				kind: 'fees',
				title: 'Tarifas, juros e multas',
				detail: `${fees.length} ${fees.length === 1 ? 'cobrança' : 'cobranças'} somando ${brl(feesTotal)}. Dá para evitar com pagamento em dia, pacote de tarifas gratuito ou sem usar o rotativo do cartão.`,
			},
			feesTotal,
		)
	}

	// 7. Saldo negativo: alerta, sem valor
	if (compare(totals.expense, totals.income) > 0 && isPositive(totals.income)) {
		push({
			kind: 'negative-balance',
			title: 'Você gastou mais do que entrou',
			detail: `As saídas passaram as entradas em ${brl(subtract(totals.expense, totals.income))}. As sugestões acima mostram onde cortar primeiro.`,
		})
	}

	// 8. Muita saída sem tag: as sugestões por categoria ficam cegas
	if (isPositive(totals.expense)) {
		const share = toReais(untagged) / toReais(totals.expense)
		if (share >= UNTAGGED_SHARE) {
			push({
				kind: 'untagged',
				title: `${percent(share)} das saídas estão sem tag`,
				detail: `${brl(untagged)} sem categoria. Crie regras de tag para as sugestões por categoria e os orçamentos valerem para esse dinheiro.`,
				tagId: 'none',
			})
		}
	}

	// Maior economia primeiro; alertas sem valor no fim
	return suggestions.sort((a, b) => (b.potential ?? -1) - (a.potential ?? -1))
}

/**
 * Soma das sugestões com valor. suggest() evita apontar o mesmo dinheiro em tag e lugar, mas
 * uma tarifa pode estar numa tag com sugestão; então é estimativa e nunca passa das saídas
 */
function suggestionsTotal(suggestions: Suggestion[], expense: number, days: number) {
	const cents = suggestions.reduce((sum, item) => sum + Math.round((item.potential ?? 0) * 100), 0)
	const period = Math.min(cents, Math.round(expense * 100)) / 100
	return { period, monthly: Math.round((period * MONTH_DAYS * 100) / days) / 100 }
}
