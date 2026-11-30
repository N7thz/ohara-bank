import { Text } from 'react-email'
import { formatDate } from '@/lib/format'
import { CtaButton, EmailLayout, ItemList } from './components/email-layout'

// Lembrete de sábado: importar os extratos da semana, com até onde cada conta já está

export interface StatementReminderProps {
	title: string
	accounts: { id: string; name: string; lastDate: string | null; daysAgo: number | null }[]
}

const agoLabel = (daysAgo: number | null) =>
	daysAgo === null
		? 'sem lançamentos'
		: daysAgo <= 0
			? 'em dia'
			: daysAgo === 1
				? 'há 1 dia'
				: `há ${daysAgo} dias`

export default function StatementReminder({ title, accounts }: StatementReminderProps) {
	return (
		<EmailLayout title={title} preview="Baixe os extratos da semana e importe no app">
			<Text className="m-0 mb-4 text-sm text-gray-900">
				Baixe os extratos da semana nos bancos e importe no app para manter resumos, orçamentos e
				contas a vencer em dia.
			</Text>
			{accounts.length > 0 && (
				<ItemList
					items={accounts.map((account) => ({
						key: account.id,
						label: account.name,
						note: account.lastDate
							? `Último lançamento em ${formatDate(account.lastDate)}`
							: 'Nenhum extrato importado',
						value: agoLabel(account.daysAgo),
					}))}
				/>
			)}
			<CtaButton path="/dashboard/finance">Importar extratos</CtaButton>
		</EmailLayout>
	)
}

StatementReminder.PreviewProps = {
	title: 'Hora de importar os extratos da semana',
	accounts: [
		{ id: '1', name: 'Nubank · cartão', lastDate: '2026-11-21', daysAgo: 14 },
		{ id: '2', name: 'Pluxee · Alimentação', lastDate: '2026-11-29', daysAgo: 6 },
		{ id: '3', name: 'Itaú · 1234/5678-9', lastDate: '2026-12-04', daysAgo: 1 },
	],
} satisfies StatementReminderProps
