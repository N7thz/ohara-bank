import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { localTodayKey } from '@/lib/dates'
import { prisma } from '@/lib/prisma'
import { assistantWorkdir, claudeArgs, claudeBin } from './agent'
import { openTurn, releaseConversation } from './bridge'
import type { ToolContext } from './tools'

// Um "turno" roda `claude -p` com a pergunta no stdin e repassa o andamento ao navegador
// em NDJSON (um JSON por linha). Alterações não esperam o turno: viram cartões pendentes.

export type AssistantStreamEvent =
	| { type: 'conversation'; id: string; title: string }
	| { type: 'thinking' }
	| { type: 'delta'; text: string }
	| { type: 'message'; id: string; text: string }
	| { type: 'tool'; name: string }
	| { type: 'action'; id: string; toolName: string; summary: string }
	| { type: 'done' }
	| { type: 'error'; message: string }

type Emit = (event: AssistantStreamEvent) => void

/** Um turno muito longo provavelmente travou */
const TURN_TIMEOUT_MS = 5 * 60_000

const WEEKDAY = new Intl.DateTimeFormat('pt-BR', {
	weekday: 'long',
	timeZone: 'America/Sao_Paulo',
})

const STATUS_LABEL = { APPROVED: 'confirmada e aplicada', DENIED: 'cancelada', FAILED: 'falhou' }

/** Contexto que vai na frente da pergunta; no histórico fica só o texto do usuário */
export async function buildPrompt(conversationId: string, text: string, page: string | undefined) {
	// Alterações decididas depois da última pergunta: o Claude não viu a decisão
	const lastUser = await prisma.assistantMessage.findFirst({
		where: { conversationId, role: 'USER' },
		orderBy: { createdAt: 'desc' },
		select: { createdAt: true },
	})
	const decided = lastUser
		? await prisma.assistantMessage.findMany({
				where: {
					conversationId,
					role: 'ACTION',
					status: { in: ['APPROVED', 'DENIED', 'FAILED'] },
					createdAt: { gt: lastUser.createdAt },
				},
				orderBy: { createdAt: 'asc' },
			})
		: []

	const lines = [`Hoje: ${localTodayKey()} (${WEEKDAY.format(new Date())})`]
	if (page) lines.push(`Tela aberta: ${page}`)
	for (const action of decided) {
		const status = action.status as keyof typeof STATUS_LABEL
		lines.push(`Alteração "${action.content}": ${STATUS_LABEL[status]}`)
	}
	return `[${lines.join(' · ')}]\n\n${text}`
}

interface StreamLine {
	type: string
	subtype?: string
	is_error?: boolean
	result?: string
	event?: {
		type: string
		delta?: { type: string; text?: string }
		content_block?: { type: string; name?: string }
	}
	message?: { id: string; content: { type: string; text?: string }[] }
}

export async function runTurn(options: {
	conversationId: string
	userId: string
	sessionId: string
	/** false na primeira mensagem: cria a sessão com esse id */
	resume: boolean
	prompt: string
	ctx: ToolContext
	emit: Emit
}) {
	const { conversationId, emit } = options
	const turn = openTurn({
		conversationId,
		userId: options.userId,
		tool: options.ctx,
		onTool: (name) => emit({ type: 'tool', name }),
		onAction: (action) => emit({ type: 'action', ...action }),
	})

	let finished = false
	let timer: ReturnType<typeof setTimeout> | undefined
	try {
		emit({ type: 'thinking' })
		const child = spawn(
			claudeBin(),
			claudeArgs({
				sessionId: options.sessionId,
				resume: options.resume,
				mcpUrl: `${options.ctx.origin}/api/assistant/mcp`,
				token: turn.token,
			}),
			{ cwd: assistantWorkdir(), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true },
		)
		timer = setTimeout(() => child.kill(), TURN_TIMEOUT_MS)
		let stderr = ''
		child.stderr.on('data', (chunk) => {
			stderr = (stderr + chunk).slice(-2000)
		})
		const exited = new Promise<number | null>((resolve, reject) => {
			child.on('error', reject)
			child.on('close', resolve)
		})
		// Evita "unhandledRejection" enquanto o stdout ainda está sendo lido; o erro é relido abaixo
		exited.catch(() => {})
		// O CLI pode sair antes de ler a pergunta (sem login, flag errada): o erro aparece no resultado
		child.stdin.on('error', () => {})
		child.stdin.end(options.prompt)

		for await (const raw of createInterface({ input: child.stdout })) {
			if (!raw.trim()) continue
			let line: StreamLine
			try {
				line = JSON.parse(raw)
			} catch {
				continue
			}
			if (line.type === 'stream_event' && line.event) {
				const { event } = line
				if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta') {
					emit({ type: 'delta', text: event.delta.text ?? '' })
				}
			} else if (line.type === 'assistant' && line.message) {
				const text = line.message.content
					.map((block) => (block.type === 'text' ? (block.text ?? '') : ''))
					.join('')
				if (text.trim()) {
					await prisma.assistantMessage.create({
						data: { conversationId, role: 'ASSISTANT', content: text },
					})
					emit({ type: 'message', id: line.message.id, text })
				}
			} else if (line.type === 'result') {
				finished = true
				if (line.is_error) {
					console.error('[assistant] turno terminou com erro', line.subtype, line.result)
					emit({ type: 'error', message: describeResult(line.result) })
				} else {
					emit({ type: 'done' })
				}
			}
		}

		const code = await exited
		if (!finished) {
			console.error('[assistant] claude saiu sem resultado', code, stderr)
			emit({ type: 'error', message: 'O Claude Code parou sem responder. Tente de novo.' })
		}
	} catch (error) {
		console.error('[assistant] turno falhou', error)
		const missing = (error as NodeJS.ErrnoException)?.code === 'ENOENT'
		emit({
			type: 'error',
			message: missing
				? 'Claude Code não encontrado nesta máquina. Instale e faça login, ou defina CLAUDE_BIN no .env.'
				: 'Falha ao falar com o assistente.',
		})
	} finally {
		clearTimeout(timer)
		turn.close()
		releaseConversation(conversationId)
		await prisma.assistantConversation
			.update({ where: { id: conversationId }, data: { updatedAt: new Date() } })
			.catch(() => {})
	}
}

function describeResult(result: string | undefined) {
	const text = result ?? ''
	if (/limit|usage/i.test(text))
		return 'Limite de uso da sua assinatura do Claude atingido. Tente mais tarde.'
	if (/log ?in|auth/i.test(text))
		return 'O Claude Code não está logado. Rode `claude` no terminal e faça login.'
	return 'O assistente encontrou um erro. Tente de novo.'
}

/** Resposta em NDJSON com o turno rodando em segundo plano */
export function ndjsonResponse(run: (emit: Emit) => Promise<void>) {
	const encoder = new TextEncoder()
	const body = new ReadableStream<Uint8Array>({
		async start(controller) {
			let open = true
			const emit: Emit = (event) => {
				if (!open) return
				try {
					controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`))
				} catch {
					// Navegador fechou: o turno segue até o fim e fica salvo
					open = false
				}
			}
			await run(emit)
			if (open) controller.close()
		},
	})
	return new Response(body, {
		headers: {
			'content-type': 'application/x-ndjson; charset=utf-8',
			'cache-control': 'no-store',
		},
	})
}

export function toolContext(request: Request): ToolContext {
	return { origin: new URL(request.url).origin, cookie: request.headers.get('cookie') ?? '' }
}
