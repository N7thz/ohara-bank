import { describe, expect, it } from 'bun:test'
import { fromJson, SCAN_VERSION } from './scan-cache'

describe('fromJson', () => {
	it('sem versão, conta como não lido', () => {
		expect(fromJson({ kind: 'not-statement' })).toBeNull()
	})

	it('versão antiga conta como não lido', () => {
		expect(fromJson({ kind: 'not-statement', v: SCAN_VERSION - 1 })).toBeNull()
	})

	it('versão atual devolve o conteúdo sem o campo v', () => {
		expect(fromJson({ kind: 'not-statement', v: SCAN_VERSION })).toEqual({ kind: 'not-statement' })
	})

	it('holerite volta com a competência como Date', () => {
		const content = fromJson({
			kind: 'payslip',
			employerName: 'Empresa',
			employerCnpj: '00000000000191',
			competence: '2026-10-01T00:00:00.000Z',
			payslipKind: 'MONTHLY',
			netAmount: 1000,
			v: SCAN_VERSION,
		})
		expect(content?.kind === 'payslip' && content.competence instanceof Date).toBe(true)
	})

	it('null conta como não lido', () => {
		expect(fromJson(null)).toBeNull()
	})
})
