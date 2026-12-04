import { describe, expect, test } from 'bun:test'

// match.ts importa o Prisma, que exige DATABASE_URL ao carregar (nenhuma consulta é feita aqui)
process.env.DATABASE_URL ??= 'postgresql://teste@localhost:5432/teste'
const { assignPayments, endMonthOf } = await import('./match')

const utc = (iso: string) => new Date(`${iso}T00:00:00Z`)

function expense(id: string, date: string, text: string) {
	return { id, date: utc(date), accountId: 'a', amount: 100, description: text, text }
}

describe('conta encerrada (mudança de casa)', () => {
	test('o último mês é o encerramento, mesmo em conta fixa', () => {
		const end = endMonthOf(
			{
				kind: 'RECURRING',
				startMonth: utc('2026-03-01'),
				endMonth: utc('2026-11-15'),
				installments: null,
				paidBefore: 0,
			},
			[],
			utc('2026-12-01'),
		)
		expect(end?.toISOString().slice(0, 10)).toBe('2026-11-01')
	})

	test('sem encerramento, fixa não termina', () => {
		const end = endMonthOf(
			{ kind: 'FIXED', startMonth: utc('2026-03-01'), installments: null, paidBefore: 0 },
			[],
			utc('2026-12-01'),
		)
		expect(end).toBeNull()
	})

	test('pagamento depois do encerramento fica com a conta nova de mesmo trecho', () => {
		const owned = assignPayments(
			[
				{
					id: 'antiga',
					startMonth: utc('2026-01-01'),
					endMonth: utc('2026-11-01'),
					pattern: 'enel',
				},
				{ id: 'nova', startMonth: utc('2026-12-01'), endMonth: null, pattern: 'enel' },
			],
			[expense('nov', '2026-11-10', 'enel distri'), expense('dez', '2026-12-10', 'enel distri')],
		)
		expect([...(owned.get('antiga') ?? [])]).toEqual(['nov'])
		expect([...(owned.get('nova') ?? [])]).toEqual(['dez'])
	})
})
