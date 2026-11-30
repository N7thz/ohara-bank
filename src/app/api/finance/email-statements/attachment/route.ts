import { NextResponse } from 'next/server'
import { requireSession } from '@/lib/api-session'
import {
	AttachmentTooLargeError,
	downloadAttachment,
	isInboxConfigured,
	parseAttachmentId,
} from '@/lib/email/inbox'

// Conteúdo de um anexo listado em /api/finance/email-statements; a tela reenvia para /import

export async function GET(request: Request) {
	const { session, response } = await requireSession(request)
	if (!session) return response

	if (!isInboxConfigured()) {
		return NextResponse.json({ error: 'Leitura de e-mail não configurada' }, { status: 503 })
	}

	const id = parseAttachmentId(new URL(request.url).searchParams.get('id') ?? '')
	if (!id) return NextResponse.json({ error: 'Anexo inválido' }, { status: 400 })

	try {
		const attachment = await downloadAttachment(id.uid, id.part)
		if (!attachment) return NextResponse.json({ error: 'Anexo não encontrado' }, { status: 404 })

		return new NextResponse(new Uint8Array(attachment.content), {
			headers: {
				'Content-Type': 'application/octet-stream',
				'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(attachment.fileName)}`,
				'Cache-Control': 'private, no-store',
			},
		})
	} catch (error) {
		if (error instanceof AttachmentTooLargeError) {
			return NextResponse.json({ error: error.message }, { status: 413 })
		}
		console.error('[email-statements] falha ao baixar anexo', error)
		return NextResponse.json({ error: 'Não foi possível baixar o anexo' }, { status: 502 })
	}
}
