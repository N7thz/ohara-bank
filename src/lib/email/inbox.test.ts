import { describe, expect, it } from 'bun:test'
import { findStatementParts } from './inbox'

describe('findStatementParts', () => {
	it('acha anexos OFX, CSV e PDF em qualquer nível e ignora o resto', () => {
		const parts = findStatementParts({
			type: 'multipart/mixed',
			childNodes: [
				{
					type: 'multipart/alternative',
					childNodes: [
						{ part: '1.1', type: 'text/plain' },
						{ part: '1.2', type: 'text/html' },
					],
				},
				{
					part: '2',
					type: 'application/pdf',
					size: 1200,
					disposition: 'attachment',
					dispositionParameters: { filename: 'Fatura-Itau.PDF' },
				},
				{ part: '3', type: 'image/png', dispositionParameters: { filename: 'logo.png' } },
				{ part: '4', type: 'application/octet-stream', parameters: { name: 'extrato.ofx' } },
			],
		})

		expect(parts).toEqual([
			{ part: '2', fileName: 'Fatura-Itau.PDF', size: 1200 },
			{ part: '4', fileName: 'extrato.ofx', size: 0 },
		])
	})

	it('sem estrutura, nenhum anexo', () => {
		expect(findStatementParts(undefined)).toEqual([])
	})
})
