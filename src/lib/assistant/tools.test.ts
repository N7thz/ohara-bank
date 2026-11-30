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
		const input = tool?.schema.parse({ goalId: 'g1', goalName: 'Viagem', amount: 250 })
		expect(tool?.summary?.(input)).toBe('Guardar R$ 250,00 na meta "Viagem"')
	})

	test('entrada inválida é recusada antes de rodar', () => {
		const tool = getAssistantTool('set_bill_status')
		expect(tool?.schema.safeParse({ debtId: 'd1', debtName: 'Luz', status: 'PAGO' }).success).toBe(
			false,
		)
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
