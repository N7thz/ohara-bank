'use client'

import { keepPreviousData, queryOptions, useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { localMonthStart, localTodayKey } from '@/lib/dates'
import type { Report } from '@/lib/report'
import { financeKeys } from './keys'

// /api/finance/report

export type { Report, ReportTotals, Suggestion, SuggestionKind } from '@/lib/report'

export interface ReportFilters {
	/** AAAA-MM-DD, inclusive */
	start: string
	end: string
	accountId?: string
}

/** Primeira visão: do dia 1 do mês até hoje */
export function defaultReportFilters(): ReportFilters {
	return { start: localMonthStart().toISOString().slice(0, 10), end: localTodayKey() }
}

export function reportQuery(filters: ReportFilters) {
	return queryOptions({
		queryKey: financeKeys.report(filters),
		queryFn: async () => {
			const { data } = await api.get<Report>('/finance/report', { params: filters })
			return data
		},
	})
}

export function useFinanceReport(filters: ReportFilters | undefined) {
	return useQuery({
		...reportQuery(filters ?? { start: '', end: '' }),
		enabled: !!filters,
		placeholderData: keepPreviousData,
	})
}
