import { describe, expect, test } from 'bun:test'
import { accountImports, reminderSaturday, statementReminderKey } from './statement-reminder'

const date = (value: string) => new Date(`${value}T00:00:00Z`)

describe('lembrete de extratos', () => {
	test('sai no sábado e, atrasado, no domingo; a chave é a do sábado', () => {
		expect(reminderSaturday(date('2026-12-05'))?.toISOString()).toBe(
			date('2026-12-05').toISOString(),
		)
		expect(reminderSaturday(date('2026-12-06'))?.toISOString()).toBe(
			date('2026-12-05').toISOString(),
		)
		expect(reminderSaturday(date('2026-12-04'))).toBeNull()
		expect(reminderSaturday(date('2026-11-30'))).toBeNull()
		expect(statementReminderKey(date('2026-12-05'))).toBe('statements:2026-12-05')
	})

	test('contas da mais atrasada para a mais em dia', () => {
		const today = date('2026-12-05')
		const imports = accountImports(
			[
				{ id: 'a', bankName: 'Itaú', number: '1234/5678-9', lastDate: date('2026-12-03') },
				{ id: 'b', bankName: 'Pluxee', number: 'Alimentação', lastDate: date('2026-11-29') },
				{ id: 'c', bankName: 'Nubank', number: 'cartão', lastDate: null },
			],
			today,
		)
		expect(imports.map((account) => [account.id, account.daysAgo])).toEqual([
			['c', null],
			['b', 6],
			['a', 2],
		])
		expect(imports[1].name).toBe('Pluxee · Alimentação')
		expect(imports[1].lastDate).toBe('2026-11-29')
	})
})
