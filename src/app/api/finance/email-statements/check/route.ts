import { NextResponse } from 'next/server'
import { z } from 'zod'
import { requireSession } from '@/lib/api-session'
import { isInboxConfigured, parseAttachmentId } from '@/lib/email/inbox'
import { checkAttachments } from '@/lib/email/statement-status'

// Lê alguns anexos do e-mail e diz se já foram importados. A tela chama em lotes pequenos,
// alguns ao mesmo tempo, para a lista ir se completando

const bodySchema = z.object({
	attachments: z
		.array(
			z.object({
				id: z.string().refine((id) => parseAttachmentId(id) !== null),
				fileName: z.string().min(1).max(255),
			}),
		)
		.min(1)
		.max(10),
})

export async function POST(request: Request) {
	const { session, response } = await requireSession(request)
	if (!session) return response

	if (!isInboxConfigured()) {
		return NextResponse.json({ error: 'Leitura de e-mail não configurada' }, { status: 503 })
	}

	const body = bodySchema.safeParse(await request.json().catch(() => null))
	if (!body.success) return NextResponse.json({ error: 'Anexos inválidos' }, { status: 400 })

	try {
		const statuses = await checkAttachments(session.user.id, body.data.attachments)
		return NextResponse.json({ statuses })
	} catch (error) {
		console.error('[email-statements] falha ao verificar anexos', error)
		return NextResponse.json({ error: 'Não foi possível ler os anexos' }, { status: 502 })
	}
}
