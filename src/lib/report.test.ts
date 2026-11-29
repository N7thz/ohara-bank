import { describe, expect, test } from 'bun:test'
import {
	buildReport,
	previousRange,
	type ReportTag,
	type ReportTransaction,
	rangeDays,
} from './report'

const d = (value: string) => new Date(`${value}T00:00:00Z`)
const tx = (
	date: string,
	amount: number,
	description: string,
	tagIds: string[] = [],
	excluded = false,
): ReportTransaction => ({ date: d(date), amount, description, tagIds, excluded })

// Novembro (30 dias); o anterior de mesmo tamanho é 02/10 a 31/10
const range = { start: d('2026-11-01'), end: d('2026-11-30') }
const food: ReportTag = {
	id: 'food',
	name: 'Mercado',
	monthlyBudget: 500,
	excludeFromTotals: false,
}
const fun: ReportTag = { id: 'fun', name: 'Lazer', monthlyBudget: null, excludeFromTotals: false }
const own: ReportTag = {
	id: 'own',
	name: 'Entre contas',
	monthlyBudget: null,
	excludeFromTotals: true,
}
const tags = [food, fun, own]

describe('intervalos', () => {
	test('conta os dois extremos', () => {
		expect(rangeDays(range)).toBe(30)
		expect(rangeDays({ start: d('2026-11-15'), end: d('2026-11-15') })).toBe(1)
	})
	test('anterior tem o mesmo tamanho e termina na véspera', () => {
		expect(previousRange(range)).toEqual({ start: d('2026-10-02'), end: d('2026-10-31') })
	})
})

describe('totais', () => {
	const report = buildReport({
		range,
		tags,
		transactions: [
			tx('2026-11-05', 3000, 'Salário'),
			tx('2026-11-06', -100.1, 'Mercado A', ['food']),
			tx('2026-11-07', -0.2, 'Mercado A', ['food']),
			tx('2026-11-08', -1000, 'Transferência para mim', ['own'], true),
			tx('2026-11-30', -50, 'Cinema', ['fun']),
			// Fora do intervalo e do anterior
			tx('2026-12-01', -999, 'Depois'),
			tx('2026-09-30', -999, 'Antes'),
		],
	})

	test('entradas, saídas e saldo sem as transferências próprias', () => {
		expect(report.totals.income).toBe(3000)
		expect(report.totals.expense).toBe(150.3)
		expect(report.totals.balance).toBe(2849.7)
		expect(report.totals.excludedOut).toBe(1000)
		expect(report.totals.count).toBe(4)
		expect(report.totals.savingsRate).toBeCloseTo(0.9499, 4)
		expect(report.totals.dailyExpense).toBe(5.01)
	})
	test('sem transação no anterior: previous null', () => {
		expect(report.previous.totals).toBeNull()
		expect(report.byTag[0].previous).toBeNull()
	})
	test('gasto por tag, com orçamento proporcional, sem a tag fora dos totais', () => {
		expect(report.byTag).toEqual([
			{ tagId: 'food', total: 100.3, previous: null, budget: 500 },
			{ tagId: 'fun', total: 50, previous: null, budget: null },
		])
	})
})

describe('sugestões', () => {
	test('tag acima do orçamento: o excesso', () => {
		const report = buildReport({
			range,
			tags,
			transactions: [
				tx('2026-11-03', 2000, 'Salário'),
				tx('2026-11-04', -650, 'Mercado A', ['food']),
			],
		})
		const budget = report.suggestions.find((s) => s.kind === 'budget')
		expect(budget?.potential).toBe(150)
		expect(budget?.monthlyPotential).toBe(150)
		expect(budget?.tagId).toBe('food')
	})

	test('orçamento proporcional ao intervalo de 15 dias', () => {
		const report = buildReport({
			range: { start: d('2026-11-01'), end: d('2026-11-15') },
			tags,
			transactions: [tx('2026-11-04', -400, 'Mercado A', ['food'])],
		})
		// 500 × 15/30 = 250 de orçamento; passou 150; por mês, 300
		const budget = report.suggestions.find((s) => s.kind === 'budget')
		expect(budget?.potential).toBe(150)
		expect(budget?.monthlyPotential).toBe(300)
	})

	// Histórico de 83 dias (10/08 a 31/10) com R$ 600 em Lazer: base de R$ 216,87 para 30 dias
	const history = [
		tx('2026-08-10', -200, 'Bar', ['fun']),
		tx('2026-09-10', -200, 'Bar', ['fun']),
		tx('2026-10-10', -200, 'Bar', ['fun']),
	]

	test('tag ≥ 20% e ≥ R$ 50 acima da média do histórico', () => {
		const report = buildReport({
			range,
			tags,
			transactions: [...history, tx('2026-11-10', -320, 'Bar', ['fun'])],
		})
		const growth = report.suggestions.find((s) => s.kind === 'tag-growth')
		expect(growth?.title).toBe('Lazer subiu 48%')
		expect(growth?.potential).toBe(103.13)
		expect(growth?.detail).toContain('nos 83 dias antes')
		// O mesmo aumento não volta como lugar
		expect(report.suggestions.some((s) => s.kind === 'merchant-growth')).toBe(false)
	})

	test('crescimento pequeno não vira sugestão', () => {
		const report = buildReport({
			range,
			tags,
			transactions: [...history, tx('2026-11-10', -230, 'Bar', ['fun'])],
		})
		expect(report.suggestions).toEqual([])
	})

	test('histórico curto (< 28 dias) não serve de base', () => {
		// Só 22 dias antes do período: um mês fraco não pode virar "subiu 1000%"
		const report = buildReport({
			range,
			tags,
			transactions: [tx('2026-10-10', -20, 'Bar', ['fun']), tx('2026-11-10', -320, 'Bar', ['fun'])],
		})
		expect(report.suggestions.some((s) => s.kind === 'tag-growth')).toBe(false)
	})

	test('gasto novo (base < R$ 50) não é aumento', () => {
		const report = buildReport({
			range,
			tags,
			transactions: [tx('2026-08-10', -30, 'Bar', ['fun']), tx('2026-11-10', -320, 'Bar', ['fun'])],
		})
		expect(report.suggestions.some((s) => s.kind === 'tag-growth')).toBe(false)
	})

	test('lugar acima da média, sem tag', () => {
		const report = buildReport({
			range,
			tags,
			transactions: [
				tx('2026-08-10', -150, 'Posto Shell'),
				tx('2026-09-10', -150, 'Posto Shell'),
				tx('2026-10-10', -150, 'Posto Shell'),
				tx('2026-11-10', -300, 'Posto Shell'),
			],
		})
		// Base: 450 × 30/83 = 162,65
		const growth = report.suggestions.find((s) => s.kind === 'merchant-growth')
		expect(growth?.potential).toBe(137.35)
		expect(growth?.query).toBe('Posto Shell')
	})

	test('cobrança repetida com o mesmo valor', () => {
		const report = buildReport({
			range: { start: d('2026-09-01'), end: d('2026-11-30') },
			tags,
			transactions: [
				tx('2026-09-05', -39.9, 'Compra no débito - STREAMFLIX'),
				tx('2026-10-05', -39.9, 'Compra no débito - STREAMFLIX'),
				tx('2026-11-05', -39.9, 'Compra no débito - STREAMFLIX'),
			],
		})
		const sub = report.suggestions.find((s) => s.kind === 'subscription')
		expect(sub?.title).toBe('Cobrança repetida em Streamflix')
		expect(sub?.potential).toBe(119.7)
		expect(sub?.monthlyPotential).toBe(39.46)
		expect(sub?.query).toBe('STREAMFLIX')
	})

	test('compras pequenas e frequentes: metade do total', () => {
		const report = buildReport({
			range,
			tags,
			transactions: [12, 15.5, 30, 22, 18].map((value, index) =>
				tx(`2026-11-1${index}`, -value, 'IFD*IFOOD CLUB'),
			),
		})
		const small = report.suggestions.find((s) => s.kind === 'small-purchases')
		expect(small?.title).toBe('5 compras pequenas em Ifood Club')
		expect(small?.potential).toBe(48.75)
	})

	test('tarifas e juros', () => {
		const report = buildReport({
			range,
			tags,
			transactions: [
				tx('2026-11-02', -25, 'Tarifa pacote de serviços'),
				tx('2026-11-03', -12.5, 'JUROS ROTATIVO'),
				tx('2026-11-04', -3, 'IOF compra internacional'),
				tx('2026-11-05', -100, 'Tarifária Loja'),
			],
		})
		const fees = report.suggestions.find((s) => s.kind === 'fees')
		expect(fees?.potential).toBe(40.5)
	})

	test('alertas sem valor vão para o fim', () => {
		const report = buildReport({
			range,
			tags,
			transactions: [
				tx('2026-11-01', 100, 'Salário'),
				tx('2026-11-02', -650, 'Mercado A', ['food']),
				tx('2026-11-03', -300, 'Loja sem tag'),
			],
		})
		expect(report.suggestions.map((s) => s.kind)).toEqual([
			'budget',
			'negative-balance',
			'untagged',
		])
		expect(report.suggestions.at(-1)?.potential).toBeNull()
	})

	test('valor abaixo de R$ 20 não aparece e o total não passa das saídas', () => {
		const report = buildReport({
			range,
			tags,
			transactions: [tx('2026-11-04', -510, 'Mercado A', ['food'])],
		})
		expect(report.suggestions.some((s) => s.kind === 'budget')).toBe(false)
		expect(report.potential.period).toBeLessThanOrEqual(report.totals.expense)
	})
})

describe('lugares e maiores gastos', () => {
	const report = buildReport({
		range,
		tags,
		transactions: [
			tx('2026-10-20', -40, 'UBER *TRIP'),
			tx('2026-11-02', -30, 'UBER *TRIP'),
			tx('2026-11-03', -25, 'Uber *Trip', ['fun']),
			tx('2026-11-04', -800, 'Aluguel'),
		],
	})
	test('agrupa pelo nome e compara com o anterior', () => {
		expect(report.merchants[0]).toMatchObject({
			name: 'Aluguel',
			total: 800,
			count: 1,
			previous: 0,
		})
		expect(report.merchants[1]).toMatchObject({ total: 55, count: 2, previous: 40, tagId: 'fun' })
	})
	test('maiores gastos em ordem', () => {
		expect(report.biggest.map((item) => item.amount)).toEqual([800, 30, 25])
	})
})
