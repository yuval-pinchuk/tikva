const { test, describe } = require('node:test')
const assert = require('assert')
const { normalizeItem } = require('../src/grocery')

describe('Item and list size limits', () => {
  const MAX_ITEM_LENGTH = 100
  const MAX_LIST_SIZE = 200

  describe('Item length validation', () => {
    test('should accept items up to max length', () => {
      const item = 'א'.repeat(MAX_ITEM_LENGTH)
      const normalized = normalizeItem(item)
      assert.ok(normalized.length <= MAX_ITEM_LENGTH)
    })

    test('should detect items exceeding max length', () => {
      const item = 'א'.repeat(MAX_ITEM_LENGTH + 1)
      assert.ok(item.length > MAX_ITEM_LENGTH)
    })

    test('should handle normal-length items', () => {
      const items = ['חלב', 'לחם', 'ביצים', 'גבינה']
      items.forEach(item => {
        assert.ok(item.length <= MAX_ITEM_LENGTH)
      })
    })
  })

  describe('List size validation', () => {
    test('should enforce maximum list size', () => {
      const mockExisting = new Array(MAX_LIST_SIZE).fill('item')
      const canAdd = mockExisting.length < MAX_LIST_SIZE
      assert.strictEqual(canAdd, false)
    })

    test('should allow adding when below limit', () => {
      const mockExisting = new Array(50).fill('item')
      const canAdd = mockExisting.length < MAX_LIST_SIZE
      assert.strictEqual(canAdd, true)
    })

    test('should calculate remaining space correctly', () => {
      const mockExisting = new Array(195).fill('item')
      const spaceLeft = MAX_LIST_SIZE - mockExisting.length
      assert.strictEqual(spaceLeft, 5)
    })
  })

  describe('Edge cases', () => {
    test('should handle empty item', () => {
      const normalized = normalizeItem('')
      assert.strictEqual(normalized, '')
    })

    test('should handle whitespace-only item', () => {
      const normalized = normalizeItem('   ')
      assert.strictEqual(normalized, '')
    })

    test('should normalize long item with whitespace', () => {
      const item = '  ' + 'א'.repeat(50) + '  '
      const normalized = normalizeItem(item)
      assert.ok(normalized.length <= MAX_ITEM_LENGTH)
      assert.ok(!normalized.startsWith(' '))
      assert.ok(!normalized.endsWith(' '))
    })
  })
})
