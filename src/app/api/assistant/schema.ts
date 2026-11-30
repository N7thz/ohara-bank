import { z } from 'zod'

export const messageInputSchema = z.object({
	message: z.string().trim().min(1).max(4000),
	/** Tela aberta quando a pergunta foi feita, para o assistente entender "este mês", "essa conta" */
	page: z.string().max(200).optional(),
})

export const actionDecisionSchema = z.object({ approve: z.boolean() })

export interface AssistantMessageRow {
	id: string
	role: 'USER' | 'ASSISTANT' | 'ACTION'
	content: string
	toolName: string | null
	status: 'PENDING' | 'APPROVED' | 'DENIED' | 'FAILED' | null
	createdAt: Date
}

export function serializeMessage(message: AssistantMessageRow) {
	return {
		id: message.id,
		role: message.role,
		content: message.content,
		toolName: message.toolName,
		status: message.status,
		createdAt: message.createdAt.toISOString(),
	}
}
