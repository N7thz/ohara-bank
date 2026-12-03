// Calendário de vencimentos do mês: em que dia cai cada conta e quanto falta pagar. Sem
// Prisma aqui, para servir no cliente e nos testes. Datas em "AAAA-MM-DD" (UTC)

export type DueStatus = 'paid' | 'partial' | 'pending' | 'late' | 'skipped'

export interface DueDebt {
	id: string
	name: string
	amount: number
	dueDay: number | null
	paidThisMonth: number
	/** Situação no mês atual, como vem de /api/finance/debts */
	status: string
}

export interface DueEntry {
	id: string
	name: string
	amount: number
	/** Quanto ainda falta pagar no mês; 0 se paga ou não cobrada */
	remaining: number
	status: DueStatus
}

const DUE_STATUSES = new Set<string>(['paid', 'partial', 'pending', 'late', 'skipped'])
/** Janela do total "vence nos próximos dias", contando hoje */
export const UPCOMING_DAYS = 7

const pad = (value: number) => String(value).padStart(2, '0')

function entryOf(debt: DueDebt): DueEntry | null {
	// Quitada ou que ainda não começou não vence neste mês
	if (!DUE_STATUSES.has(debt.status)) return null
	const status = debt.status as DueStatus
	const open = status === 'pending' || status === 'late' || status === 'partial'
	const remaining = open
		? Math.max(0, Math.round((debt.amount - debt.paidThisMonth) * 100) / 100)
		: 0
	return { id: debt.id, name: debt.name, amount: debt.amount, remaining, status }
}

/**
 * Contas do mês de `today` por dia de vencimento (dia 31 em mês curto cai no último dia), as
 * sem dia cadastrado e o total que vence de hoje até UPCOMING_DAYS − 1 dias à frente
 */
export function dueCalendar(debts: DueDebt[], today: string) {
	const [year, month, todayDay] = today.split('-').map(Number)
	const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
	const byDay = new Map<number, DueEntry[]>()
	const undated: DueEntry[] = []

	for (const debt of debts) {
		const entry = entryOf(debt)
		if (!entry) continue
		if (!debt.dueDay) {
			undated.push(entry)
			continue
		}
		const day = Math.min(debt.dueDay, lastDay)
		byDay.set(day, [...(byDay.get(day) ?? []), entry])
	}

	const byName = (a: DueEntry, b: DueEntry) => a.name.localeCompare(b.name, 'pt-BR')
	const days = Array.from({ length: lastDay }, (_, index) => {
		const day = index + 1
		return {
			date: `${year}-${pad(month)}-${pad(day)}`,
			day,
			entries: (byDay.get(day) ?? []).sort(byName),
		}
	})

	const cents = (entries: DueEntry[]) =>
		entries.reduce((sum, entry) => sum + Math.round(entry.remaining * 100), 0) / 100
	const upcoming = days
		.filter((day) => day.day >= todayDay && day.day < todayDay + UPCOMING_DAYS)
		.flatMap((day) => day.entries)
		.filter((entry) => entry.remaining > 0 && entry.status !== 'late')
	const late = days.flatMap((day) => day.entries).filter((entry) => entry.status === 'late')

	return {
		days,
		undated: undated.sort(byName),
		upcoming: { total: cents(upcoming), count: upcoming.length },
		late: { total: cents(late), count: late.length },
	}
}
