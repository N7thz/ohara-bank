import { describe, expect, test } from 'bun:test'
import { type DueDebt, dueCalendar } from './due-calendar'

const debt = (overrides: Partial<DueDebt>): DueDebt => ({
	id: overrides.name ?? 'x',
	name: 'Conta',
	amount: 100,
	dueDay: 10,
	paidThisMonth: 0,
	status: 'pending',
	...overrides,
})

describe('dueCalendar', () => {
	test('um dia por dia do mês, com as contas no dia do vencimento', () => {
		const calendar = dueCalendar([debt({ name: 'Luz', dueDay: 5 })], '2026-12-02')
		expect(calendar.days).toHaveLength(31)
		expect(calendar.days[4]).toMatchObject({ date: '2026-12-05', day: 5 })
		expect(calendar.days[4].entries.map((entry) => entry.name)).toEqual(['Luz'])
	})

	test('dia 31 em mês curto cai no último dia', () => {
		const calendar = dueCalendar([debt({ name: 'Aluguel', dueDay: 31 })], '2026-02-10')
		expect(calendar.days).toHaveLength(28)
		expect(calendar.days[27].entries[0].name).toBe('Aluguel')
	})

	test('sem dia vai para a lista sem data; quitada e não começada ficam de fora', () => {
		const calendar = dueCalendar(
			[
				debt({ name: 'Academia', dueDay: null }),
				debt({ name: 'Notebook', status: 'finished' }),
				debt({ name: 'Curso', status: 'not-started' }),
			],
			'2026-12-02',
		)
		expect(calendar.undated.map((entry) => entry.name)).toEqual(['Academia'])
		expect(calendar.days.flatMap((day) => day.entries)).toHaveLength(0)
	})

	test('quanto falta: em parte desconta o pago; paga e não cobrada não devem nada', () => {
		const calendar = dueCalendar(
			[
				debt({ name: 'A', status: 'partial', amount: 300, paidThisMonth: 120.5 }),
				debt({ name: 'B', status: 'paid', paidThisMonth: 100 }),
				debt({ name: 'C', status: 'skipped' }),
			],
			'2026-12-02',
		)
		const remaining = Object.fromEntries(
			calendar.days[9].entries.map((entry) => [entry.name, entry.remaining]),
		)
		expect(remaining).toEqual({ A: 179.5, B: 0, C: 0 })
	})

	test('próximos 7 dias contam de hoje em diante; atrasadas ficam num total à parte', () => {
		const calendar = dueCalendar(
			[
				debt({ name: 'Hoje', dueDay: 2, amount: 10.1 }),
				debt({ name: 'Dia 8', dueDay: 8, amount: 20.2 }),
				debt({ name: 'Dia 9', dueDay: 9, amount: 1000 }),
				debt({ name: 'Ontem', dueDay: 1, status: 'late', amount: 50 }),
				debt({ name: 'Paga', dueDay: 3, status: 'paid', paidThisMonth: 99 }),
			],
			'2026-12-02',
		)
		expect(calendar.upcoming).toEqual({ total: 30.3, count: 2 })
		expect(calendar.late).toEqual({ total: 50, count: 1 })
	})

	test('contas do mesmo dia em ordem alfabética', () => {
		const calendar = dueCalendar(
			[debt({ name: 'Vivo' }), debt({ name: 'água' }), debt({ name: 'Enel' })],
			'2026-12-02',
		)
		expect(calendar.days[9].entries.map((entry) => entry.name)).toEqual(['água', 'Enel', 'Vivo'])
	})
})
