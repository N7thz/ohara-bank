import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { requireSession } from '@/lib/api-session'
import { claimConversation, releaseConversation } from '@/lib/assistant/bridge'
import { buildPrompt, ndjsonResponse, runTurn, toolContext } from '@/lib/assistant/run'
import { prisma } from '@/lib/prisma'
import { messageInputSchema } from '../schema'

export async function GET(request: Request) {
	const { session, response } = await requireSession(request)
	if (!session) return response

	const conversations = await prisma.assistantConversation.findMany({
		where: { userId: session.user.id },
		orderBy: { updatedAt: 'desc' },
		take: 30,
		select: { id: true, title: true, updatedAt: true },
	})

	return NextResponse.json({
		conversations: conversations.map((item) => ({
			...item,
			updatedAt: item.updatedAt.toISOString(),
		})),
	})
}

/** Começa uma conversa (uma sessão nova do Claude Code) com a primeira pergunta */
export async function POST(request: Request) {
	const { session, response } = await requireSession(request)
	if (!session) return response

	const body = messageInputSchema.safeParse(await request.json().catch(() => null))
	if (!body.success) {
		return NextResponse.json({ error: 'Mensagem inválida' }, { status: 400 })
	}

	const title = body.data.message.replace(/\s+/g, ' ').slice(0, 60)
	const sessionId = randomUUID()
	const conversation = await prisma.assistantConversation.create({
		data: {
			userId: session.user.id,
			sessionId,
			title,
			messages: { create: { role: 'USER', content: body.data.message } },
		},
	})

	const ctx = toolContext(request)
	claimConversation(conversation.id)
	return ndjsonResponse(async (emit) => {
		emit({ type: 'conversation', id: conversation.id, title })
		let prompt: string
		try {
			prompt = await buildPrompt(conversation.id, body.data.message, body.data.page)
		} catch (error) {
			releaseConversation(conversation.id)
			throw error
		}
		await runTurn({
			conversationId: conversation.id,
			userId: session.user.id,
			sessionId,
			resume: false,
			prompt,
			ctx,
			emit,
		})
	})
}
