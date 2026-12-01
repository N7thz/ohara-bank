import { describe, expect, test } from 'bun:test'
import { claimConversation, releaseConversation } from './bridge'

describe('trava por conversa', () => {
	test('só uma resposta por vez na mesma conversa', () => {
		expect(claimConversation('c1')).toBe(true)
		expect(claimConversation('c1')).toBe(false)
		releaseConversation('c1')
	})

	test('libera de novo depois de terminar', () => {
		expect(claimConversation('c1')).toBe(true)
		releaseConversation('c1')
		expect(claimConversation('c1')).toBe(true)
		releaseConversation('c1')
	})

	test('conversas diferentes não se afetam', () => {
		expect(claimConversation('c1')).toBe(true)
		expect(claimConversation('c2')).toBe(true)
		releaseConversation('c1')
		releaseConversation('c2')
	})
})
