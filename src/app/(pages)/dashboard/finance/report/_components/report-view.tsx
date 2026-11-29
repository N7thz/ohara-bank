'use client'

import { UTCDate } from '@date-fns/utc'
import { endOfMonth, format, startOfMonth, startOfYear, subDays, subMonths } from 'date-fns'
import { FileChartColumnIcon } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { HeroMetric } from '@/components/finance/hero-metric'
import { PageHeader } from '@/components/page-header'
import { PageSection } from '@/components/page-section'
import { QueryError } from '@/components/query-error'
import { Button } from '@/components/ui/button'
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from '@/components/ui/empty'
import { Input } from '@/components/ui/input'
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useBankAccounts } from '@/hooks/finance/accounts'
import { type ReportFilters, useFinanceReport } from '@/hooks/finance/report'
import { useTags } from '@/hooks/finance/tags'
import { day, localToday } from '@/lib/dates'
import { formatCurrency, formatDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import { PeriodOverview } from './period-overview'
import { ReportMerchants } from './report-merchants'
import { SavingsSuggestions } from './savings-suggestions'

const ALL = 'all'

const PRESETS = [
	{ value: 'month', label: 'Este mês' },
	{ value: 'last-month', label: 'Mês passado' },
	{ value: '30d', label: 'Últimos 30 dias' },
	{ value: '90d', label: 'Últimos 90 dias' },
	{ value: 'year', label: 'Este ano' },
	{ value: 'custom', label: 'Personalizado' },
] as const

type Preset = (typeof PRESETS)[number]['value']

/** Intervalo do atalho, em datas do app (meia-noite UTC do dia em São Paulo) */
function presetRange(preset: Exclude<Preset, 'custom'>) {
	const today = new UTCDate(localToday())
	switch (preset) {
		case 'month':
			return { start: day(startOfMonth(today)), end: day(today) }
		case 'last-month': {
			const last = subMonths(startOfMonth(today), 1)
			return { start: day(last), end: day(endOfMonth(last)) }
		}
		case '30d':
			return { start: day(subDays(today, 29)), end: day(today) }
		case '90d':
			return { start: day(subDays(today, 89)), end: day(today) }
		case 'year':
			return { start: day(startOfYear(today)), end: day(today) }
	}
}

const isDay = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value)

interface DeltaProps {
	value: number
	previous: number | undefined
	/** Se subir é bom (entradas, saldo) ou ruim (saídas) */
	upIsGood: boolean
}

// "▲ R$ 120,00 vs anterior", verde quando a mudança é boa
function Delta({ value, previous, upIsGood }: DeltaProps) {
	if (previous === undefined) return <span>Sem dados do período anterior</span>
	const delta = value - previous
	if (delta === 0) return <span>Igual ao período anterior</span>
	return (
		<span className={delta > 0 === upIsGood ? 'text-positive' : 'text-negative'}>
			{delta > 0 ? '▲' : '▼'} {formatCurrency(Math.abs(delta))} vs anterior
		</span>
	)
}

export function ReportView() {
	const [preset, setPreset] = useState<Preset>('month')
	const [custom, setCustom] = useState(() => presetRange('month'))
	const [accountId, setAccountId] = useState(ALL)

	const range = preset === 'custom' ? custom : presetRange(preset)
	const rangeError = !isDay(range.start) || !isDay(range.end) || range.start > range.end
	const filters: ReportFilters | undefined = rangeError
		? undefined
		: { ...range, ...(accountId !== ALL && { accountId }) }

	const { data: accounts = [] } = useBankAccounts()
	const { data: tags = [] } = useTags()
	const { data, isLoading, isError, isPlaceholderData, refetch, isRefetching } =
		useFinanceReport(filters)

	const accountItems = [
		{ value: ALL, label: 'Todas as contas' },
		...accounts.map((account) => ({
			value: account.id,
			label: `${account.bankName} · ${account.number}`,
		})),
	]
	const previous = data?.previous.totals ?? undefined
	const empty = data && data.totals.count === 0 && !previous

	return (
		<div className="stagger page-stack">
			<PageHeader
				eyebrow={
					rangeError
						? undefined
						: `${formatDate(range.start)} a ${formatDate(range.end)}${data ? ` · ${data.days} ${data.days === 1 ? 'dia' : 'dias'}` : ''}`
				}
				title="Relatório"
				description="Resumo de qualquer período, comparado com o período anterior de mesmo tamanho, e onde dá para economizar. Sem as transferências entre contas próprias."
				aside={
					!rangeError && (
						<HeroMetric
							label="Saldo do período"
							value={data?.totals.balance}
							className={data ? (data.totals.balance >= 0 ? 'text-positive' : 'text-negative') : ''}
							hint={
								data && <Delta value={data.totals.balance} previous={previous?.balance} upIsGood />
							}
							items={
								data && [
									{
										label: 'Entradas',
										value: data.totals.income,
										hint: <Delta value={data.totals.income} previous={previous?.income} upIsGood />,
									},
									{
										label: 'Saídas',
										value: data.totals.expense,
										hint: (
											<Delta
												value={data.totals.expense}
												previous={previous?.expense}
												upIsGood={false}
											/>
										),
									},
								]
							}
							footnote={
								data &&
								data.potential.period > 0 &&
								`Economia possível: ${formatCurrency(data.potential.period)} no período (≈ ${formatCurrency(data.potential.monthly)}/mês).`
							}
						/>
					)
				}
			>
				<div className="flex flex-wrap items-end gap-2">
					<Select
						items={PRESETS.map((item) => ({ value: item.value, label: item.label }))}
						value={preset}
						onValueChange={(value) => {
							if (!value) return
							// Personalizado começa do intervalo que estava na tela
							if (value === 'custom' && preset !== 'custom') setCustom(range)
							setPreset(value as Preset)
						}}
					>
						<SelectTrigger className="min-w-44" aria-label="Período">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectGroup>
								{PRESETS.map((item) => (
									<SelectItem key={item.value} value={item.value}>
										{item.label}
									</SelectItem>
								))}
							</SelectGroup>
						</SelectContent>
					</Select>

					{preset === 'custom' && (
						<>
							<Input
								type="date"
								aria-label="Início"
								className="w-auto"
								value={custom.start}
								max={custom.end || undefined}
								onChange={(event) => setCustom((prev) => ({ ...prev, start: event.target.value }))}
								aria-invalid={rangeError || undefined}
							/>
							<span className="self-center text-sm text-muted-foreground">a</span>
							<Input
								type="date"
								aria-label="Fim"
								className="w-auto"
								value={custom.end}
								min={custom.start || undefined}
								max={format(new UTCDate(localToday()), 'yyyy-MM-dd')}
								onChange={(event) => setCustom((prev) => ({ ...prev, end: event.target.value }))}
								aria-invalid={rangeError || undefined}
							/>
						</>
					)}

					<Select
						items={accountItems}
						value={accountId}
						onValueChange={(value) => setAccountId(value ?? ALL)}
					>
						<SelectTrigger className="min-w-48" aria-label="Conta">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectGroup>
								{accountItems.map((item) => (
									<SelectItem key={item.value} value={item.value}>
										{item.label}
									</SelectItem>
								))}
							</SelectGroup>
						</SelectContent>
					</Select>
				</div>
				{rangeError && <p className="text-sm text-negative">Escolha um início antes do fim.</p>}
				{isError && (
					<QueryError
						message="Não foi possível carregar o relatório."
						onRetry={() => refetch()}
						retrying={isRefetching}
					/>
				)}
			</PageHeader>

			{isLoading && <Skeleton className="h-96" />}

			{empty && (
				<Empty className="border">
					<EmptyHeader>
						<EmptyMedia variant="icon">
							<FileChartColumnIcon />
						</EmptyMedia>
						<EmptyTitle>Nenhuma transação no período</EmptyTitle>
						<EmptyDescription>
							Escolha outro período ou importe um extrato que cubra essas datas.
						</EmptyDescription>
					</EmptyHeader>
					<EmptyContent>
						<Button nativeButton={false} render={<Link href="/dashboard/finance" />}>
							Ir para Contas
						</Button>
					</EmptyContent>
				</Empty>
			)}

			{data && !empty && (
				// Ao trocar o filtro, mantém o que está na tela, mais apagado, até os dados novos chegarem
				<div className={cn('section-stack', isPlaceholderData && 'opacity-60')}>
					<PageSection
						title="Sugestões de economia"
						description="Calculadas a partir das suas transações: orçamentos estourados, gastos que cresceram, cobranças repetidas, compras pequenas frequentes e tarifas."
					>
						<SavingsSuggestions report={data} tags={tags} accountId={filters?.accountId} />
					</PageSection>

					<PageSection
						title="Resumo do período"
						description={`Comparado com ${formatDate(data.previous.start)} a ${formatDate(data.previous.end)}.`}
					>
						<PeriodOverview report={data} tags={tags} accountId={filters?.accountId} />
					</PageSection>

					<PageSection title="Para onde foi o dinheiro">
						<ReportMerchants report={data} tags={tags} accountId={filters?.accountId} />
					</PageSection>
				</div>
			)}
		</div>
	)
}
