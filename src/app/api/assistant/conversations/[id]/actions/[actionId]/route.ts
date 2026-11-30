import { NextResponse } from 'next/server'
import { requireSession } from '@/lib/api-session'
import { toolContext } from '@/lib/assistant/run'
import { getAssistantTool } from '@/lib/assistant/tools'
import { prisma } from '@/lib/prisma'
import { actionDecisionSchema } from '../../../../schema'

/**
 * Confirma (aplica) ou cancela uma alteração proposta pelo assistente. Não chama o Claude:
 * a decisão vai no contexto da próxima pergunta.
 */
export async function POST(
	request: Request,
	{ params }: { params: Promise<{ id: string; actionId: string }> },
) {
	const { session, response } = await requireSession(request)
	if (!session) return response

	const { id, actionId } = await params
	const action = await prisma.assistantMessage.findUnique({
		where: { id: actionId },
		include: { conversation: { select: { userId: true } } },
	})
	if (
		!action ||
		action.conversationId !== id ||
		action.conversation.userId !== session.user.id ||
		action.role !== 'ACTION' ||
		!action.toolName
	) {
		return NextResponse.json({ error: 'Not found' }, { status: 404 })
	}

	const body = actionDecisionSchema.safeParse(await request.json().catch(() => null))
	if (!body.success) {
		return NextResponse.json({ error: 'Decisão inválida' }, { status: 400 })
	}

	// Marca como decidida antes de rodar: dois cliques não aplicam duas vezes
	const claimed = await prisma.assistantMessage.updateMany({
		where: { id: actionId, status: 'PENDING' },
		data: { status: body.data.approve ? 'APPROVED' : 'DENIED' },
	})
	if (claimed.count === 0) {
		return NextResponse.json({ error: 'Essa alteração já foi decidida' }, { status: 409 })
	}
	if (!body.data.approve) return NextResponse.json({ status: 'DENIED' })

	// A entrada vem do banco, gravada quando o Claude propôs: o navegador só decide sim ou não
	const tool = getAssistantTool(action.toolName)
	const input = tool?.schema.safeParse(action.toolInput)
	try {
		if (!tool || !input?.success) throw new Error('Ferramenta ou entrada inválida')
		await tool.run(input.data, toolContext(request))
		return NextResponse.json({ status: 'APPROVED' })
	} catch (error) {
		console.error('[assistant] alteração falhou', error)
		await prisma.assistantMessage.update({ where: { id: actionId }, data: { status: 'FAILED' } })
		return NextResponse.json({ status: 'FAILED' })
	}
}
