'use client'

import { isAxiosError } from 'axios'
import { format } from 'date-fns'
import {
	CheckIcon,
	ChevronDownIcon,
	FileTextIcon,
	LoaderCircleIcon,
	MailIcon,
	RefreshCwIcon,
} from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Skeleton } from '@/components/ui/skeleton'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import {
	type AttachmentStatus,
	type EmailAttachment,
	useCheckEmailStatements,
	useEmailStatements,
} from '@/hooks/finance/email-statements'
import { cn } from '@/lib/utils'

const PERIODS = [
	{ days: 30, label: '30 dias' },
	{ days: 90, label: '90 dias' },
	{ days: 180, label: '6 meses' },
]

type Group = 'pending' | 'imported' | 'other'

function groupOf(status: AttachmentStatus | null): Group {
	if (!status) return 'pending'
	if (status.state === 'imported') return 'imported'
	if (status.state === 'not-statement' || status.state === 'unreadable') return 'other'
	return 'pending'
}

/** Marcado de início: o que tem transação ou holerite novo */
function hasNews(status: AttachmentStatus | null) {
	return status?.state === 'new' || status?.state === 'partial'
}

function plural(count: number, one: string, many: string) {
	return `${count} ${count === 1 ? one : many}`
}

function statusText(status: AttachmentStatus | null, checking: boolean) {
	if (!status) return checking ? 'Verificando...' : 'Não deu para verificar'
	switch (status.state) {
		case 'new':
			return status.label.startsWith('Holerite')
				? `${status.label} · novo`
				: `${status.label} · ${plural(status.fresh, 'transação nova', 'transações novas')}`
		case 'partial':
			return `${status.label} · ${status.fresh} de ${status.total} ainda não importadas`
		case 'imported':
			return `${status.label} · já importado`
		case 'password':
			return 'PDF com senha: confere ao importar'
		case 'needs-info':
			return 'CSV sem banco: pergunta ao importar'
		default:
			return 'Não é extrato nem holerite'
	}
}

interface EmailStatementsDialogProps {
	open: boolean
	onOpenChange: (open: boolean) => void
	onImport: (attachments: EmailAttachment[]) => void
}

/** Lista os anexos de extrato da caixa de e-mail, com o que já foi importado, para escolher */
export function EmailStatementsDialog({
	open,
	onOpenChange,
	onImport,
}: EmailStatementsDialogProps) {
	const [days, setDays] = useState(30)
	// Escolhas da pessoa; sem escolha, vale o padrão (marcado se tiver novidade)
	const [choices, setChoices] = useState<Map<string, boolean>>(new Map())
	const [expanded, setExpanded] = useState<Set<Group>>(new Set())
	const { data: attachments, error, isFetching, refetch } = useEmailStatements(days, open)
	const { remaining, failed } = useCheckEmailStatements(days, open ? attachments : undefined)

	const isSelected = (attachment: EmailAttachment) =>
		choices.get(attachment.id) ?? hasNews(attachment.status)

	const groups: Record<Group, EmailAttachment[]> = { pending: [], imported: [], other: [] }
	for (const attachment of attachments ?? []) groups[groupOf(attachment.status)].push(attachment)

	const selected = groups.pending.filter(isSelected).concat(groups.imported.filter(isSelected))

	function toggle(attachment: EmailAttachment) {
		setChoices((current) => new Map(current).set(attachment.id, !isSelected(attachment)))
	}

	function toggleGroup(group: Group) {
		setExpanded((current) => {
			const next = new Set(current)
			if (next.has(group)) next.delete(group)
			else next.add(group)
			return next
		})
	}

	function handleOpenChange(next: boolean) {
		if (!next) setChoices(new Map())
		onOpenChange(next)
	}

	function confirm() {
		setChoices(new Map())
		onImport(selected)
	}

	const errorMessage = error
		? ((isAxiosError(error) ? error.response?.data?.error : null) ?? 'Erro ao ler o e-mail')
		: null
	const isLoading = isFetching && !attachments

	function renderItem(attachment: EmailAttachment, selectable: boolean) {
		const { status } = attachment
		const checked = selectable && isSelected(attachment)
		const checking = !status && !failed.has(attachment.id)
		const muted = status?.state === 'imported' || !selectable

		const row = (
			<>
				<FileTextIcon className="size-5 shrink-0 text-muted-foreground" />
				<span className="flex min-w-0 flex-1 flex-col gap-0.5">
					<span className="truncate text-sm font-medium">{attachment.fileName}</span>
					<span className="truncate text-xs text-muted-foreground">
						{attachment.from} · {format(attachment.receivedAt, 'dd/MM/yyyy')}
					</span>
					<span
						className={cn(
							'flex items-center gap-1 text-xs',
							hasNews(status) ? 'text-primary' : 'text-muted-foreground',
						)}
					>
						{checking ? (
							<LoaderCircleIcon className="size-3 animate-spin" />
						) : status?.state === 'imported' ? (
							<CheckIcon className="size-3" />
						) : null}
						{statusText(status, checking)}
					</span>
				</span>
			</>
		)

		return (
			<li key={attachment.id}>
				{selectable ? (
					<label
						className={cn(
							'flex cursor-pointer items-center gap-3 rounded-lg border p-3 transition-colors',
							'hover:bg-muted/50 has-focus-visible:ring-2 has-focus-visible:ring-ring',
							checked && 'border-primary bg-primary/5',
							muted && !checked && 'opacity-70',
						)}
					>
						<input
							type="checkbox"
							className="size-4 shrink-0 accent-primary"
							checked={checked}
							onChange={() => toggle(attachment)}
						/>
						{row}
					</label>
				) : (
					<div className="flex items-center gap-3 rounded-lg border border-dashed p-3 opacity-70">
						{row}
					</div>
				)}
			</li>
		)
	}

	function renderGroup(group: Group, title: string, selectable: boolean) {
		const items = groups[group]
		if (items.length === 0) return null
		const isOpen = expanded.has(group)
		return (
			<div className="flex flex-col gap-2">
				<button
					type="button"
					onClick={() => toggleGroup(group)}
					aria-expanded={isOpen}
					className="flex items-center gap-1 self-start rounded text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
				>
					<ChevronDownIcon
						className={cn('size-3.5 transition-transform', !isOpen && '-rotate-90')}
					/>
					{title} ({items.length})
				</button>
				{isOpen ? (
					<ul className="flex flex-col gap-2">
						{items.map((attachment) => renderItem(attachment, selectable))}
					</ul>
				) : null}
			</div>
		)
	}

	return (
		<Dialog open={open} onOpenChange={handleOpenChange}>
			{/* Altura fixa: a lista rola sozinha e o diálogo não pula enquanto as situações chegam */}
			<DialogContent className="flex h-[min(40rem,calc(100dvh-2rem))] flex-col sm:max-w-xl">
				<DialogHeader>
					<DialogTitle>Extratos no e-mail</DialogTitle>
					<DialogDescription>
						Anexos recebidos no seu Gmail, comparados com o que você já importou.
					</DialogDescription>
				</DialogHeader>

				<div className="flex items-center justify-between gap-2">
					<ToggleGroup
						variant="outline"
						spacing={0}
						size="sm"
						value={[String(days)]}
						onValueChange={(values) => {
							if (!values[0]) return
							setDays(Number(values[0]))
							setChoices(new Map())
						}}
						aria-label="Período"
					>
						{PERIODS.map((period) => (
							<ToggleGroupItem key={period.days} value={String(period.days)}>
								{period.label}
							</ToggleGroupItem>
						))}
					</ToggleGroup>
					<Button
						variant="ghost"
						size="sm"
						onClick={() => refetch()}
						disabled={isFetching}
						aria-label="Buscar de novo"
					>
						<RefreshCwIcon className={cn(isFetching && 'animate-spin')} />
					</Button>
				</div>

				{remaining > 0 ? (
					<p className="-mt-2 text-xs text-muted-foreground" aria-live="polite">
						Lendo os anexos para ver o que já foi importado... faltam {remaining}
					</p>
				) : null}

				<ScrollArea className="-mx-4 min-h-0 flex-1 border-t">
					<div className="flex min-w-0 flex-col gap-4 px-4 py-3">
						{isLoading ? (
							<ul className="flex flex-col gap-2" aria-busy="true">
								{[0, 1, 2].map((index) => (
									<li key={index}>
										<Skeleton className="h-16 w-full rounded-lg" />
									</li>
								))}
							</ul>
						) : errorMessage ? (
							<div className="flex flex-col items-center gap-3 rounded-lg border border-dashed p-6 text-center">
								<p className="text-sm text-muted-foreground">{errorMessage}</p>
								<Button variant="outline" size="sm" onClick={() => refetch()}>
									Tentar de novo
								</Button>
							</div>
						) : attachments && attachments.length === 0 ? (
							<div className="flex flex-col items-center gap-2 rounded-lg border border-dashed p-6 text-center">
								<MailIcon className="size-6 text-muted-foreground" />
								<p className="text-sm text-muted-foreground">
									Nenhum anexo OFX, CSV ou PDF no período. Tente um período maior.
								</p>
							</div>
						) : (
							<>
								{groups.pending.length > 0 ? (
									<ul className="flex flex-col gap-2">
										{groups.pending.map((attachment) => renderItem(attachment, true))}
									</ul>
								) : remaining === 0 ? (
									<div className="flex flex-col items-center gap-2 rounded-lg border border-dashed p-6 text-center">
										<CheckIcon className="size-6 text-primary" />
										<p className="text-sm text-muted-foreground">
											Tudo o que chegou no período já foi importado.
										</p>
									</div>
								) : null}
								{renderGroup('imported', 'Já importados', true)}
								{renderGroup('other', 'Não são extratos', false)}
							</>
						)}
					</div>
				</ScrollArea>

				<DialogFooter className="-mt-4">
					<Button variant="outline" onClick={() => handleOpenChange(false)}>
						Cancelar
					</Button>
					<Button onClick={confirm} disabled={selected.length === 0}>
						{selected.length > 1 ? `Importar ${selected.length} anexos` : 'Importar anexo'}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	)
}
