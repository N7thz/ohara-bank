import { NextResponse } from 'next/server'
import { requireSession } from '@/lib/api-session'
import { day, localMonthStart, localToday, monthStart } from '@/lib/dates'
import { assignPayments, loadExpenses } from '@/lib/debts/match'
import { importCoverage } from '@/lib/import-coverage-query'
import { prisma } from '@/lib/prisma'
import { billHistory, findContacts, suggestBills } from '@/lib/recurring'
import { COUNTS_IN_TOTALS } from '@/lib/tags'

// Quanto do extrato olhar: um ano dá a sazonalidade da luz e os contatos do ano
const MONTHS_BACK = 12

export async function GET(request: Request) {
	const { session, response } = await requireSession(request)
	if (!session) return response

	const userId = session.user.id
	const today = localToday()
	const since = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - MONTHS_BACK, 1))

	const [transactions, expenses, debts, installments, coverage, cards] = await Promise.all([
		// Contatos: entradas e saídas, sem transferências entre contas próprias
		prisma.transaction.findMany({
			where: { AND: [{ account: { userId } }, COUNTS_IN_TOTALS, { date: { gte: since } }] },
			select: { date: true, amount: true, description: true },
			orderBy: { date: 'desc' },
		}),
		loadExpenses(userId, since),
		// Parceladas têm fim e valor fixo: ficam só na página de Dívidas
		prisma.debt.findMany({
			where: { userId, kind: { in: ['FIXED', 'RECURRING'] } },
			select: {
				id: true,
				name: true,
				kind: true,
				amount: true,
				dueDay: true,
				pattern: true,
				endMonth: true,
				// Situação marcada à mão no mês atual (paga por fora do extrato, não cobrada)
				statusOverrides: { where: { month: localMonthStart() }, select: { status: true } },
			},
			orderBy: { name: 'asc' },
		}),
		// Parceladas não aparecem aqui, mas disputam os pagamentos (ex.: compra parcelada na mesma loja)
		prisma.debt.findMany({
			where: { userId, kind: 'INSTALLMENT' },
			select: { id: true, startMonth: true, pattern: true },
		}),
		importCoverage(userId),
		prisma.bankAccount.findMany({
			where: { userId, type: 'CREDIT_CARD' },
			select: { id: true },
		}),
	])
	const cardIds = new Set(cards.map((card) => card.id))

	// Cada pagamento fica com uma conta só (a de padrão mais longo), como na página de Dívidas
	const owned = assignPayments(
		[
			...debts.map((debt) => ({
				id: debt.id,
				startMonth: new Date(0),
				endMonth: debt.endMonth,
				pattern: debt.pattern,
			})),
			...installments,
		],
		expenses,
	)

	// Contas já cadastradas: o padrão da dívida junta os nomes diferentes da mesma empresa
	// ("telefonica|vivo-rj"); o histórico vem do extrato inteiro, não só desde o cadastro
	// Encerradas antes deste mês (casa antiga, cancelada) saem da lista, mas seus padrões
	// continuam valendo para não voltarem como sugestão
	const currentMonth = localMonthStart()
	const open = debts.filter((debt) => !debt.endMonth || monthStart(debt.endMonth) >= currentMonth)
	const bills = open.map((debt) => {
		const mine = owned.get(debt.id) ?? new Set<string>()
		const payments = expenses.filter((tx) => mine.has(tx.id))
		const history = billHistory(payments, today, { dueDay: debt.dueDay })
		return {
			...history,
			debtId: debt.id,
			name: debt.name,
			// O tipo vem dos pagamentos (a internet "fixa" que subiu R$ 3 vira variável); sem pagamento, o cadastrado
			kind: history.count > 0 ? history.kind : debt.kind,
			amount: Number(debt.amount),
			statusOverride: debt.statusOverrides[0]?.status ?? null,
		}
	})

	return NextResponse.json({
		contacts: findContacts(
			transactions.map((tx) => ({ ...tx, amount: Number(tx.amount) })),
			today,
		),
		bills,
		suggestions: suggestBills(
			expenses.map((tx) => ({
				date: tx.date,
				amount: -tx.amount,
				description: tx.description,
				isCardPurchase: cardIds.has(tx.accountId),
			})),
			today,
			debts.map((debt) => debt.pattern),
		),
		importedUntil: coverage.until ? day(coverage.until) : null,
	})
}
