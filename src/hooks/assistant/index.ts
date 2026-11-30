'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useRef, useState } from 'react'
import { api } from '@/lib/api'
import type { AssistantStreamEvent } from '@/lib/assistant/run'

// /api/assistant: conversas com o Claude (Managed Agents) e o andamento de cada resposta

export type AssistantRole = 'USER' | 'ASSISTANT' | 'ACTION'
export type AssistantActionStatus = 'PENDING' | 'APPROVED' | 'DENIED' | 'FAILED'

export interface AssistantMessage {
	id: string
	role: AssistantRole
	content: string
	toolName: string | null
	status: AssistantActionStatus | null
	createdAt: string
}

export interface ConversationSummary {
	id: string
	title: string
	updatedAt: string
}

export const assistantKeys = {
	all: ['assistant'] as const,
	list: () => [...assistantKeys.all, 'list'] as const,
	conversation: (id: string) => [...assistantKeys.all, 'conversation', id] as const,
}

export function useConversations(enabled: boolean) {
	return useQuery({
		queryKey: assistantKeys.list(),
		enabled,
		queryFn: async () => {
			const { data } = await api.get<{ conversations: ConversationSummary[] }>(
				'/assistant/conversations',
			)
			return data
		},
	})
}

export function useConversation(id: string | null) {
	return useQuery({
		queryKey: assistantKeys.conversation(id ?? ''),
		enabled: id !== null,
		queryFn: async () => {
			const { data } = await api.get<{ id: string; title: string; messages: AssistantMessage[] }>(
				`/assistant/conversations/${id}`,
			)
			return data
		},
	})
}

/** O que está acontecendo enquanto o assistente responde */
export type ChatActivity =
	| { kind: 'idle' }
	| { kind: 'thinking' }
	| { kind: 'tool'; name: string }
	| { kind: 'writing' }

export interface ChatState {
	/** Mensagens desta tela, além das já salvas que vêm de useConversation */
	pending: AssistantMessage[]
	/** Texto chegando aos poucos, antes da mensagem final */
	draft: string
	activity: ChatActivity
	error: string | null
}

const initialState: ChatState = { pending: [], draft: '', activity: { kind: 'idle' }, error: null }

let localId = 0
const nextLocalId = () => `local-${++localId}`

/** Lê a resposta NDJSON da API e repassa cada evento */
async function readStream(response: Response, onEvent: (event: AssistantStreamEvent) => void) {
	if (!response.ok || !response.body) {
		const body = await response.json().catch(() => null)
		throw new Error(body?.error ?? 'Não foi possível falar com o assistente.')
	}
	const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
	let buffer = ''
	for (;;) {
		const { value, done } = await reader.read()
		if (done) break
		buffer += value
		const lines = buffer.split('\n')
		buffer = lines.pop() ?? ''
		for (const line of lines) {
			if (line.trim()) onEvent(JSON.parse(line) as AssistantStreamEvent)
		}
	}
}

/** Envia perguntas, acompanha a resposta em tempo real e decide as alterações propostas */
export function useAssistantChat(conversationId: string | null, onCreated: (id: string) => void) {
	const queryClient = useQueryClient()
	const [state, setState] = useState<ChatState>(initialState)
	const busy = useRef(false)
	const [running, setRunning] = useState(false)

	const reset = useCallback(() => setState(initialState), [])

	const run = useCallback(
		async (url: string, body: unknown, optimistic?: AssistantMessage) => {
			if (busy.current) return
			busy.current = true
			setRunning(true)
			setState((current) => ({
				pending: optimistic ? [...current.pending, optimistic] : current.pending,
				draft: '',
				activity: { kind: 'thinking' },
				error: null,
			}))
			let createdId: string | null = null

			const onEvent = (event: AssistantStreamEvent) => {
				setState((current) => {
					switch (event.type) {
						case 'conversation':
							createdId = event.id
							return current
						case 'thinking':
							return { ...current, activity: { kind: 'thinking' } }
						case 'tool':
							return { ...current, activity: { kind: 'tool', name: event.name } }
						case 'delta':
							return {
								...current,
								draft: current.draft + event.text,
								activity: { kind: 'writing' },
							}
						case 'message':
							return {
								...current,
								draft: '',
								pending: [
									...current.pending,
									{
										id: event.id,
										role: 'ASSISTANT',
										content: event.text,
										toolName: null,
										status: null,
										createdAt: new Date().toISOString(),
									},
								],
							}
						case 'action':
							return {
								...current,
								pending: [
									...current.pending,
									{
										id: event.id,
										role: 'ACTION',
										content: event.summary,
										toolName: event.toolName,
										status: 'PENDING',
										createdAt: new Date().toISOString(),
									},
								],
							}
						case 'error':
							return { ...current, error: event.message }
						default:
							return current
					}
				})
			}

			try {
				const response = await fetch(url, {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify(body),
				})
				await readStream(response, onEvent)
			} catch (error) {
				setState((current) => ({
					...current,
					error: error instanceof Error ? error.message : 'Falha ao falar com o assistente.',
				}))
			} finally {
				busy.current = false
				setRunning(false)
				setState((current) => ({ ...current, draft: '', activity: { kind: 'idle' } }))
				// O banco já tem tudo: recarrega a conversa salva e a lista
				const id = createdId ?? conversationId
				if (id) {
					await queryClient.invalidateQueries({ queryKey: assistantKeys.conversation(id) })
					setState((current) => ({ ...current, pending: [] }))
				}
				queryClient.invalidateQueries({ queryKey: assistantKeys.list() })
				if (createdId) onCreated(createdId)
			}
		},
		[conversationId, onCreated, queryClient],
	)

	const send = useCallback(
		(message: string, page: string) => {
			const optimistic: AssistantMessage = {
				id: nextLocalId(),
				role: 'USER',
				content: message,
				toolName: null,
				status: null,
				createdAt: new Date().toISOString(),
			}
			const url = conversationId
				? `/api/assistant/conversations/${conversationId}/messages`
				: '/api/assistant/conversations'
			return run(url, { message, page }, optimistic)
		},
		[conversationId, run],
	)

	const [deciding, setDeciding] = useState(false)

	/** Confirma ou cancela uma alteração; roda no servidor, sem nova resposta do Claude */
	const decide = useCallback(
		async (actionId: string, approve: boolean) => {
			if (!conversationId || deciding) return
			const key = assistantKeys.conversation(conversationId)
			const setStatus = (status: AssistantActionStatus) =>
				queryClient.setQueryData<{ messages: AssistantMessage[] }>(
					key,
					(data) =>
						data && {
							...data,
							messages: data.messages.map((message) =>
								message.id === actionId ? { ...message, status } : message,
							),
						},
				)
			setDeciding(true)
			setStatus(approve ? 'APPROVED' : 'DENIED')
			try {
				const { data } = await api.post<{ status: AssistantActionStatus }>(
					`/assistant/conversations/${conversationId}/actions/${actionId}`,
					{ approve },
				)
				setStatus(data.status)
				if (data.status === 'APPROVED') {
					// A alteração mexe nos dados das telas
					queryClient.invalidateQueries({
						predicate: (query) => query.queryKey[0] !== 'assistant',
					})
				}
			} catch {
				setState((current) => ({
					...current,
					error: 'Não foi possível registrar a decisão. Tente de novo.',
				}))
			} finally {
				setDeciding(false)
				queryClient.invalidateQueries({ queryKey: key })
			}
		},
		[conversationId, deciding, queryClient],
	)

	return { state, running, deciding, send, decide, reset }
}
