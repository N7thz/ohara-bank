'use client'

import Link from 'next/link'
import { TagDot } from '@/components/finance/tag-badge'
import { Card, CardContent } from '@/components/ui/card'
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from '@/components/ui/table'
import type { Report } from '@/hooks/finance/report'
import type { Tag } from '@/hooks/finance/tags'
import { formatCurrency } from '@/lib/format'
import { cn } from '@/lib/utils'
import { transactionsHref } from './links'

const percent = (ratio: number) =>
	`${(ratio * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`

interface StatProps {
	label: string
	value: string
	hint?: React.ReactNode
	className?: string
}

function Stat({ label, value, hint, className }: StatProps) {
	return (
		<Card>
			<CardContent className="flex flex-col gap-1">
				<span className="text-xs text-muted-foreground">{label}</span>
				<span className={cn('text-xl font-semibold tabular-nums', className)}>{value}</span>
				{hint && <span className="text-xs text-muted-foreground">{hint}</span>}
			</CardContent>
		</Card>
	)
}

// Saída: subir é ruim, então aumento em vermelho
function ExpenseDelta({ value, previous }: { value: number; previous: number | null }) {
	if (previous === null) return <span className="text-muted-foreground">—</span>
	const delta = value - previous
	if (Math.abs(delta) < 0.005) return <span className="text-muted-foreground">igual</span>
	return (
		<span className={delta > 0 ? 'text-negative' : 'text-positive'}>
			{delta > 0 ? '▲' : '▼'} {formatCurrency(Math.abs(delta))}
		</span>
	)
}

export function PeriodOverview({
	report,
	tags,
	accountId,
}: {
	report: Report
	tags: Tag[]
	accountId: string | undefined
}) {
	const { totals } = report
	const previous = report.previous.totals
	const tagById = new Map(tags.map((tag) => [tag.id, tag]))

	return (
		<div className="flex flex-col gap-6">
			<div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
				<Stat
					label="Gasto médio por dia"
					value={formatCurrency(totals.dailyExpense)}
					hint={
						previous ? (
							<ExpenseDelta value={totals.dailyExpense} previous={previous.dailyExpense} />
						) : undefined
					}
				/>
				<Stat
					label="Taxa de poupança"
					value={totals.savingsRate === null ? '—' : percent(totals.savingsRate)}
					className={
						totals.savingsRate === null
							? undefined
							: totals.savingsRate >= 0
								? 'text-positive'
								: 'text-negative'
					}
					hint={
						totals.savingsRate === null
							? 'Sem entradas no período'
							: previous?.savingsRate != null
								? `Antes: ${percent(previous.savingsRate)}`
								: 'Saldo ÷ entradas'
					}
				/>
				<Stat
					label="Transações"
					value={totals.count.toLocaleString('pt-BR')}
					hint={previous ? `Antes: ${previous.count.toLocaleString('pt-BR')}` : undefined}
				/>
				<Stat
					label="Entre contas próprias"
					value={formatCurrency(totals.excludedOut)}
					hint="Fora dos totais"
				/>
			</div>

			<Card>
				<CardContent>
					{report.byTag.length === 0 && report.untagged === 0 ? (
						<p className="text-sm text-muted-foreground">Nenhuma saída no período.</p>
					) : (
						<Table>
							<TableHeader>
								<TableRow>
									<TableHead>Tag</TableHead>
									<TableHead className="text-right">Gasto</TableHead>
									<TableHead className="text-right">vs anterior</TableHead>
									<TableHead className="hidden text-right sm:table-cell">Das saídas</TableHead>
									<TableHead className="hidden text-right md:table-cell">
										Orçamento no período
									</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								{report.byTag.map((row) => {
									const tag = tagById.get(row.tagId)
									const over = row.budget !== null && row.total > row.budget
									return (
										<TableRow key={row.tagId}>
											<TableCell>
												<Link
													href={transactionsHref(report, { tagId: row.tagId }, accountId)}
													className="flex items-center gap-2 font-medium hover:underline"
												>
													{tag && <TagDot color={tag.color} />}
													{tag?.name ?? 'Tag removida'}
												</Link>
											</TableCell>
											<TableCell className="text-right tabular-nums">
												{formatCurrency(row.total)}
											</TableCell>
											<TableCell className="text-right text-xs tabular-nums">
												<ExpenseDelta value={row.total} previous={row.previous} />
											</TableCell>
											<TableCell className="hidden text-right text-muted-foreground tabular-nums sm:table-cell">
												{totals.expense > 0 ? percent(row.total / totals.expense) : '—'}
											</TableCell>
											<TableCell
												className={cn(
													'hidden text-right tabular-nums md:table-cell',
													over ? 'text-negative' : 'text-muted-foreground',
												)}
											>
												{row.budget === null ? '—' : formatCurrency(row.budget)}
											</TableCell>
										</TableRow>
									)
								})}
								{report.untagged > 0 && (
									<TableRow>
										<TableCell>
											<Link
												href={transactionsHref(report, { tagId: 'none' }, accountId)}
												className="font-medium text-muted-foreground hover:underline"
											>
												Sem tag
											</Link>
										</TableCell>
										<TableCell className="text-right tabular-nums">
											{formatCurrency(report.untagged)}
										</TableCell>
										<TableCell />
										<TableCell className="hidden text-right text-muted-foreground tabular-nums sm:table-cell">
											{totals.expense > 0 ? percent(report.untagged / totals.expense) : '—'}
										</TableCell>
										<TableCell className="hidden md:table-cell" />
									</TableRow>
								)}
							</TableBody>
						</Table>
					)}
					<p className="pt-3 text-xs text-muted-foreground">
						Uma transação com duas tags conta nas duas. O orçamento mensal da tag é proporcional aos{' '}
						{report.days} dias do período.
					</p>
				</CardContent>
			</Card>
		</div>
	)
}
