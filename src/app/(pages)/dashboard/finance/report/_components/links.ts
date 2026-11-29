import type { Report } from '@/hooks/finance/report'

/**
 * Lista de transações filtrada. A lista só filtra por mês: com o intervalo dentro de um mês,
 * abre nele; senão, abre todos os meses com a busca
 */
export function transactionsHref(
	report: Pick<Report, 'start' | 'end'>,
	filter: { q?: string; tagId?: string },
	accountId: string | undefined,
) {
	const params = new URLSearchParams()
	if (filter.q) params.set('q', filter.q)
	if (filter.tagId) params.set('tagId', filter.tagId)
	if (report.start.slice(0, 7) === report.end.slice(0, 7))
		params.set('month', report.start.slice(0, 7))
	if (accountId) params.set('accountId', accountId)
	return `/dashboard/finance/transactions?${params}`
}
