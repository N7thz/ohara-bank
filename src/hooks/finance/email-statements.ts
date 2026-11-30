'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { api } from '@/lib/api'
import type { AttachmentStatus } from '@/lib/email/statement-status'

// /api/finance/email-statements

export type { AttachmentStatus }

export interface EmailAttachment {
	/** "<uid>:<parte>", usado para baixar */
	id: string
	fileName: string
	size: number
	messageSubject: string
	from: string
	receivedAt: string
	/** null = ainda não lido; a tela pede em /check */
	status: AttachmentStatus | null
}

export const emailStatementsKeys = {
	// Fora de ['finance']: importar só recalcula a situação, sem refazer tudo de finanças
	all: ['email-statements'] as const,
	list: (days: number) => ['email-statements', days] as const,
}

export function useEmailStatements(days: number, enabled: boolean) {
	return useQuery({
		queryKey: emailStatementsKeys.list(days),
		queryFn: async () => {
			const { data } = await api.get<{ attachments: EmailAttachment[] }>(
				'/finance/email-statements',
				{ params: { days } },
			)
			return data.attachments
		},
		enabled,
		staleTime: 60_000,
		retry: false,
	})
}

const CHECK_BATCH = 4
const CHECK_PARALLEL = 3

/**
 * Lê no servidor os anexos ainda sem situação, em lotes paralelos, e vai completando a lista.
 * Devolve quantos ainda faltam
 */
export function useCheckEmailStatements(days: number, attachments: EmailAttachment[] | undefined) {
	const queryClient = useQueryClient()
	const inFlight = useRef(new Set<string>())
	const [failed, setFailed] = useState(new Set<string>())

	const unchecked = (attachments ?? []).filter(
		(attachment) => attachment.status === null && !failed.has(attachment.id),
	)
	const uncheckedKey = unchecked.map((attachment) => attachment.id).join(',')

	// biome-ignore lint/correctness/useExhaustiveDependencies: a lista muda de identidade a cada lote; os ids bastam
	useEffect(() => {
		const queue = unchecked.filter((attachment) => !inFlight.current.has(attachment.id))
		if (queue.length === 0) return

		const batches: EmailAttachment[][] = []
		for (let index = 0; index < queue.length; index += CHECK_BATCH) {
			batches.push(queue.slice(index, index + CHECK_BATCH))
		}
		for (const attachment of queue) inFlight.current.add(attachment.id)

		async function worker() {
			for (let batch = batches.shift(); batch; batch = batches.shift()) {
				const targets = batch.map(({ id, fileName }) => ({ id, fileName }))
				try {
					const { data } = await api.post<{ statuses: Record<string, AttachmentStatus> }>(
						'/finance/email-statements/check',
						{ attachments: targets },
					)
					queryClient.setQueryData<EmailAttachment[]>(emailStatementsKeys.list(days), (current) =>
						current?.map((attachment) =>
							data.statuses[attachment.id]
								? { ...attachment, status: data.statuses[attachment.id] }
								: attachment,
						),
					)
				} catch {
					// Sem situação: o anexo continua na lista e pode ser importado do mesmo jeito
					setFailed((current) => new Set([...current, ...targets.map((target) => target.id)]))
				} finally {
					for (const target of targets) inFlight.current.delete(target.id)
				}
			}
		}

		for (let index = 0; index < CHECK_PARALLEL; index++) worker()
	}, [uncheckedKey, days, queryClient])

	return { remaining: unchecked.length, failed }
}

/** Baixa o anexo como File, pronto para o mesmo fluxo de importação dos arquivos locais */
export async function downloadEmailAttachment(attachment: EmailAttachment) {
	const { data } = await api.get<Blob>('/finance/email-statements/attachment', {
		params: { id: attachment.id },
		responseType: 'blob',
	})
	return new File([data], attachment.fileName)
}
