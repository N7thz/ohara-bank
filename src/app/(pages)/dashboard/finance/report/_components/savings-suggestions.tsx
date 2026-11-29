'use client'

import {
	AlertTriangleIcon,
	ChevronRightIcon,
	CoffeeIcon,
	LandmarkIcon,
	type LucideIcon,
	RepeatIcon,
	SparklesIcon,
	StoreIcon,
	TagIcon,
	TrendingUpIcon,
	WalletIcon,
} from 'lucide-react'
import Link from 'next/link'
import { TagDot } from '@/components/finance/tag-badge'
import { Card, CardContent } from '@/components/ui/card'
import type { Report, SuggestionKind } from '@/hooks/finance/report'
import type { Tag } from '@/hooks/finance/tags'
import { formatCurrency } from '@/lib/format'
import { cn } from '@/lib/utils'
import { transactionsHref } from './links'

const ICONS: Record<SuggestionKind, LucideIcon> = {
	budget: WalletIcon,
	'tag-growth': TrendingUpIcon,
	'merchant-growth': StoreIcon,
	'small-purchases': CoffeeIcon,
	subscription: RepeatIcon,
	fees: LandmarkIcon,
	'negative-balance': AlertTriangleIcon,
	untagged: TagIcon,
}

interface SavingsSuggestionsProps {
	report: Report
	tags: Tag[]
	accountId: string | undefined
}

export function SavingsSuggestions({ report, tags, accountId }: SavingsSuggestionsProps) {
	const tagById = new Map(tags.map((tag) => [tag.id, tag]))

	if (report.suggestions.length === 0) {
		return (
			<Card>
				<CardContent className="flex items-center gap-3 text-sm text-muted-foreground">
					<SparklesIcon className="size-5 shrink-0 text-positive" />
					Nada fora do normal neste período: nenhum orçamento estourado, gasto subindo, cobrança
					repetida ou tarifa.
				</CardContent>
			</Card>
		)
	}

	return (
		<div className="grid gap-6 md:grid-cols-[2fr_3fr]">
			<div className="flex flex-col gap-1">
				<span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
					Dá para economizar
				</span>
				<span className="text-[clamp(2.5rem,5vw,4rem)] font-bold leading-none tracking-tight text-positive tabular-nums">
					{formatCurrency(report.potential.period)}
				</span>
				<span className="text-sm text-muted-foreground">
					no período, cerca de {formatCurrency(report.potential.monthly)} por mês, seguindo as{' '}
					{report.suggestions.filter((s) => s.potential !== null).length} sugestões com valor.
				</span>
				<p className="pt-4 text-sm text-muted-foreground">
					É uma estimativa: cada sugestão compara o período com a média dos 90 dias antes dele, com
					o orçamento da tag ou com o padrão das compras. Clique para ver as transações.
				</p>
			</div>

			<Card>
				<CardContent>
					<ul className="flex flex-col">
						{report.suggestions.map((suggestion) => {
							const Icon = ICONS[suggestion.kind]
							const tag =
								suggestion.tagId && suggestion.tagId !== 'none'
									? tagById.get(suggestion.tagId)
									: undefined
							const alert = suggestion.potential === null
							const href =
								suggestion.query || suggestion.tagId
									? transactionsHref(
											report,
											{ q: suggestion.query, tagId: suggestion.tagId },
											accountId,
										)
									: undefined

							const content = (
								<>
									<span
										className={cn(
											'flex size-8 shrink-0 items-center justify-center rounded-lg',
											alert ? 'bg-negative/10 text-negative' : 'bg-positive/10 text-positive',
										)}
									>
										<Icon className="size-4" />
									</span>
									<span className="flex min-w-0 flex-col gap-0.5">
										<span className="flex items-center gap-2 font-medium">
											{tag && <TagDot color={tag.color} />}
											<span className="truncate">{suggestion.title}</span>
										</span>
										<span className="text-sm text-muted-foreground">{suggestion.detail}</span>
									</span>
									<span className="flex items-center gap-1 self-start text-right">
										{suggestion.potential !== null && suggestion.monthlyPotential !== null && (
											<span className="flex flex-col">
												<span className="font-semibold text-positive tabular-nums">
													{formatCurrency(suggestion.potential)}
												</span>
												<span className="text-xs text-muted-foreground tabular-nums">
													≈ {formatCurrency(suggestion.monthlyPotential)}/mês
												</span>
											</span>
										)}
										{href && (
											<ChevronRightIcon className="size-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
										)}
									</span>
								</>
							)
							const className =
								'group grid grid-cols-[auto_minmax(0,1fr)_auto] gap-3 rounded-lg px-2 py-3'

							return (
								<li key={`${suggestion.kind}-${suggestion.title}`}>
									{href ? (
										<Link
											href={href}
											className={cn(className, 'transition-colors hover:bg-muted/60')}
										>
											{content}
										</Link>
									) : (
										<div className={className}>{content}</div>
									)}
								</li>
							)
						})}
					</ul>
				</CardContent>
			</Card>
		</div>
	)
}
