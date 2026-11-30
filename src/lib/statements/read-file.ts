import { type ParsedPayslip, parsePayslipRows } from '@/lib/payslips'
import { groupRows, isPdf, readPdfItems } from '@/lib/pdf'
import { type AccountType, type ParsedStatement, parseStatement } from '.'
import { parseItauStatementItems } from './itau-pdf'
import { parsePluxeeStatementItems } from './pluxee-pdf'

export type ImportFile =
	| { kind: 'statement'; statement: ParsedStatement }
	| { kind: 'payslip'; payslip: ParsedPayslip }

export interface ReadImportFileOptions {
	fileName: string
	/** Só para PDF com senha (fatura do cartão Itaú: 5 primeiros dígitos do CPF) */
	password?: string
	/** Só para CSV genérico, que não diz de qual banco é */
	bankName?: string
	type?: AccountType
}

/**
 * Lê um arquivo de importação: extrato (OFX, CSV, PDF do Itaú ou da Pluxee) ou holerite em PDF.
 * Lança PdfPasswordError, MissingAccountInfoError ou Error com a mensagem para a tela
 */
export async function readImportFile(
	buffer: ArrayBuffer,
	{ fileName, password, bankName, type }: ReadImportFileOptions,
): Promise<ImportFile> {
	if (!isPdf(buffer)) {
		return { kind: 'statement', statement: parseStatement(buffer, { bankName, type, fileName }) }
	}

	// PDF: extrato do Itaú ou da Pluxee vira transações; os demais são tratados como holerite.
	// O arquivo é lido uma vez só
	const items = await readPdfItems(buffer, password)
	const statement = parseItauStatementItems(items) ?? parsePluxeeStatementItems(items)
	if (statement) return { kind: 'statement', statement }

	return { kind: 'payslip', payslip: parsePayslipRows(items.map(groupRows)) }
}
