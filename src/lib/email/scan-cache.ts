import type { PayslipKind } from '@/lib/payslips'

/**
 * Suba este número sempre que um leitor de extrato ou holerite for criado ou corrigido:
 * os anexos já lidos com outra versão são lidos de novo na próxima busca
 */
export const SCAN_VERSION = 2

/** O que o arquivo contém; não muda, então fica guardado entre buscas */
export type Content =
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

/** Conteúdo gravado em JSON; null se foi lido por outra versão dos leitores */
export function fromJson(value: unknown): Content | null {
	const content = value as (Content & { v?: number; competence?: string | Date }) | null
	if (!content || content.v !== SCAN_VERSION) return null
	const { v: _, ...rest } = content
	if (rest.kind === 'payslip')
		return { ...rest, competence: new Date(rest.competence as string) } as Content
	return rest as Content
}
