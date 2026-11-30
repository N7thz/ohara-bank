'use client'

import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

/** Resposta do assistente: markdown simples (negrito, listas, tabelas), sem HTML cru */
export function AssistantMarkdown({ children }: { children: string }) {
	return (
		<div className="space-y-2 text-sm leading-relaxed break-words">
			<ReactMarkdown
				remarkPlugins={[remarkGfm]}
				components={{
					p: (props) => <p {...props} />,
					strong: (props) => <strong className="font-semibold" {...props} />,
					ul: (props) => <ul className="list-disc space-y-1 pl-5" {...props} />,
					ol: (props) => <ol className="list-decimal space-y-1 pl-5" {...props} />,
					h1: (props) => <p className="font-semibold" {...props} />,
					h2: (props) => <p className="font-semibold" {...props} />,
					h3: (props) => <p className="font-semibold" {...props} />,
					a: (props) => (
						<a
							className="text-primary underline underline-offset-2"
							target="_blank"
							rel="noreferrer"
							{...props}
						/>
					),
					code: (props) => <code className="rounded bg-muted px-1 font-mono text-xs" {...props} />,
					table: (props) => (
						<div className="overflow-x-auto rounded-lg border">
							<table className="w-full text-xs tabular-nums" {...props} />
						</div>
					),
					th: (props) => <th className="border-b px-2 py-1.5 text-left font-medium" {...props} />,
					td: (props) => <td className="border-b px-2 py-1.5 last:text-right" {...props} />,
				}}
			>
				{children}
			</ReactMarkdown>
		</div>
	)
}
