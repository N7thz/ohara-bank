import { differenceInCalendarDays, subDays } from 'date-fns'
import { day } from '@/lib/dates'

// Lembrete semanal de importar os extratos: sai no sábado e, se o app só abrir no
// domingo, ainda sai no domingo. Uma vez por semana (chave pelo sábado)

/** Sábado desta semana quando hoje é sábado ou domingo; null nos outros dias */
export function reminderSaturday(today: Date): Date | null {
	const weekday = today.getUTCDay()
	if (weekday === 6) return today
	if (weekday === 0) return subDays(today, 1)
	return null
}

export const statementReminderKey = (saturday: Date) => `statements:${day(saturday)}`

export interface AccountImport {
	id: string
	name: string
	/** "AAAA-MM-DD" do lançamento mais recente; null = conta sem lançamentos */
	lastDate: string | null
	/** Dias desde o último lançamento até hoje */
	daysAgo: number | null
}

/** Contas da mais atrasada para a mais em dia */
export function accountImports(
	accounts: { id: string; bankName: string; number: string; lastDate: Date | null }[],
	today: Date,
): AccountImport[] {
	return accounts
		.map((account) => ({
			id: account.id,
			name: `${account.bankName} · ${account.number}`,
			lastDate: account.lastDate ? day(account.lastDate) : null,
			daysAgo: account.lastDate ? differenceInCalendarDays(today, account.lastDate) : null,
		}))
		.sort(
			(a, b) => (b.daysAgo ?? Number.POSITIVE_INFINITY) - (a.daysAgo ?? Number.POSITIVE_INFINITY),
		)
}
