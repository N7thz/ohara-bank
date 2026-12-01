import { ImapFlow, type MessageStructureObject } from 'imapflow'

// Leitura da caixa do Gmail por IMAP com a mesma senha de app do envio (SMTP_USER e SMTP_PASS).
// IMAP_HOST e IMAP_PORT só são necessários fora do Gmail

const ACCEPTED_EXTENSIONS = ['.ofx', '.csv', '.pdf']
export const MAX_ATTACHMENT_SIZE = 5 * 1024 * 1024
/** Quantos e-mails mais recentes com anexo são examinados por busca */
const MAX_MESSAGES = 60

export function isInboxConfigured() {
	return !!process.env.SMTP_USER && !!process.env.SMTP_PASS
}

export interface EmailAttachment {
	/** Identifica o anexo para o download: "<uid>:<parte>" */
	id: string
	fileName: string
	size: number
	messageSubject: string
	from: string
	receivedAt: string
}

function createClient() {
	return new ImapFlow({
		host: process.env.IMAP_HOST ?? 'imap.gmail.com',
		port: Number(process.env.IMAP_PORT ?? 993),
		secure: true,
		auth: { user: process.env.SMTP_USER as string, pass: process.env.SMTP_PASS as string },
		logger: false,
	})
}

async function withMailbox<T>(run: (client: ImapFlow) => Promise<T>): Promise<T> {
	if (!isInboxConfigured())
		throw new Error('Leitura de e-mail não configurada (SMTP_USER e SMTP_PASS)')

	const client = createClient()
	await client.connect()
	try {
		// No Gmail, "Todos os e-mails" inclui os arquivados; fora dele, a caixa de entrada
		const mailboxes = await client.list()
		const all = mailboxes.find((mailbox) => mailbox.specialUse === '\\All')
		const lock = await client.getMailboxLock(all?.path ?? 'INBOX', { readOnly: true })
		try {
			return await run(client)
		} finally {
			lock.release()
		}
	} finally {
		await client.logout().catch(() => client.close())
	}
}

function fileNameOf(node: MessageStructureObject) {
	return node.dispositionParameters?.filename ?? node.parameters?.name ?? null
}

/** Anexos OFX, CSV ou PDF da mensagem, em qualquer nível do multipart */
export function findStatementParts(node: MessageStructureObject | undefined) {
	const found: { part: string; fileName: string; size: number }[] = []

	function walk(current: MessageStructureObject) {
		for (const child of current.childNodes ?? []) walk(child)
		const fileName = fileNameOf(current)
		if (!fileName || !current.part) return
		const lower = fileName.toLowerCase()
		if (!ACCEPTED_EXTENSIONS.some((extension) => lower.endsWith(extension))) return
		// O tamanho da estrutura é o codificado: base64 ocupa 4/3 do arquivo
		const encoded = current.size ?? 0
		const size =
			current.encoding?.toLowerCase() === 'base64' ? Math.floor((encoded * 3) / 4) : encoded
		found.push({ part: current.part, fileName, size })
	}

	if (node) walk(node)
	return found
}

/** A parte pedida é um dos anexos de extrato da mensagem? Devolve o anexo ou null */
export function statementPartOf(node: MessageStructureObject | undefined, part: string) {
	return findStatementParts(node).find((found) => found.part === part) ?? null
}

/** Anexos de extrato recebidos nos últimos `days` dias, do mais novo para o mais antigo */
export function listStatementAttachments(days: number) {
	return withMailbox(async (client) => {
		const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000)
		const isGmail = (process.env.IMAP_HOST ?? 'imap.gmail.com') === 'imap.gmail.com'

		// O Gmail filtra por anexo no servidor; nos demais, filtra pela estrutura da mensagem
		const uids = await client.search(
			isGmail
				? {
						gmraw: `has:attachment (filename:ofx OR filename:csv OR filename:pdf) newer_than:${days}d`,
					}
				: { since },
			{ uid: true },
		)
		if (!uids || uids.length === 0) return []

		const recent = uids.sort((a, b) => b - a).slice(0, MAX_MESSAGES)
		const attachments: EmailAttachment[] = []

		for await (const message of client.fetch(
			recent,
			{ envelope: true, bodyStructure: true, internalDate: true },
			{ uid: true },
		)) {
			const sender = message.envelope?.from?.[0]
			const from = sender?.name || sender?.address || ''
			const receivedAt = new Date(message.internalDate ?? message.envelope?.date ?? Date.now())

			for (const { part, fileName, size } of findStatementParts(message.bodyStructure)) {
				attachments.push({
					id: `${message.uid}:${part}`,
					fileName,
					size,
					messageSubject: message.envelope?.subject ?? '(sem assunto)',
					from,
					receivedAt: receivedAt.toISOString(),
				})
			}
		}

		return attachments.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
	})
}

export class AttachmentTooLargeError extends Error {
	constructor() {
		super('Anexo maior que 5 MB')
	}
}

const ID_PATTERN = /^(\d+):(\d+(?:\.\d+)*)$/

/** "<uid>:<parte>" → uid e parte; null se o id não tiver esse formato */
export function parseAttachmentId(id: string) {
	const match = id.match(ID_PATTERN)
	return match ? { uid: Number(match[1]), part: match[2] } : null
}

async function download(client: ImapFlow, uid: number, part: string) {
	// Só baixa a parte se for mesmo um anexo de extrato da mensagem (nunca o corpo do e-mail)
	const message = await client.fetchOne(String(uid), { bodyStructure: true }, { uid: true })
	const attachment = message ? statementPartOf(message.bodyStructure, part) : null
	if (!attachment) return null

	const result = await client.download(String(uid), part, {
		uid: true,
		maxBytes: MAX_ATTACHMENT_SIZE + 1,
	})
	if (!result.content) return null

	const chunks: Buffer[] = []
	let total = 0
	for await (const chunk of result.content) {
		total += chunk.length
		if (total > MAX_ATTACHMENT_SIZE) throw new AttachmentTooLargeError()
		chunks.push(chunk)
	}

	return { fileName: attachment.fileName, content: Buffer.concat(chunks) }
}

/** Conteúdo de um anexo listado por `listStatementAttachments` */
export function downloadAttachment(uid: number, part: string) {
	return withMailbox((client) => download(client, uid, part))
}

/**
 * Baixa vários anexos numa conexão só, um por vez, entregando cada conteúdo a `onContent`.
 * Anexo grande demais ou sumido chega como null
 */
export function downloadAttachments(
	ids: string[],
	onContent: (id: string, file: { fileName: string; content: Buffer } | null) => Promise<void>,
) {
	return withMailbox(async (client) => {
		for (const id of ids) {
			const parsed = parseAttachmentId(id)
			let file: { fileName: string; content: Buffer } | null = null
			if (parsed) {
				try {
					file = await download(client, parsed.uid, parsed.part)
				} catch (error) {
					if (!(error instanceof AttachmentTooLargeError)) throw error
				}
			}
			await onContent(id, file)
		}
	})
}
