// Até onde os extratos estão importados: uma regra só para e-mails, Dívidas, Recorrentes e
// Resumo. Sem Prisma aqui, para testar; a consulta fica em import-coverage-query.ts

const DAY_MS = 86_400_000
/** Conta sem lançamento há mais que isso (em relação à mais recente) não segura a data */
const ACTIVE_DAYS = 60

export interface AccountCoverage {
	accountId: string
	lastDate: Date
	/** Tem transação que conta nos totais; vale-alimentação (toda fora dos totais) não tem */
	counts: boolean
}

/**
 * O menor "último dia" entre as contas ativas. Conta toda fora dos totais só entra se não houver
 * outra: um vale parado não atrasa os resumos nem decide se uma conta está atrasada
 */
export function coveredUntil(accounts: AccountCoverage[]): Date | null {
	const counted = accounts.filter((account) => account.counts)
	const times = (counted.length > 0 ? counted : accounts).map((item) => item.lastDate.getTime())
	if (times.length === 0) return null
	const newest = Math.max(...times)
	return new Date(Math.min(...times.filter((time) => newest - time <= ACTIVE_DAYS * DAY_MS)))
}
