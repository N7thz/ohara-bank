import { describe, expect, test } from 'bun:test'
import { type BillMonth, billMonthAmounts, billMonthStatus, paidByStatement } from './bill-status'

const bill = (overrides: Partial<BillMonth> = {}): BillMonth => ({
	paidThisMonth: 0,
	estimate: 100,
	active: true,
	statusOverride: null,
	...overrides,
})

describe('billMonthStatus', () => {
	test('sem marcação: vem do extrato', () => {
		expect(billMonthStatus(bill())).toBe('pending')
		expect(billMonthStatus(bill({ paidThisMonth: 98 }))).toBe('paid')
		expect(paidByStatement(bill({ paidThisMonth: 98 }))).toBe(true)
	})
	test('marcada à mão vale mais que o extrato', () => {
		expect(billMonthStatus(bill({ statusOverride: 'PAID' }))).toBe('paid')
		expect(billMonthStatus(bill({ paidThisMonth: 50, statusOverride: 'PENDING' }))).toBe('pending')
		expect(billMonthStatus(bill({ paidThisMonth: 50, statusOverride: 'SKIPPED' }))).toBe('skipped')
		expect(paidByStatement(bill({ paidThisMonth: 98, statusOverride: 'PAID' }))).toBe(false)
	})
})

describe('billMonthAmounts', () => {
	test('a pagar: estimativa esperada, nada pago', () => {
		expect(billMonthAmounts(bill())).toEqual({ expected: 100, paid: 0 })
	})
	test('paga no extrato: o valor pago', () => {
		expect(billMonthAmounts(bill({ paidThisMonth: 120 }))).toEqual({ expected: 120, paid: 120 })
		expect(billMonthAmounts(bill({ paidThisMonth: 80 }))).toEqual({ expected: 100, paid: 80 })
	})
	test('paga por fora do extrato: conta pela estimativa', () => {
		expect(billMonthAmounts(bill({ statusOverride: 'PAID' }))).toEqual({ expected: 100, paid: 100 })
	})
	test('marcada paga conta mesmo sem pagamento recente (mercado, conta nova)', () => {
		expect(billMonthAmounts(bill({ active: false, statusOverride: 'PAID' }))).toEqual({
			expected: 100,
			paid: 100,
		})
		expect(billMonthAmounts(bill({ active: false }))).toEqual({ expected: 0, paid: 0 })
	})
	test('não cobrada no mês: fora da conta', () => {
		expect(billMonthAmounts(bill({ paidThisMonth: 50, statusOverride: 'SKIPPED' }))).toEqual({
			expected: 0,
			paid: 0,
		})
	})
	test('marcada a pagar com pagamento parcial no extrato', () => {
		expect(billMonthAmounts(bill({ paidThisMonth: 30, statusOverride: 'PENDING' }))).toEqual({
			expected: 100,
			paid: 30,
		})
	})
})
