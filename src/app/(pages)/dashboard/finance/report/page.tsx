import type { Metadata } from 'next'
import { ReportView } from './_components/report-view'

export const metadata: Metadata = {
	title: 'Relatório',
	description: 'Resumo financeiro de qualquer período e sugestões de economia.',
}

export default function ReportPage() {
	return <ReportView />
}
