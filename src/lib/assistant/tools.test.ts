import { describe, expect, test } from 'bun:test'
import { ASSISTANT_TOOLS, clampToolResult, getAssistantTool, mcpToolDefinitions } from './tools'

describe('ferramentas do assistente', () => {
	test('viram ferramentas MCP com schema de objeto, sem $schema', () => {
		const defs = mcpToolDefinitions()
		expect(defs).toHaveLength(Object.keys(ASSISTANT_TOOLS).length)
		for (const def of defs) {
			expect(def.inputSchema.type).toBe('object')
			expect(def.inputSchema).not.toHaveProperty('$schema')
			expect(def.name).toMatch(/^[a-z_]+$/)
		}
	})

	test('as de escrita avisam que pedem confirmação e têm resumo', () => {
		for (const [name, tool] of Object.entries(ASSISTANT_TOOLS)) {
			const def = mcpToolDefinitions().find((item) => item.name === name)
			if (tool.kind === 'write') {
				expect(def?.description).toContain('confirma')
				expect('summary' in tool).toBe(true)
			}
		}
	})

	test('resumo em português com valor formatado', () => {
		const tool = getAssistantTool('add_goal_contribution')
		const input = tool?.schema.parse({ goalId: 'g1', amount: 250 })
		expect(tool?.summary?.(input, { goal: 'Viagem' })).toBe('Guardar R$ 250,00 na meta "Viagem"')
	})

	test('resumo da dívida nova mostra o trecho que a identifica no extrato', () => {
		const tool = getAssistantTool('create_debt')
		const input = tool?.schema.parse({
			name: 'Luz',
			kind: 'FIXED',
			amount: 100,
			dueDay: 10,
			installments: null,
			startMonth: '2026-12',
			pattern: 'enel',
		})
		expect(tool?.summary?.(input, {})).toContain('"enel"')
	})

	test('resumo do aporte mostra a observação', () => {
		const tool = getAssistantTool('add_goal_contribution')
		const input = tool?.schema.parse({ goalId: 'g1', amount: 50, note: 'bônus' })
		expect(tool?.summary?.(input, { goal: 'Viagem' })).toContain('bônus')
	})

	test('set_transaction_tags não pede nomes e descarta os que vierem', () => {
		const tool = getAssistantTool('set_transaction_tags')
		expect(tool?.schema.safeParse({ transactionId: 't1', tagIds: [] }).success).toBe(true)
		const parsed = tool?.schema.parse({ transactionId: 't1', tagIds: [], tagNames: ['x'] })
		expect(parsed).not.toHaveProperty('tagNames')
	})

	test('toda ferramenta de escrita com ids tem names', () => {
		for (const tool of Object.values(ASSISTANT_TOOLS)) {
			if (tool.kind !== 'write') continue
			const keys = Object.keys((tool.schema as { shape: Record<string, unknown> }).shape)
			if (keys.some((key) => /Ids?$/.test(key))) expect('names' in tool).toBe(true)
		}
	})

	test('entrada inválida é recusada antes de rodar', () => {
		const tool = getAssistantTool('set_bill_status')
		expect(tool?.schema.safeParse({ debtId: 'd1', status: 'PAGO' }).success).toBe(false)
	})

	test('ferramenta desconhecida não existe', () => {
		expect(getAssistantTool('delete_everything')).toBeUndefined()
	})

	test('resultado grande é cortado com aviso', () => {
		const text = clampToolResult('x'.repeat(70_000))
		expect(text.length).toBeLessThan(61_000)
		expect(text).toContain('resultado cortado')
	})
})
