import type { PayslipKind } from '@/lib/payslips'
import { PdfPasswordError } from '@/lib/pdf'
import { prisma } from '@/lib/prisma'
import { MissingAccountInfoError } from '@/lib/statements'
import { readImportFile } from '@/lib/statements/read-file'
import { downloadAttachments, type EmailAttachment } from './inbox'

// Compara cada anexo do e-mail com o que já foi importado (por e-mail ou à mão): o arquivo é
// lido como numa importação, sem gravar nada, e as transações procuradas no banco

/** O que o arquivo contém; não muda, então fica guardado entre buscas */
type Content =
	| { kind: 'statement'; bankName: string; number: string; externalIds: string[] }
	| {
			kind: 'payslip'
			employerName: string
			employerCnpj: string
			competence: Date
			payslipKind: PayslipKind
			netAmount: number
	  }
	| { kind: 'password' | 'needs-info' | 'not-statement' | 'unreadable' }

export type AttachmentStatus =
	/** Extrato ou holerite com coisa nova; `fresh` de `total` transações ainda não existem */
	| { state: 'new' | 'partial'; label: string; total: number; fresh: number }
	/** Tudo do arquivo já está no banco */
	| { state: 'imported'; label: string }
	/** Só dá para saber ao importar: PDF com senha ou CSV sem banco */
	| { state: 'password' | 'needs-info' }
	/** Não é extrato nem holerite (passagem, boleto, certificado...) */
	| { state: 'not-statement' | 'unreadable' }

export type CheckedAttachment = EmailAttachment & { status: AttachmentStatus | null }

/** Conteúdo gravado em JSON: a data do holerite volta como texto */
function fromJson(value: unknown): Content {
	const content = value as Content & { competence?: string | Date }
	if (content.kind === 'payslip') return { ...content, competence: new Date(content.competence) }
	return content
}

async function readContent(buffer: Buffer | null, fileName: string): Promise<Content> {
	if (!buffer) return { kind: 'unreadable' }

	const arrayBuffer = buffer.buffer.slice(
		buffer.byteOffset,
		buffer.byteOffset + buffer.byteLength,
	) as ArrayBuffer

	try {
		const file = await readImportFile(arrayBuffer, { fileName })
		if (file.kind === 'payslip') {
			const { employerName, employerCnpj, competence, kind, netAmount } = file.payslip
			return {
				kind: 'payslip',
				employerName,
				employerCnpj,
				competence,
				payslipKind: kind,
				netAmount,
			}
		}

		const { bankName, number, transactions } = file.statement
		if (transactions.length === 0) return { kind: 'not-statement' }
		return {
			kind: 'statement',
			bankName,
			number,
			externalIds: transactions.map((transaction) => transaction.externalId),
		}
	} catch (error) {
		if (error instanceof PdfPasswordError) return { kind: 'password' }
		if (error instanceof MissingAccountInfoError) return { kind: 'needs-info' }
		return { kind: 'not-statement' }
	}
}

async function statusOf(userId: string, content: Content): Promise<AttachmentStatus> {
	if (content.kind === 'statement') {
		const { bankName, number, externalIds } = content
		const label = bankName
		const total = new Set(externalIds).size

		const account = await prisma.bankAccount.findUnique({
			where: { userId_bankName_number: { userId, bankName, number } },
			select: { id: true },
		})
		const existing = account
			? await prisma.transaction.count({
					where: { accountId: account.id, externalId: { in: externalIds } },
				})
			: 0

		const fresh = total - existing
		if (fresh <= 0) return { state: 'imported', label }
		return { state: existing > 0 ? 'partial' : 'new', label, total, fresh }
	}

	if (content.kind === 'payslip') {
		const { employerName, employerCnpj, competence, payslipKind, netAmount } = content
		const month = `${String(competence.getUTCMonth() + 1).padStart(2, '0')}/${competence.getUTCFullYear()}`
		const label = `Holerite ${month} · ${employerName}`

		const existing = await prisma.payslip.findUnique({
			where: {
				userId_employerCnpj_competence_kind_netAmount: {
					userId,
					employerCnpj,
					competence,
					kind: payslipKind,
					netAmount,
				},
			},
			select: { id: true },
		})
		return existing ? { state: 'imported', label } : { state: 'new', label, total: 1, fresh: 1 }
	}

	return { state: content.kind }
}

export type ScanTarget = Pick<EmailAttachment, 'id' | 'fileName'>

/** Conteúdo dos anexos já lidos antes, por id */
async function loadScans(userId: string, ids: string[]) {
	const scans = await prisma.emailAttachmentScan.findMany({
		where: { userId, attachmentId: { in: ids } },
	})
	return new Map(scans.map((scan) => [scan.attachmentId, fromJson(scan.content)]))
}

/** Situação dos anexos que já foram lidos antes; os outros ficam com status null */
export async function knownStatuses(userId: string, attachments: EmailAttachment[]) {
	const scans = await loadScans(
		userId,
		attachments.map((attachment) => attachment.id),
	)
	return Promise.all(
		attachments.map(async (attachment) => {
			const content = scans.get(attachment.id)
			return { ...attachment, status: content ? await statusOf(userId, content) : null }
		}),
	)
}

/** Baixa e lê os anexos ainda não lidos (numa conexão só) e devolve a situação de cada um */
export async function checkAttachments(userId: string, targets: ScanTarget[]) {
	const scans = await loadScans(
		userId,
		targets.map((target) => target.id),
	)
	const pending = targets.filter((target) => !scans.has(target.id))

	if (pending.length > 0) {
		const names = new Map(pending.map((target) => [target.id, target.fileName]))
		await downloadAttachments(
			pending.map((target) => target.id),
			async (id, buffer) => {
				const content = await readContent(buffer, names.get(id) ?? '')
				scans.set(id, content)
				// Falha de leitura pode ser passageira: só guarda o que deu para ler
				if (content.kind === 'unreadable') return
				await prisma.emailAttachmentScan.upsert({
					where: { userId_attachmentId: { userId, attachmentId: id } },
					create: { userId, attachmentId: id, content },
					update: { content, scannedAt: new Date() },
				})
			},
		)
	}

	const entries = await Promise.all(
		targets.map(async (target) => {
			const content = scans.get(target.id) ?? { kind: 'unreadable' as const }
			return [target.id, await statusOf(userId, content)] as const
		}),
	)
	return Object.fromEntries(entries) as Record<string, AttachmentStatus>
}
