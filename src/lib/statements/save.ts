import { prisma } from '@/lib/prisma'
import { applyTagRules } from '@/lib/tags'
import type { ParsedStatement } from './types'

/**
 * Grava conta, transações e tags numa única transação do banco: ou entra tudo, ou nada.
 * Transações já importadas são ignoradas
 */
export async function saveStatement(userId: string, statement: ParsedStatement) {
	const { bankName, number, type, balance, balanceDate } = statement

	return prisma.$transaction(
		async (tx) => {
			const account = await tx.bankAccount.upsert({
				where: { userId_bankName_number: { userId, bankName, number } },
				create: { userId, bankName, number, type, balance, balanceDate },
				update: {},
			})

			// Só atualiza o saldo se o arquivo for mais recente que o último importado
			if (
				balance !== null &&
				balanceDate &&
				(!account.balanceDate || balanceDate >= account.balanceDate)
			) {
				await tx.bankAccount.update({
					where: { id: account.id },
					data: { balance, balanceDate },
				})
			}

			const created = await tx.transaction.createManyAndReturn({
				data: statement.transactions.map((item) => ({ ...item, accountId: account.id })),
				skipDuplicates: true,
				select: { id: true },
			})

			// Regras de tag valem só para as transações novas: uma tag removida à mão não volta
			await applyTagRules({ userId, transactionIds: created.map((item) => item.id), db: tx })

			// Conta separada (vale-alimentação): a tag é criada fora dos totais na primeira vez;
			// se a pessoa mudar isso depois, a escolha dela fica
			if (statement.separateTag) {
				const tag = await tx.tag.upsert({
					where: { userId_name: { userId, name: statement.separateTag } },
					create: { userId, name: statement.separateTag, color: 'yellow', excludeFromTotals: true },
					update: {},
				})
				// Inclui transações antigas que ficaram sem a tag (importação interrompida antes).
				// Como a conta inteira é separada, recoloca a tag mesmo se foi tirada à mão
				const missing = await tx.transaction.findMany({
					where: { accountId: account.id, tags: { none: { tagId: tag.id } } },
					select: { id: true },
				})
				await tx.transactionTag.createMany({
					data: missing.map((item) => ({ transactionId: item.id, tagId: tag.id })),
					skipDuplicates: true,
				})
			}

			// Sobraram sem tag: é o que a pessoa ainda precisa conferir
			const untagged = await tx.transaction.count({
				where: { id: { in: created.map((item) => item.id) }, tags: { none: {} } },
			})

			const imported = created.length
			return { account, imported, duplicates: statement.transactions.length - imported, untagged }
		},
		{ timeout: 30_000 },
	)
}
