import { NextResponse } from 'next/server'
import { z } from 'zod'
import { requireSession } from '@/lib/api-session'
import { isInboxConfigured, listStatementAttachments } from '@/lib/email/inbox'
import { knownStatuses } from '@/lib/email/statement-status'
import { searchParamsObject } from '@/lib/transaction-filters'

// Anexos de extrato (OFX, CSV, PDF) na caixa do Gmail configurada em SMTP_USER, cada um com a
// situação em relação ao que já foi importado quando o anexo já foi lido antes (os outros vêm
// com status null e a tela pede em /check)

const querySchema = z.object({
	days: z.coerce.number().int().min(1).max(365).default(60),
})

export async function GET(request: Request) {
	const { session, response } = await requireSession(request)
	if (!session) return response

	if (!isInboxConfigured()) {
		return NextResponse.json(
			{ error: 'Configure SMTP_USER e SMTP_PASS para ler o e-mail', code: 'NOT_CONFIGURED' },
			{ status: 503 },
		)
	}

	const query = querySchema.safeParse(searchParamsObject(request))
	if (!query.success) {
		return NextResponse.json({ error: 'Período inválido' }, { status: 400 })
	}

	try {
		const found = await listStatementAttachments(query.data.days)
		const attachments = await knownStatuses(session.user.id, found)
		return NextResponse.json({ attachments })
	} catch (error) {
		console.error('[email-statements] falha ao ler a caixa', error)
		return NextResponse.json(
			{
				error:
					'Não foi possível acessar o e-mail. Verifique a senha de app e se o IMAP está ativo.',
			},
			{ status: 502 },
		)
	}
}
