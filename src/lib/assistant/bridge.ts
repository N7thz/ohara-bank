import { randomBytes } from 'node:crypto'
import type { ToolContext } from './tools'

// Liga cada turno do Claude Code ao usuário que perguntou. O token vai no cabeçalho do MCP
// e só vale enquanto o turno roda; sem ele o servidor MCP não responde nada.

export interface ProposedAction {
	id: string
	toolName: string
	summary: string
}

export interface TurnContext {
	conversationId: string
	userId: string
	tool: ToolContext
	onTool: (name: string) => void
	onAction: (action: ProposedAction) => void
}

const globalForTurns = globalThis as unknown as { assistantTurns?: Map<string, TurnContext> }
if (!globalForTurns.assistantTurns) globalForTurns.assistantTurns = new Map()
const turns = globalForTurns.assistantTurns

export function openTurn(context: TurnContext) {
	const token = randomBytes(32).toString('base64url')
	turns.set(token, context)
	return { token, close: () => turns.delete(token) }
}

export function findTurn(authorization: string | null) {
	const token = authorization?.match(/^Bearer (.+)$/)?.[1]
	return token ? turns.get(token) : undefined
}
