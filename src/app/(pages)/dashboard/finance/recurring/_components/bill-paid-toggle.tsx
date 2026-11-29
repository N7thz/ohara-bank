'use client'

import { CheckIcon, CircleIcon, Undo2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { type DebtOverrideStatus, useSetDebtStatus } from '@/hooks/finance/debts'
import type { TrackedBill } from '@/hooks/finance/recurring'
import { billMonthStatus, paidByStatement } from '@/lib/bill-status'

/**
 * Marca a conta como paga no mês atual (paga por fora do extrato ou antes de importar).
 * Paga segundo o extrato não precisa de botão; marcada à mão pode ser desfeita
 */
export function BillPaidToggle({ bill }: { bill: TrackedBill }) {
	const { mutate: setStatus, isPending } = useSetDebtStatus()

	if (paidByStatement(bill)) return null

	const status = billMonthStatus(bill)
	const next: DebtOverrideStatus | null = bill.statusOverride === null ? 'PAID' : null

	function handleClick() {
		setStatus(
			{ id: bill.debtId, status: next },
			{
				onSuccess: () =>
					toast.success(
						next === 'PAID'
							? `"${bill.name}" marcada como paga neste mês`
							: `"${bill.name}" voltou para a situação do extrato`,
					),
				onError: () => toast.error('Não foi possível mudar a situação da conta'),
			},
		)
	}

	if (bill.statusOverride === null) {
		return (
			<Button
				variant="outline"
				size="sm"
				onClick={handleClick}
				disabled={isPending}
				aria-label={`Marcar ${bill.name} como paga neste mês`}
			>
				<CircleIcon />
				Marcar como paga
			</Button>
		)
	}

	return (
		<Button
			variant={status === 'paid' ? 'secondary' : 'ghost'}
			size="sm"
			onClick={handleClick}
			disabled={isPending}
			aria-label={`Desfazer a marcação de ${bill.name} neste mês`}
			title="Voltar para a situação achada no extrato"
		>
			{status === 'paid' ? <CheckIcon /> : <Undo2Icon />}
			{status === 'paid' ? 'Paga · desfazer' : 'Desfazer'}
		</Button>
	)
}
