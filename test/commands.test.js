const { test, describe } = require('node:test')
const assert = require('assert')
const { splitItems, formatList } = require('../src/commands')
const { normalizeItem } = require('../src/grocery')

describe('Command parsing', () => {
  describe('splitItems', () => {
    test('should split comma-separated items', () => {
      const result = splitItems('חלב, לחם, ביצים')
      assert.deepStrictEqual(result, ['חלב', 'לחם', 'ביצים'])
    })

    test('should split newline-separated items', () => {
      const result = splitItems('חלב\nלחם\nביצים')
      assert.deepStrictEqual(result, ['חלב', 'לחם', 'ביצים'])
    })

    test('should handle mixed separators', () => {
      const result = splitItems('חלב, לחם\nביצים|גבינה')
      assert.deepStrictEqual(result, ['חלב', 'לחם', 'ביצים', 'גבינה'])
    })

    test('should normalize whitespace', () => {
      const result = splitItems('  חלב  ,  לחם  ')
      assert.deepStrictEqual(result, ['חלב', 'לחם'])
    })

    test('should filter empty items', () => {
      const result = splitItems('חלב,,לחם,,,ביצים')
      assert.deepStrictEqual(result, ['חלב', 'לחם', 'ביצים'])
    })

    test('should handle bidi control characters', () => {
      const result = splitItems('\u200Eחלב\u200F, \u202Aלחם\u202C')
      assert.deepStrictEqual(result, ['חלב', 'לחם'])
    })

    test('should handle punctuation after items', () => {
      const result = splitItems('חלב., לחם!')
      assert.deepStrictEqual(result, ['חלב.', 'לחם!'])
    })
  })

  describe('normalizeItem', () => {
    test('should normalize whitespace', () => {
      assert.strictEqual(normalizeItem('  חלב  '), 'חלב')
      assert.strictEqual(normalizeItem('חלב   טרי'), 'חלב טרי')
    })

    test('should handle empty strings', () => {
      assert.strictEqual(normalizeItem(''), '')
      assert.strictEqual(normalizeItem('   '), '')
    })

    test('should preserve Hebrew text', () => {
      assert.strictEqual(normalizeItem('חלב'), 'חלב')
      assert.strictEqual(normalizeItem('לחם מלא'), 'לחם מלא')
    })
  })

  describe('formatList', () => {
    test('should format empty list', () => {
      const result = formatList([])
      assert.strictEqual(result, 'הרשימה ריקה.')
    })

    test('should format single item', () => {
      const result = formatList(['חלב'])
      assert.strictEqual(result, 'רשימת קניות:\n1. חלב')
    })

    test('should format multiple items', () => {
      const result = formatList(['חלב', 'לחם', 'ביצים'])
      assert.strictEqual(result, 'רשימת קניות:\n1. חלב\n2. לחם\n3. ביצים')
    })
  })
})
