'use client'

import { zodResolver } from '@hookform/resolvers/zod'
import { formatDistanceToNowStrict } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import {
	ArrowUpIcon,
	CheckIcon,
	CircleAlertIcon,
	HistoryIcon,
	Loader2Icon,
	MessageSquarePlusIcon,
	SparklesIcon,
	XIcon,
} from 'lucide-react'
import { usePathname } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { QueryError } from '@/components/query-error'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
} from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import {
	type AssistantMessage,
	type ChatActivity,
	useAssistantChat,
	useConversation,
	useConversations,
} from '@/hooks/assistant'
import { cn } from '@/lib/utils'
import { AssistantMarkdown } from './assistant-markdown'

const SUGGESTIONS = [
	'Quanto gastei este mês e com o quê?',
	'Quais contas ainda faltam pagar?',
	'Onde dá para economizar comparando com o mês passado?',
	'Como estão minhas metas?',
]

const TOOL_LABEL: Record<string, string> = {
	list_accounts: 'Consultando contas',
	get_summary: 'Consultando o resumo',
	get_report: 'Montando o relatório',
	list_transactions: 'Consultando transações',
	list_tags: 'Consultando tags',
	list_debts: 'Consultando dívidas',
	list_recurring: 'Consultando contas recorrentes',
	list_goals: 'Consultando metas',
}

function activityLabel(activity: ChatActivity) {
	if (activity.kind === 'tool') return `${TOOL_LABEL[activity.name] ?? 'Consultando dados'}…`
	if (activity.kind === 'writing') return 'Escrevendo…'
	return 'Pensando…'
}

const messageSchema = z.object({ message: z.string().trim().min(1).max(4000) })
type MessageForm = z.infer<typeof messageSchema>

const timeAgo = (date: string) =>
	formatDistanceToNowStrict(new Date(date), { addSuffix: true, locale: ptBR })

/** Botão do topo + painel lateral de conversa com o assistente */
export function AssistantPanel() {
	const [open, setOpen] = useState(false)
	const [conversationId, setConversationId] = useState<string | null>(null)
	const [showHistory, setShowHistory] = useState(false)

	const conversations = useConversations(open)
	const conversation = useConversation(conversationId)
	const chat = useAssistantChat(conversationId, setConversationId)
	const pathname = usePathname()

	const messages = useMemo(() => {
		const saved = conversation.data?.messages ?? []
		const ids = new Set(saved.map((message) => message.id))
		return [...saved, ...chat.state.pending.filter((message) => !ids.has(message.id))]
	}, [conversation.data, chat.state.pending])

	const hasPendingAction = messages.some((message) => message.status === 'PENDING')

	const startNew = useCallback(() => {
		setConversationId(null)
		setShowHistory(false)
		chat.reset()
	}, [chat])

	function openConversation(id: string) {
		setConversationId(id)
		setShowHistory(false)
		chat.reset()
	}

	return (
		<>
			<Button
				variant="ghost"
				size="sm"
				onClick={() => setOpen(true)}
				aria-label="Abrir o assistente"
			>
				<SparklesIcon aria-hidden />
				<span className="max-sm:sr-only">Assistente</span>
			</Button>
			<Sheet open={open} onOpenChange={setOpen}>
				<SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-md">
					<SheetHeader className="flex-row items-center gap-1 border-b py-3 pr-12">
						<div className="min-w-0 flex-1">
							<SheetTitle className="truncate">
								{showHistory ? 'Conversas' : (conversation.data?.title ?? 'Assistente')}
							</SheetTitle>
							<SheetDescription className="sr-only">
								Pergunte sobre suas finanças ou peça alterações; o assistente pede sua confirmação
								antes de mudar qualquer dado.
							</SheetDescription>
						</div>
						<Button
							variant="ghost"
							size="icon-sm"
							onClick={() => setShowHistory((value) => !value)}
							aria-label={showHistory ? 'Voltar para a conversa' : 'Conversas anteriores'}
							aria-pressed={showHistory}
						>
							<HistoryIcon aria-hidden />
						</Button>
						<Button
							variant="ghost"
							size="icon-sm"
							onClick={startNew}
							disabled={chat.running}
							aria-label="Nova conversa"
						>
							<MessageSquarePlusIcon aria-hidden />
						</Button>
					</SheetHeader>

					{showHistory ? (
						<ConversationList
							query={conversations}
							activeId={conversationId}
							onSelect={openConversation}
							onNew={startNew}
						/>
					) : (
						<>
							<MessageList
								messages={messages}
								loading={conversation.isPending && conversationId !== null}
								loadError={conversation.isError}
								onRetryLoad={() => conversation.refetch()}
								retryingLoad={conversation.isFetching}
								draft={chat.state.draft}
								activity={chat.running ? chat.state.activity : null}
								error={chat.state.error}
								onDecide={chat.decide}
								deciding={chat.deciding}
								onSuggestion={(text) => chat.send(text, pathname)}
							/>
							<Composer
								disabled={chat.running || chat.deciding || hasPendingAction}
								hint={
									hasPendingAction ? 'Confirme ou cancele a alteração acima para continuar.' : null
								}
								onSend={(text) => chat.send(text, pathname)}
							/>
						</>
					)}
				</SheetContent>
			</Sheet>
		</>
	)
}

function ConversationList({
	query,
	activeId,
	onSelect,
	onNew,
}: {
	query: ReturnType<typeof useConversations>
	activeId: string | null
	onSelect: (id: string) => void
	onNew: () => void
}) {
	if (query.isPending) {
		return (
			<div className="space-y-2 p-4">
				{[0, 1, 2].map((item) => (
					<Skeleton key={item} className="h-12 w-full" />
				))}
			</div>
		)
	}
	if (query.isError) {
		return (
			<div className="p-4">
				<QueryError
					message="Não foi possível carregar as conversas."
					onRetry={() => query.refetch()}
					retrying={query.isFetching}
				/>
			</div>
		)
	}
	const items = query.data.conversations
	if (items.length === 0) {
		return (
			<Empty className="flex-1">
				<EmptyHeader>
					<EmptyTitle>Nenhuma conversa ainda</EmptyTitle>
					<EmptyDescription>As conversas com o assistente ficam salvas aqui.</EmptyDescription>
				</EmptyHeader>
				<Button onClick={onNew}>Começar uma conversa</Button>
			</Empty>
		)
	}
	return (
		<ul className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
			{items.map((item) => (
				<li key={item.id}>
					<button
						type="button"
						onClick={() => onSelect(item.id)}
						aria-current={item.id === activeId ? 'true' : undefined}
						className="flex w-full flex-col items-start gap-0.5 rounded-lg px-3 py-2 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring aria-[current=true]:bg-accent"
					>
						<span className="line-clamp-1 text-sm font-medium">{item.title}</span>
						<span className="text-xs text-muted-foreground">{timeAgo(item.updatedAt)}</span>
					</button>
				</li>
			))}
		</ul>
	)
}

function MessageList({
	messages,
	loading,
	loadError,
	onRetryLoad,
	retryingLoad,
	draft,
	activity,
	error,
	onDecide,
	deciding,
	onSuggestion,
}: {
	messages: AssistantMessage[]
	loading: boolean
	loadError: boolean
	onRetryLoad: () => void
	retryingLoad: boolean
	draft: string
	activity: ChatActivity | null
	error: string | null
	onDecide: (id: string, approve: boolean) => void
	deciding: boolean
	onSuggestion: (text: string) => void
}) {
	const endRef = useRef<HTMLDivElement>(null)
	// biome-ignore lint/correctness/useExhaustiveDependencies: rola quando chega conteúdo novo
	useEffect(() => {
		endRef.current?.scrollIntoView({ block: 'end' })
	}, [messages.length, draft, activity, error])

	if (loading) {
		return (
			<div className="flex-1 space-y-3 p-4">
				<Skeleton className="ml-auto h-10 w-2/3" />
				<Skeleton className="h-24 w-5/6" />
			</div>
		)
	}
	if (loadError) {
		return (
			<div className="flex-1 p-4">
				<QueryError
					message="Não foi possível carregar a conversa."
					onRetry={onRetryLoad}
					retrying={retryingLoad}
				/>
			</div>
		)
	}

	if (messages.length === 0 && !activity) {
		return (
			<div className="flex min-h-0 flex-1 flex-col justify-end gap-4 overflow-y-auto p-4">
				<div className="space-y-1">
					<p className="font-medium">Pergunte sobre suas finanças</p>
					<p className="text-sm text-muted-foreground">
						O assistente consulta transações, contas, dívidas e metas. Para mudar algum dado, ele
						mostra o que vai fazer e espera você confirmar.
					</p>
				</div>
				<div className="flex flex-col gap-2">
					{SUGGESTIONS.map((text) => (
						<Button
							key={text}
							variant="outline"
							className="h-auto justify-start py-2 text-left whitespace-normal"
							onClick={() => onSuggestion(text)}
						>
							{text}
						</Button>
					))}
				</div>
			</div>
		)
	}

	return (
		<div className="min-h-0 flex-1 overflow-y-auto p-4" aria-live="polite">
			<div className="flex flex-col gap-3">
				{messages.map((message) =>
					message.role === 'USER' ? (
						<div
							key={message.id}
							className="ml-auto max-w-[85%] rounded-2xl rounded-br-md bg-primary px-3 py-2 text-sm whitespace-pre-wrap text-primary-foreground"
						>
							{message.content}
						</div>
					) : message.role === 'ASSISTANT' ? (
						<div key={message.id} className="max-w-[95%]">
							<AssistantMarkdown>{message.content}</AssistantMarkdown>
						</div>
					) : (
						<ActionCard
							key={message.id}
							message={message}
							disabled={deciding}
							onDecide={(approve) => onDecide(message.id, approve)}
						/>
					),
				)}
				{draft && (
					<div className="max-w-[95%]">
						<AssistantMarkdown>{draft}</AssistantMarkdown>
					</div>
				)}
				{activity && !draft && (
					<p className="flex items-center gap-2 text-sm text-muted-foreground">
						<Loader2Icon className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
						{activityLabel(activity)}
					</p>
				)}
				{error && (
					<p
						role="alert"
						className="flex items-start gap-2 rounded-lg border border-negative/30 bg-negative/5 px-3 py-2 text-sm text-negative"
					>
						<CircleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
						{error}
					</p>
				)}
				<div ref={endRef} />
			</div>
		</div>
	)
}

const ACTION_STATUS = {
	APPROVED: { label: 'Feita', icon: CheckIcon, className: 'text-positive' },
	DENIED: { label: 'Cancelada', icon: XIcon, className: 'text-muted-foreground' },
	FAILED: { label: 'Falhou', icon: CircleAlertIcon, className: 'text-negative' },
} as const

function ActionCard({
	message,
	disabled,
	onDecide,
}: {
	message: AssistantMessage
	disabled: boolean
	onDecide: (approve: boolean) => void
}) {
	const decided =
		message.status && message.status !== 'PENDING' ? ACTION_STATUS[message.status] : null
	return (
		<div
			data-slot="card"
			className={cn(
				'rounded-xl border p-3 text-sm',
				message.status === 'PENDING' && 'border-primary/40',
			)}
		>
			<p className="text-xs font-medium text-muted-foreground">
				{message.status === 'PENDING' ? 'Alteração proposta' : 'Alteração'}
			</p>
			<p className="mt-1 font-medium">{message.content}</p>
			{decided ? (
				<p className={cn('mt-2 flex items-center gap-1.5 text-xs font-medium', decided.className)}>
					<decided.icon className="size-3.5" aria-hidden />
					{decided.label}
				</p>
			) : (
				<div className="mt-3 flex gap-2">
					<Button size="sm" onClick={() => onDecide(true)} disabled={disabled}>
						Confirmar
					</Button>
					<Button size="sm" variant="outline" onClick={() => onDecide(false)} disabled={disabled}>
						Cancelar
					</Button>
				</div>
			)}
		</div>
	)
}

function Composer({
	disabled,
	hint,
	onSend,
}: {
	disabled: boolean
	hint: string | null
	onSend: (text: string) => void
}) {
	const form = useForm<MessageForm>({
		resolver: zodResolver(messageSchema),
		defaultValues: { message: '' },
	})

	const submit = form.handleSubmit(({ message }) => {
		onSend(message)
		form.reset()
	})

	return (
		<form onSubmit={submit} className="border-t p-3">
			{hint && <p className="mb-2 text-xs text-muted-foreground">{hint}</p>}
			<div className="flex items-end gap-2">
				<Textarea
					{...form.register('message')}
					rows={1}
					placeholder="Pergunte algo ou peça uma alteração"
					aria-label="Mensagem para o assistente"
					className="max-h-40 min-h-10 resize-none"
					disabled={disabled}
					onKeyDown={(event) => {
						// Enter envia; Shift+Enter quebra a linha
						if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
							event.preventDefault()
							submit()
						}
					}}
				/>
				<Button type="submit" size="icon" disabled={disabled} aria-label="Enviar">
					<ArrowUpIcon aria-hidden />
				</Button>
			</div>
		</form>
	)
}
