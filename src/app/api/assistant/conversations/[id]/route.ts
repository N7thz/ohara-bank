import { NextResponse } from 'next/server'
import { requireSession } from '@/lib/api-session'
import { prisma } from '@/lib/prisma'
import { serializeMessage } from '../../schema'

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
	const { session, response } = await requireSession(request)
	if (!session) return response

	const { id } = await params
	const conversation = await prisma.assistantConversation.findUnique({
		where: { id },
		include: { messages: { orderBy: { createdAt: 'asc' } } },
	})
	if (!conversation || conversation.userId !== session.user.id) {
		return NextResponse.json({ error: 'Not found' }, { status: 404 })
	}

	return NextResponse.json({
		id: conversation.id,
		title: conversation.title,
		messages: conversation.messages.map(serializeMessage),
	})
}
