import { describe, expect, test } from 'bun:test'
import type { PdfItem } from '@/lib/pdf'
import { parsePluxeeStatementItems } from './pluxee-pdf'

// Itens de texto montados à mão no lugar de um PDF real
const item = (text: string, x: number, y: number): PdfItem => ({
	text,
	x,
	y,
	width: text.length * 4,
})

const tx = (y: number, description: string, value: string, detail: string) => [
	item(description, 92, y),
	item(value, 495, y),
	item(detail, 92, y - 14),
]

const statement: PdfItem[][] = [
	[
		item('Pluxee', 92, 800),
		item('Alimentação', 92, 785),
		item('Saldo disponível', 48, 750),
		item('Extrato atualizado em 29/11/2026 22:26', 365, 750),
		item('R$ 1.066,28', 48, 730),
		item('29 novembro 2026', 32, 680),
		...tx(660, 'Padaria Abelha', '-R$ 16,25', 'Compra no Alimentação • 20:14'),
		...tx(620, 'Padaria Abelha', '-R$ 16,25', 'Compra no Alimentação • 10:14'),
		item('24 novembro 2026', 32, 580),
		item('PDF gerado em 29/11/2026 22:27', 222, 40),
	],
	[
		// O dia da página anterior continua valendo
		...tx(780, 'Dila Salgados', '-R$ 21,99', 'Compra no Alimentação • 12:28'),
		item('20 novembro 2026', 32, 740),
		...tx(720, 'Disponibilizacao De Valor', '+R$ 280,00', 'Alimentação • 00:00'),
		item('PDF gerado em 29/11/2026 22:27', 222, 40),
	],
]

describe('extrato Pluxee', () => {
	const parsed = parsePluxeeStatementItems(statement)

	test('reconhece só o extrato da Pluxee', () => {
		expect(parsed).not.toBeNull()
		expect(parsePluxeeStatementItems([[item('Extrato conta / lançamentos', 100, 700)]])).toBeNull()
	})

	test('conta pelo nome do cartão, com saldo e data de atualização', () => {
		expect(parsed?.bankName).toBe('Pluxee')
		expect(parsed?.number).toBe('Alimentação')
		expect(parsed?.balance).toBe(1066.28)
		expect(parsed?.balanceDate?.toISOString().slice(0, 10)).toBe('2026-11-29')
		expect(parsed?.separateTag).toBe('Vale-alimentação')
	})

	test('compras saem, crédito do benefício entra; o dia segue entre páginas', () => {
		expect(
			parsed?.transactions.map((t) => [t.date.toISOString().slice(0, 10), t.description, t.amount]),
		).toEqual([
			['2026-11-29', 'Padaria Abelha', -16.25],
			['2026-11-29', 'Padaria Abelha', -16.25],
			['2026-11-24', 'Dila Salgados', -21.99],
			['2026-11-20', 'Disponibilizacao De Valor', 280],
		])
	})

	test('compras iguais no mesmo dia ganham ids diferentes', () => {
		const [a, b] = parsed?.transactions ?? []
		expect(a.externalId).not.toBe(b.externalId)
	})
})
