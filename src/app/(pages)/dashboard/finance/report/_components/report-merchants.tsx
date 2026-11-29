'use client'

import { ChevronRightIcon } from 'lucide-react'
import Link from 'next/link'
import { TagDot } from '@/components/finance/tag-badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { Report } from '@/hooks/finance/report'
import type { Tag } from '@/hooks/finance/tags'
import { formatCurrency, formatDate } from '@/lib/format'
import { transactionsHref } from './links'

interface ReportMerchantsProps {
	report: Report
	tags: Tag[]
	accountId: string | undefined
}

export function ReportMerchants({ report, tags, accountId }: ReportMerchantsProps) {
	if (report.merchants.length === 0) {
		return <p className="text-sm text-muted-foreground">Nenhuma saída no período.</p>
	}

	const tagById = new Map(tags.map((tag) => [tag.id, tag]))
	const max = report.merchants[0].total

	return (
		<div className="grid gap-6 md:grid-cols-[3fr_2fr]">
			<Card>
				<CardHeader>
					<CardTitle className="text-base">Onde mais gastou</CardTitle>
				</CardHeader>
				<CardContent>
					<ol className="flex flex-col">
						{report.merchants.map((merchant, index) => {
							const tag = merchant.tagId ? tagById.get(merchant.tagId) : undefined
							const delta = merchant.previous === null ? null : merchant.total - merchant.previous
							return (
								<li key={merchant.query}>
									<Link
										href={transactionsHref(report, { q: merchant.query }, accountId)}
										className="group grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 rounded-lg px-2 py-2.5 transition-colors hover:bg-muted/60"
									>
										<span className="text-sm text-muted-foreground tabular-nums">{index + 1}</span>
										<span className="flex min-w-0 items-center gap-2">
											<span className="truncate font-medium">{merchant.name}</span>
											{tag && (
												<span className="hidden shrink-0 items-center gap-1 text-xs text-muted-foreground sm:flex">
													<TagDot color={tag.color} />
													{tag.name}
												</span>
											)}
										</span>
										<span className="flex items-center gap-1 text-right font-medium tabular-nums">
											{formatCurrency(merchant.total)}
											<ChevronRightIcon className="size-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
										</span>

										<span />
										<span className="h-1.5 overflow-hidden rounded-full bg-muted">
											<span
												className="block h-full origin-left rounded-full bg-primary transition-transform duration-700 ease-out"
												style={{ transform: `scaleX(${max > 0 ? merchant.total / max : 0})` }}
											/>
										</span>
										<span className="flex justify-end gap-2 text-xs tabular-nums">
											<span className="text-muted-foreground">
												{merchant.count} {merchant.count === 1 ? 'compra' : 'compras'}
											</span>
											{delta !== null && Math.abs(delta) >= 0.005 && (
												<span className={delta > 0 ? 'text-negative' : 'text-positive'}>
													{delta > 0 ? '▲' : '▼'} {formatCurrency(Math.abs(delta))}
												</span>
											)}
										</span>
									</Link>
								</li>
							)
						})}
					</ol>
					{report.otherMerchants.count > 0 && (
						<p className="px-2 pt-2 text-xs text-muted-foreground">
							Mais {report.otherMerchants.count}{' '}
							{report.otherMerchants.count === 1 ? 'lugar' : 'lugares'} somando{' '}
							{formatCurrency(report.otherMerchants.total)}.
						</p>
					)}
				</CardContent>
			</Card>

			<Card>
				<CardHeader>
					<CardTitle className="text-base">Maiores gastos</CardTitle>
				</CardHeader>
				<CardContent>
					<ol className="flex flex-col divide-y">
						{report.biggest.map((item) => (
							<li
								key={`${item.date}-${item.description}-${item.amount}`}
								className="flex items-center justify-between gap-3 py-2.5"
							>
								<span className="flex min-w-0 flex-col">
									<span className="truncate font-medium" title={item.description}>
										{item.name}
									</span>
									<span className="text-xs text-muted-foreground">{formatDate(item.date)}</span>
								</span>
								<span className="font-medium tabular-nums">{formatCurrency(item.amount)}</span>
							</li>
						))}
					</ol>
				</CardContent>
			</Card>
		</div>
	)
}
