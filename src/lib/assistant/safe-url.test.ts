import { describe, expect, test } from 'bun:test'
import { safeAssistantUrl } from './safe-url'

describe('safeAssistantUrl', () => {
	test('mantém caminho interno', () => {
		expect(safeAssistantUrl('/dashboard/finance')).toBe('/dashboard/finance')
	})
	test('bloqueia https externo', () => {
		expect(safeAssistantUrl('https://exemplo.com/?d=1')).toBe('')
	})
	test('bloqueia protocolo relativo', () => {
		expect(safeAssistantUrl('//exemplo.com/x')).toBe('')
	})
	test('bloqueia javascript:', () => {
		expect(safeAssistantUrl('javascript:alert(1)')).toBe('')
	})
	test('bloqueia data:', () => {
		expect(safeAssistantUrl('data:image/png;base64,AAA')).toBe('')
	})
})
