import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { findTurn } from '@/lib/assistant/bridge'
import { clampToolResult, getAssistantTool, mcpToolDefinitions } from '@/lib/assistant/tools'
import { prisma } from '@/lib/prisma'
import type { Prisma } from '../../../../../prisma/generated/client'

// Servidor MCP (Streamable HTTP, só respostas JSON) com as ferramentas do app.
// Quem chama é o Claude Code rodando um turno do assistente; o token do turno identifica o usuário.

interface RpcRequest {
	jsonrpc: '2.0'
	id?: string | number | null
	method: string
	params?: Record<string, unknown>
}

const rpcResult = (id: RpcRequest['id'], result: unknown) =>
	NextResponse.json({ jsonrpc: '2.0', id: id ?? null, result })

const rpcError = (id: RpcRequest['id'], code: number, message: string, status = 200) =>
	NextResponse.json({ jsonrpc: '2.0', id: id ?? null, error: { code, message } }, { status })

const toolText = (text: string, isError = false) => ({
	content: [{ type: 'text', text }],
	...(isError && { isError: true }),
})

export async function POST(request: Request) {
	const turn = findTurn(request.headers.get('authorization'))
	if (!turn) return rpcError(null, -32001, 'Unauthorized', 401)

	const message = (await request.json().catch(() => null)) as RpcRequest | null
	if (message?.jsonrpc !== '2.0' || typeof message.method !== 'string') {
		return rpcError(null, -32600, 'Invalid Request', 400)
	}
	// Notificações (sem id) não têm resposta
	if (message.id === undefined) return new Response(null, { status: 202 })

	switch (message.method) {
		case 'initialize':
			return rpcResult(message.id, {
				protocolVersion: message.params?.protocolVersion ?? '2025-06-18',
				capabilities: { tools: {} },
				serverInfo: { name: 'ohara-bank', version: '1.0.0' },
			})
		case 'ping':
			return rpcResult(message.id, {})
		case 'tools/list':
			return rpcResult(message.id, { tools: mcpToolDefinitions() })
		case 'tools/call': {
			const name = String(message.params?.name ?? '')
			const tool = getAssistantTool(name)
			if (!tool) return rpcResult(message.id, toolText(`Ferramenta desconhecida: ${name}`, true))

			const input = tool.schema.safeParse(message.params?.arguments ?? {})
			if (!input.success) {
				return rpcResult(message.id, toolText(`Entrada inválida: ${input.error.message}`, true))
			}

			if (tool.kind === 'write') {
				// Não roda agora: vira um cartão para o usuário confirmar
				const names = tool.names ? await tool.names(input.data, turn.userId) : {}
				if (names === null) {
					return rpcResult(
						message.id,
						toolText(
							'Algum id não existe ou não é deste usuário. Consulte de novo com as ferramentas de leitura.',
							true,
						),
					)
				}
				const summary = tool.summary?.(input.data, names) ?? name
				const action = await prisma.assistantMessage.create({
					data: {
						conversationId: turn.conversationId,
						role: 'ACTION',
						content: summary,
						toolUseId: randomUUID(),
						toolName: name,
						toolInput: input.data as Prisma.InputJsonValue,
						status: 'PENDING',
					},
				})
				turn.onAction({ id: action.id, toolName: name, summary })
				return rpcResult(
					message.id,
					toolText(
						`Proposta registrada: "${summary}". O usuário vai confirmar ou cancelar num cartão na tela; nada foi alterado ainda.`,
					),
				)
			}

			turn.onTool(name)
			try {
				return rpcResult(
					message.id,
					toolText(clampToolResult(await tool.run(input.data, turn.tool))),
				)
			} catch (error) {
				return rpcResult(
					message.id,
					toolText(error instanceof Error ? error.message : 'Falha na ferramenta', true),
				)
			}
		}
		default:
			return rpcError(message.id, -32601, `Method not found: ${message.method}`)
	}
}

/** Sem stream de eventos do servidor */
export function GET() {
	return new Response(null, { status: 405, headers: { allow: 'POST' } })
}
