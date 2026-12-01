import { describe, expect, it } from 'bun:test'
import { findStatementParts, statementPartOf } from './inbox'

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

describe('statementPartOf', () => {
	const structure = {
		type: 'multipart/mixed',
		childNodes: [
			{ part: '1', type: 'text/plain' },
			{
				part: '2',
				type: 'application/pdf',
				size: 1200,
				disposition: 'attachment',
				dispositionParameters: { filename: 'extrato.pdf' },
			},
			{ part: '3', type: 'image/jpeg', dispositionParameters: { filename: 'foto.jpg' } },
		],
	}

	it('devolve o anexo quando a parte é um PDF anexo', () => {
		expect(statementPartOf(structure, '2')).toEqual({
			part: '2',
			fileName: 'extrato.pdf',
			size: 1200,
		})
	})

	it('recusa o corpo de texto, sem nome de arquivo', () => {
		expect(statementPartOf(structure, '1')).toBeNull()
	})

	it('recusa anexo que não é de extrato', () => {
		expect(statementPartOf(structure, '3')).toBeNull()
	})

	it('recusa parte inexistente', () => {
		expect(statementPartOf(structure, '9.9')).toBeNull()
	})

	it('sem estrutura, recusa', () => {
		expect(statementPartOf(undefined, '2')).toBeNull()
	})
})
