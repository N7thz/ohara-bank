// Situação de uma conta fixa ou recorrente no mês atual: o que o extrato mostra, corrigido pelo
// que a pessoa marcou à mão (paga por fora do extrato, ainda a pagar, não cobrada)

export type BillOverride = 'PAID' | 'PENDING' | 'SKIPPED'

export interface BillMonth {
	/** Total achado no extrato no mês atual */
	paidThisMonth: number
	/** Média dos últimos meses pagos: o palpite para o mês */
	estimate: number
	/** Teve pagamento nos últimos meses */
	active: boolean
	statusOverride: BillOverride | null
}

export type BillMonthStatus = 'paid' | 'pending' | 'skipped'

export function billMonthStatus(bill: BillMonth): BillMonthStatus {
	if (bill.statusOverride === 'SKIPPED') return 'skipped'
	if (bill.statusOverride === 'PAID') return 'paid'
	if (bill.statusOverride === 'PENDING') return 'pending'
	return bill.paidThisMonth > 0 ? 'paid' : 'pending'
}

/** Paga segundo o extrato, sem marcação: a marcação não é necessária */
export const paidByStatement = (bill: BillMonth) =>
	bill.statusOverride === null && bill.paidThisMonth > 0

/** Entra nas contas do mês: ativa, ou marcada à mão mesmo sem pagamento recente no extrato */
export const countsThisMonth = (bill: BillMonth) =>
	bill.statusOverride !== 'SKIPPED' && (bill.active || bill.statusOverride === 'PAID')

/**
 * Quanto a conta custa e quanto já foi pago no mês. Paga por fora do extrato conta pela
 * estimativa; não cobrada não conta
 */
export function billMonthAmounts(bill: BillMonth) {
	if (!countsThisMonth(bill)) return { expected: 0, paid: 0 }
	const status = billMonthStatus(bill)
	// Marcada "a pagar" com um pagamento parcial no extrato: o pago continua contando
	const paid =
		status === 'paid'
			? bill.paidThisMonth > 0
				? bill.paidThisMonth
				: bill.estimate
			: bill.paidThisMonth
	return { expected: Math.max(paid, bill.estimate), paid }
}
