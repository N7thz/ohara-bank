import { coveredUntil } from './import-coverage'
import { prisma } from './prisma'
import { COUNTS_IN_TOTALS } from './tags'

/** Último lançamento de cada conta e até onde todas as contas ativas estão importadas */
export async function importCoverage(userId: string) {
	const [latest, counted] = await Promise.all([
		prisma.transaction.groupBy({
			by: ['accountId'],
			where: { account: { userId } },
			_max: { date: true },
		}),
		prisma.transaction.groupBy({
			by: ['accountId'],
			where: { AND: [{ account: { userId } }, COUNTS_IN_TOTALS] },
		}),
	])
	const countedIds = new Set(counted.map((row) => row.accountId))
	const accounts = latest.flatMap(({ accountId, _max }) =>
		_max.date ? [{ accountId, lastDate: _max.date, counts: countedIds.has(accountId) }] : [],
	)
	return {
		until: coveredUntil(accounts),
		byAccount: new Map(accounts.map((account) => [account.accountId, account.lastDate])),
	}
}
