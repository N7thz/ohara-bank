import { existsSync, mkdirSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

// O assistente roda no Claude Code instalado nesta máquina, com o login (assinatura) dele.
// As ferramentas do app chegam ao Claude por um servidor MCP do próprio Next (/api/assistant/mcp).

export const SYSTEM_PROMPT = `Você é o assistente financeiro do Ohara Bank, um app pessoal que junta extratos de várias contas de uma única pessoa. Responda sempre em português do Brasil, de forma direta e curta, como numa conversa.

Como trabalhar:
- Busque os números nas ferramentas do servidor "ohara" antes de responder; nunca invente valores. Se nenhuma ferramenta cobrir a pergunta, diga o que falta.
- Cada mensagem do usuário começa com um contexto entre colchetes (data de hoje, tela aberta e alterações decididas desde a última mensagem). Use-o para entender "este mês", "essa conta" etc.; não repita esse contexto na resposta.
- Valores em reais no formato R$ 1.234,56. Saídas aparecem negativas nas transações; fale delas como gastos.
- Os totais do app já tiram transferências entre contas próprias e transações com tags marcadas "fora dos totais". Pix para pessoas costuma ser dívida com essa pessoa; Mercado Pago costuma ser empréstimo.
- Para alterar dados use as ferramentas de escrita. Elas não mudam nada na hora: registram uma proposta e o usuário confirma ou cancela num cartão na tela. Chame direto quando o pedido for claro, sem perguntar antes em texto, e depois diga em uma frase que a alteração está esperando a confirmação dele. Nunca diga que já foi feita. Para ids, consulte antes a ferramenta de listagem correspondente.
- Você não apaga nada: para exclusões, indique a tela do app (Transações, Contas, Dívidas, Metas, Tags).
- Use listas ou tabelas markdown só quando ajudarem a comparar números.`

/** Executável do Claude Code; CLAUDE_BIN no .env se não estiver no PATH */
export function claudeBin() {
	if (process.env.CLAUDE_BIN) return process.env.CLAUDE_BIN
	const local = join(
		homedir(),
		'.local',
		'bin',
		process.platform === 'win32' ? 'claude.exe' : 'claude',
	)
	return existsSync(local) ? local : 'claude'
}

/**
 * Pasta de trabalho fixa: o Claude Code guarda as sessões por pasta, e o --resume precisa da
 * mesma. Fica fora do projeto para não carregar CLAUDE.md, hooks nem arquivos do repositório.
 */
export function assistantWorkdir() {
	const dir = join(tmpdir(), 'ohara-bank-assistant')
	mkdirSync(dir, { recursive: true })
	return dir
}

/** Argumentos de um turno; a pergunta vai pelo stdin */
export function claudeArgs(options: {
	sessionId: string
	resume: boolean
	mcpUrl: string
	token: string
}) {
	const mcpConfig = JSON.stringify({
		mcpServers: {
			ohara: {
				type: 'http',
				url: options.mcpUrl,
				headers: { Authorization: `Bearer ${options.token}` },
			},
		},
	})
	const args = [
		'-p',
		'--output-format',
		'stream-json',
		'--verbose',
		'--include-partial-messages',
		// Isolado: sem as configurações, hooks, plugins e ferramentas do Claude Code do usuário
		'--setting-sources',
		'',
		'--tools',
		'',
		'--strict-mcp-config',
		'--mcp-config',
		mcpConfig,
		'--allowedTools',
		'mcp__ohara',
		'--permission-prompts',
		'none',
		'--system-prompt',
		SYSTEM_PROMPT,
		...(options.resume ? ['--resume', options.sessionId] : ['--session-id', options.sessionId]),
	]
	if (process.env.ASSISTANT_MODEL) args.push('--model', process.env.ASSISTANT_MODEL)
	return args
}
