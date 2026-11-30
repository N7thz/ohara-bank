import { groupRows, type PdfItem, type PdfRow } from '@/lib/pdf'
import { hashIds } from './csv'
import type { ParsedStatement, ParsedTransaction } from './types'

const MONTHS = [
	'janeiro',
	'fevereiro',
	'março',
	'abril',
	'maio',
	'junho',
	'julho',
	'agosto',
	'setembro',
	'outubro',
	'novembro',
	'dezembro',
]

// "29 novembro 2026": cabeçalho de dia, vale para os lançamentos abaixo dele
const DAY_HEADER = /^(\d{1,2}) ([a-zç]+) (\d{4})$/i
// "-R$ 16,25" ou "+R$ 280,00"
const AMOUNT = /^([+-])\s*R\$\s*(\d{1,3}(?:\.\d{3})*,\d{2})$/
const BALANCE = /^R\$\s*(\d{1,3}(?:\.\d{3})*,\d{2})$/
const UPDATED_AT = /extrato atualizado em (\d{2})\/(\d{2})\/(\d{4})/i

function rowText(row: PdfRow): string {
	return row.map((item) => item.text).join(' ')
}

// 1.234,56 → 1234.56
function parseMoney(text: string): number {
	return Number(text.replace(/\./g, '').replace(',', '.'))
}

function parseDayHeader(text: string): Date | null {
	const match = text.match(DAY_HEADER)
	if (!match) return null
	const month = MONTHS.indexOf(match[2].toLowerCase())
	if (month < 0) return null
	return new Date(Date.UTC(Number(match[3]), month, Number(match[1])))
}

/** Extrato do cartão de benefício Pluxee (Alimentação/Refeição) exportado pelo app */
export function isPluxeeStatement(pages: PdfRow[][]): boolean {
	const text = (pages[0] ?? []).map(rowText).join('\n')
	return /^Pluxee$/m.test(text) && /saldo disponível/i.test(text)
}

/** null quando o PDF não é extrato da Pluxee */
export function parsePluxeeStatementItems(items: PdfItem[][]): ParsedStatement | null {
	const pages = items.map(groupRows)
	if (!isPluxeeStatement(pages)) return null

	const firstPage = pages[0]
	const texts = firstPage.map(rowText)

	// O nome do cartão (Alimentação, Refeição...) vem logo abaixo de "Pluxee"
	const brandIndex = texts.indexOf('Pluxee')
	const card = texts[brandIndex + 1]?.trim() || 'Benefício'

	// Na mesma linha costuma vir "Extrato atualizado em ..."
	const balanceIndex = texts.findIndex((text) => /^saldo disponível/i.test(text))
	const balanceText = texts
		.slice(balanceIndex + 1, balanceIndex + 4)
		.map((text) => text.match(BALANCE))
		.find(Boolean)
	const updated = texts.join('\n').match(UPDATED_AT)

	const parsed: Omit<ParsedTransaction, 'externalId'>[] = []
	let date: Date | null = null

	for (const row of pages.flat()) {
		const text = rowText(row)
		const header = parseDayHeader(text)
		if (header) {
			date = header
			continue
		}

		const amountItem = row.find((item) => AMOUNT.test(item.text))
		if (!amountItem || !date) continue

		const [, sign, value] = amountItem.text.match(AMOUNT) ?? []
		const description = row
			.filter((item) => item !== amountItem)
			.map((item) => item.text)
			.join(' ')
		if (!description) continue

		const amount = parseMoney(value)
		parsed.push({ date, amount: sign === '-' ? -amount : amount, description })
	}

	return {
		bankName: 'Pluxee',
		number: card,
		type: 'CHECKING',
		balance: balanceText ? parseMoney(balanceText[1]) : null,
		balanceDate: updated
			? new Date(Date.UTC(Number(updated[3]), Number(updated[2]) - 1, Number(updated[1])))
			: null,
		transactions: hashIds(parsed),
		// Benefício fica separado: não soma nas entradas e gastos da conta corrente
		separateTag: /refei/i.test(card) ? 'Vale-refeição' : 'Vale-alimentação',
	}
}
