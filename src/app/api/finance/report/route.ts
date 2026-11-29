import { NextResponse } from 'next/server'
import { z } from 'zod'
import { requireSession } from '@/lib/api-session'
import { prisma } from '@/lib/prisma'
import { buildReport, historyStart, rangeDays } from '@/lib/report'
import { searchParamsObject } from '@/lib/transaction-filters'

// Relatório de um intervalo livre: totais, gastos por tag e por lugar e sugestões de economia,
// comparando com o período anterior de mesmo tamanho

/** Até 2 anos: o período anterior dobra a busca */
const MAX_DAYS = 731

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

const querySchema = z
	.object({
		/** AAAA-MM-DD, inclusive */
		start: day,
		end: day,
		accountId: z.string().optional(),
	})
	.refine(({ start, end }) => start <= end, { message: 'Início depois do fim' })

export async function GET(request: Request) {
	const { session, response } = await requireSession(request)
	if (!session) return response

	const query = querySchema.safeParse(searchParamsObject(request))
	if (!query.success) {
		return NextResponse.json({ error: 'Período inválido' }, { status: 400 })
	}

	const { start, end, accountId } = query.data
	// Datas gravadas à meia-noite UTC
	const range = { start: new Date(`${start}T00:00:00Z`), end: new Date(`${end}T00:00:00Z`) }
	if (Number.isNaN(range.start.getTime()) || Number.isNaN(range.end.getTime())) {
		return NextResponse.json({ error: 'Período inválido' }, { status: 400 })
	}
	if (rangeDays(range) > MAX_DAYS) {
		return NextResponse.json({ error: 'Período de até 2 anos' }, { status: 400 })
	}

	// Período anterior e a média do histórico, para as sugestões
	const since = historyStart(range)
	const endExclusive = new Date(range.end)
	endExclusive.setUTCDate(endExclusive.getUTCDate() + 1)

	const [transactions, tags] = await Promise.all([
		prisma.transaction.findMany({
			where: {
				account: { userId: session.user.id },
				...(accountId && { accountId }),
				date: { gte: since, lt: endExclusive },
			},
			select: {
				date: true,
				amount: true,
				description: true,
				tags: { select: { tagId: true, tag: { select: { excludeFromTotals: true } } } },
			},
		}),
		prisma.tag.findMany({
			where: { userId: session.user.id },
			select: { id: true, name: true, monthlyBudget: true, excludeFromTotals: true },
		}),
	])

	const report = buildReport({
		range,
		tags: tags.map((tag) => ({
			...tag,
			monthlyBudget: tag.monthlyBudget === null ? null : Number(tag.monthlyBudget),
		})),
		transactions: transactions.map((tx) => ({
			date: tx.date,
			amount: Number(tx.amount),
			description: tx.description,
			tagIds: tx.tags.map(({ tagId }) => tagId),
			excluded: tx.tags.some(({ tag }) => tag.excludeFromTotals),
		})),
	})

	return NextResponse.json(report)
}
