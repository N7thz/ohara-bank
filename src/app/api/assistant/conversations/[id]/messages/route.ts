import { NextResponse } from 'next/server'
import { requireSession } from '@/lib/api-session'
import { buildPrompt, ndjsonResponse, runTurn, toolContext } from '@/lib/assistant/run'
import { prisma } from '@/lib/prisma'
import { messageInputSchema } from '../../../schema'

/** Nova pergunta numa conversa existente */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
	const { session, response } = await requireSession(request)
	if (!session) return response

	const { id } = await params
	const conversation = await prisma.assistantConversation.findUnique({ where: { id } })
	if (!conversation || conversation.userId !== session.user.id) {
		return NextResponse.json({ error: 'Not found' }, { status: 404 })
	}

	const body = messageInputSchema.safeParse(await request.json().catch(() => null))
	if (!body.success) {
		return NextResponse.json({ error: 'Mensagem inválida' }, { status: 400 })
	}

	// Alteração esperando confirmação: decide antes, para o Claude saber o que aconteceu
	const pending = await prisma.assistantMessage.count({
		where: { conversationId: id, status: 'PENDING' },
	})
	if (pending > 0) {
		return NextResponse.json(
			{ error: 'Confirme ou cancele a alteração pendente antes de continuar' },
			{ status: 409 },
		)
	}

	// Antes de gravar a pergunta: o contexto lista o que foi decidido desde a anterior
	const prompt = await buildPrompt(id, body.data.message, body.data.page)
	await prisma.assistantMessage.create({
		data: { conversationId: id, role: 'USER', content: body.data.message },
	})

	const ctx = toolContext(request)
	return ndjsonResponse((emit) =>
		runTurn({
			conversationId: id,
			userId: session.user.id,
			sessionId: conversation.sessionId,
			resume: true,
			prompt,
			ctx,
			emit,
		}),
	)
}
