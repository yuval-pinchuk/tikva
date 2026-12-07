const { test, describe } = require('node:test')
const assert = require('assert')

describe('Identity resolution (LID vs phone number)', () => {
  function digitsFromJid(jid) {
    if (!jid) return ''
    return String(jid).split('@')[0].split(':')[0].replace(/\D/g, '')
  }

  function senderCandidates(msg) {
    const candidates = [
      msg.key.participantAlt,
      msg.key.remoteJidAlt,
      msg.key.participant,
      msg.participant,
    ].filter(Boolean)
    
    const phoneNumberJids = candidates.filter(c => !String(c).includes(':lid'))
    if (phoneNumberJids.length > 0) {
      return phoneNumberJids
    }
    
    return candidates
  }

  function resolveSenderId(msg) {
    for (const candidate of senderCandidates(msg)) {
      const digits = digitsFromJid(candidate)
      if (digits) return digits
    }
    return 'unknown'
  }

  describe('digitsFromJid', () => {
    test('should extract digits from phone number JID', () => {
      assert.strictEqual(digitsFromJid('972501234567@s.whatsapp.net'), '972501234567')
    })

    test('should extract digits from LID JID', () => {
      assert.strictEqual(digitsFromJid('0:lid:972501234567@s.whatsapp.net'), '0')
      assert.strictEqual(digitsFromJid('1:lid:something@s.whatsapp.net'), '1')
    })

    test('should handle empty/null', () => {
      assert.strictEqual(digitsFromJid(null), '')
      assert.strictEqual(digitsFromJid(''), '')
    })
  })

  describe('senderCandidates - prefer phone numbers over LID', () => {
    test('should prefer participantAlt (phone number) over participant (LID)', () => {
      const msg = {
        key: {
          participantAlt: '972501234567@s.whatsapp.net',
          participant: '0:lid:something@s.whatsapp.net'
        }
      }
      const candidates = senderCandidates(msg)
      assert.strictEqual(candidates[0], '972501234567@s.whatsapp.net')
      assert.ok(!candidates.some(c => c.includes(':lid')))
    })

    test('should return LID if no phone number available', () => {
      const msg = {
        key: {
          participant: '0:lid:something@s.whatsapp.net'
        }
      }
      const candidates = senderCandidates(msg)
      assert.strictEqual(candidates[0], '0:lid:something@s.whatsapp.net')
    })

    test('should handle multiple phone numbers', () => {
      const msg = {
        key: {
          participantAlt: '972501234567@s.whatsapp.net',
          remoteJidAlt: '972509876543@s.whatsapp.net',
          participant: '0:lid:something@s.whatsapp.net'
        }
      }
      const candidates = senderCandidates(msg)
      assert.ok(candidates.length >= 2)
      assert.ok(!candidates.some(c => c.includes(':lid')))
    })
  })

  describe('resolveSenderId', () => {
    test('should resolve phone number ID', () => {
      const msg = {
        key: {
          participantAlt: '972501234567@s.whatsapp.net'
        }
      }
      assert.strictEqual(resolveSenderId(msg), '972501234567')
    })

    test('should not resolve LID when phone number is available', () => {
      const msg = {
        key: {
          participantAlt: '972501234567@s.whatsapp.net',
          participant: '0:lid:something@s.whatsapp.net'
        }
      }
      assert.strictEqual(resolveSenderId(msg), '972501234567')
      assert.notStrictEqual(resolveSenderId(msg), '0')
    })

    test('should return unknown if no valid ID', () => {
      const msg = { key: {} }
      assert.strictEqual(resolveSenderId(msg), 'unknown')
    })
  })
})
