'use client'

import { utc } from '@date-fns/utc'
import { format } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import {
	CheckIcon,
	CircleAlertIcon,
	CircleDashedIcon,
	ClockIcon,
	MinusCircleIcon,
} from 'lucide-react'
import { PageSection } from '@/components/page-section'
import { Card, CardContent } from '@/components/ui/card'
import type { Debt } from '@/hooks/finance/debts'
import { type DueEntry, type DueStatus, dueCalendar, UPCOMING_DAYS } from '@/lib/due-calendar'
import { formatCurrency } from '@/lib/format'
import { cn } from '@/lib/utils'

const WEEKDAYS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom']

// A situação vem sempre com ícone e texto; a cor só reforça
const STATUS: Record<DueStatus, { label: string; icon: typeof CheckIcon; className: string }> = {
	paid: { label: 'Paga', icon: CheckIcon, className: 'text-positive' },
	partial: { label: 'Paga em parte', icon: CircleDashedIcon, className: 'text-warning' },
	pending: { label: 'A pagar', icon: ClockIcon, className: 'text-muted-foreground' },
	late: { label: 'Atrasada', icon: CircleAlertIcon, className: 'text-negative' },
	skipped: { label: 'Não cobrada', icon: MinusCircleIcon, className: 'text-muted-foreground' },
}

/** Valor mostrado: o que falta quando ainda há algo a pagar, senão o valor da conta */
const shownValue = (entry: DueEntry) => (entry.remaining > 0 ? entry.remaining : entry.amount)

function describe(entry: DueEntry) {
	const status = STATUS[entry.status].label.toLowerCase()
	return entry.status === 'partial'
		? `${entry.name}: ${status}, faltam ${formatCurrency(entry.remaining)}`
		: `${entry.name}: ${formatCurrency(shownValue(entry))}, ${status}`
}

function EntryLine({ entry, compact }: { entry: DueEntry; compact?: boolean }) {
	const { icon: Icon, className, label } = STATUS[entry.status]
	const settled = entry.status === 'paid' || entry.status === 'skipped'
	return (
		<li
			className={cn('flex min-w-0 items-start gap-1.5 text-xs', settled && 'text-muted-foreground')}
			title={compact ? describe(entry) : undefined}
		>
			<Icon className={cn('mt-px size-3.5 shrink-0', className)} aria-hidden="true" />
			<span className="sr-only">{describe(entry)}</span>
			<span className="flex min-w-0 flex-1 flex-col" aria-hidden="true">
				<span className={cn(compact ? 'truncate' : 'break-words', 'font-medium')}>
					{entry.name}
				</span>
				<span className="tabular-nums">
					{entry.status === 'partial' && 'falta '}
					{formatCurrency(shownValue(entry))}
					{!compact && <span className={cn('ml-1.5', className)}>· {label}</span>}
				</span>
			</span>
		</li>
	)
}

/** Grade do mês atual com as contas no dia do vencimento; no celular vira lista por dia */
export function DueCalendar({ debts, today }: { debts: Debt[]; today: string }) {
	const calendar = dueCalendar(debts, today)
	const withEntries = calendar.days.filter((day) => day.entries.length > 0)
	const monthName = format(today, "MMMM 'de' yyyy", { in: utc, locale: ptBR })

	if (withEntries.length === 0 && calendar.undated.length === 0) return null

	// Segunda = 0; dias antes do dia 1 ficam vazios
	const offset = (new Date(`${calendar.days[0].date}T00:00:00Z`).getUTCDay() + 6) % 7
	const todayKey = today

	const summary = [
		calendar.upcoming.count > 0
			? `Nos próximos ${UPCOMING_DAYS} dias vencem ${formatCurrency(calendar.upcoming.total)} em ${calendar.upcoming.count} ${calendar.upcoming.count === 1 ? 'conta' : 'contas'}.`
			: `Nada a pagar nos próximos ${UPCOMING_DAYS} dias.`,
		calendar.late.count > 0 &&
			`${calendar.late.count === 1 ? 'Uma conta atrasada' : `${calendar.late.count} contas atrasadas`}: ${formatCurrency(calendar.late.total)}.`,
	]
		.filter(Boolean)
		.join(' ')

	return (
		<PageSection title={`Vencimentos de ${monthName}`} description={summary}>
			<Card>
				<CardContent className="flex flex-col gap-5">
					{withEntries.length === 0 ? (
						<p className="text-sm text-muted-foreground">
							Nenhuma conta tem dia de vencimento. Edite uma conta e preencha o dia para ela
							aparecer aqui.
						</p>
					) : (
						<>
							{/* Abaixo de 1024px: só os dias com conta, em lista */}
							<ol className="flex flex-col gap-4 lg:hidden">
								{withEntries.map((day) => (
									<li key={day.date} className="flex gap-3">
										<span
											className={cn(
												'flex w-12 shrink-0 flex-col text-xs text-muted-foreground',
												day.date === todayKey && 'font-semibold text-primary',
											)}
										>
											<span className="text-lg leading-tight font-semibold tabular-nums">
												{day.day}
											</span>
											{day.date === todayKey
												? 'hoje'
												: format(day.date, 'EEE', { in: utc, locale: ptBR })}
										</span>
										<ul className="flex min-w-0 flex-1 flex-col gap-2">
											{day.entries.map((entry) => (
												<EntryLine key={entry.id} entry={entry} />
											))}
										</ul>
									</li>
								))}
							</ol>

							{/* A partir de 1024px: grade de segunda a domingo */}
							<div className="hidden lg:block">
								<div
									className="grid grid-cols-7 gap-1.5 pb-1.5 text-xs text-muted-foreground"
									aria-hidden="true"
								>
									{WEEKDAYS.map((label) => (
										<span key={label} className="px-2">
											{label}
										</span>
									))}
								</div>
								<ol className="grid grid-cols-7 gap-1.5">
									{Array.from({ length: offset }, (_, index) => (
										// biome-ignore lint/suspicious/noArrayIndexKey: casas vazias antes do dia 1
										<li key={`empty-${index}`} aria-hidden="true" />
									))}
									{calendar.days.map((day) => {
										const isToday = day.date === todayKey
										const past = day.date < todayKey
										return (
											<li
												key={day.date}
												className={cn(
													'flex min-h-20 min-w-0 flex-col gap-1.5 rounded-lg border p-2',
													day.entries.length === 0 && 'border-transparent bg-muted/40',
													isToday && 'border-primary ring-1 ring-primary',
												)}
											>
												<span
													className={cn(
														'text-xs tabular-nums',
														past ? 'text-muted-foreground' : 'font-medium',
														isToday && 'font-semibold text-primary',
													)}
												>
													{day.day}
													{isToday && ' · hoje'}
												</span>
												{day.entries.length > 0 && (
													<ul className="flex flex-col gap-1.5">
														{day.entries.map((entry) => (
															<EntryLine key={entry.id} entry={entry} compact />
														))}
													</ul>
												)}
											</li>
										)
									})}
								</ol>
								<ul className="flex flex-wrap gap-x-4 gap-y-1 pt-3 text-xs text-muted-foreground">
									{Object.values(STATUS).map(({ label, icon: Icon, className }) => (
										<li key={label} className="flex items-center gap-1">
											<Icon className={cn('size-3.5', className)} aria-hidden="true" />
											{label}
										</li>
									))}
								</ul>
							</div>
						</>
					)}

					{calendar.undated.length > 0 && (
						<div className="flex flex-col gap-2 border-t pt-4">
							<h3 className="text-sm font-medium">Sem dia de vencimento</h3>
							<ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
								{calendar.undated.map((entry) => (
									<EntryLine key={entry.id} entry={entry} />
								))}
							</ul>
						</div>
					)}
				</CardContent>
			</Card>
		</PageSection>
	)
}
