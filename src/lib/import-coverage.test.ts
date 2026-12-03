import { describe, expect, test } from 'bun:test'
import { coveredUntil } from './import-coverage'

const account = (date: string, counts = true) => ({
	accountId: date,
	lastDate: new Date(`${date}T00:00:00Z`),
	counts,
})
const until = (...accounts: ReturnType<typeof account>[]) =>
	coveredUntil(accounts)?.toISOString().slice(0, 10) ?? null

describe('coveredUntil', () => {
	test('sem contas: null', () => {
		expect(until()).toBeNull()
	})
	test('vale a conta ativa mais atrasada', () => {
		expect(until(account('2026-11-30'), account('2026-11-20'))).toBe('2026-11-20')
	})
	test('conta parada há mais de 60 dias não segura a data', () => {
		expect(until(account('2026-11-30'), account('2026-09-01'))).toBe('2026-11-30')
		expect(until(account('2026-11-30'), account('2026-10-01'))).toBe('2026-10-01')
	})
	test('conta toda fora dos totais não segura nem adianta a data', () => {
		expect(until(account('2026-11-20'), account('2026-11-05', false))).toBe('2026-11-20')
		expect(until(account('2026-11-20'), account('2026-11-30', false))).toBe('2026-11-20')
	})
	test('só há contas fora dos totais: valem elas', () => {
		expect(until(account('2026-11-05', false))).toBe('2026-11-05')
	})
})
