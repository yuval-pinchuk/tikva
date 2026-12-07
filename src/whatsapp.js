const makeWASocket = require('@whiskeysockets/baileys').default
const {
  DisconnectReason,
  Browsers,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  isJidGroup,
  normalizeMessageContent
} = require('@whiskeysockets/baileys')
const { Boom } = require('@hapi/boom')
const pino = require('pino')
const QRCode = require('qrcode')
const { useMongoAuthState, clearAuthState } = require('./authState')
const { handleMessage } = require('./commands')

const logger = pino({ level: 'silent' })

let sock = null
let latestQr = null
let connected = false
let cachedWaVersion = null
let cachedWaVersionAt = 0
let resolvedGroupJid = process.env.GROUP_JID || null
let resetInFlight = false
const sentByBot = new Set()
const groupMetaCache = new Map()
const GROUP_CACHE_TTL_MS = 5 * 60 * 1000

function getAllowedNumbers() {
  return new Set(
    String(process.env.ALLOWED_NUMBERS || '')
      .split(',')
      .map((n) => n.replace(/\D/g, ''))
      .filter(Boolean)
  )
}

function digitsFromJid(jid) {
  if (!jid) return ''
  return String(jid).split('@')[0].split(':')[0].replace(/\D/g, '')
}

function extractText(message) {
  if (!message) return null
  
  const normalized = normalizeMessageContent(message)
  if (!normalized) return null
  
  return (
    normalized.conversation ||
    normalized.extendedTextMessage?.text ||
    normalized.imageMessage?.caption ||
    normalized.videoMessage?.caption ||
    normalized.ephemeralMessage?.message?.conversation ||
    normalized.ephemeralMessage?.message?.extendedTextMessage?.text ||
    normalized.ephemeralMessage?.message?.imageMessage?.caption ||
    normalized.ephemeralMessage?.message?.videoMessage?.caption ||
    normalized.viewOnceMessage?.message?.conversation ||
    normalized.viewOnceMessage?.message?.imageMessage?.caption ||
    normalized.viewOnceMessage?.message?.videoMessage?.caption ||
    normalized.viewOnceMessageV2?.message?.conversation ||
    normalized.viewOnceMessageV2?.message?.imageMessage?.caption ||
    normalized.viewOnceMessageV2?.message?.videoMessage?.caption ||
    null
  )
}

function getConnectionStatus() {
  return {
    connected,
    hasQr: Boolean(latestQr),
    groupJid: resolvedGroupJid
  }
}

async function getQrPng() {
  if (!latestQr) return null
  return QRCode.toBuffer(latestQr, { type: 'png', width: 320, margin: 2 })
}

async function endSocketQuietly() {
  if (!sock) return
  try {
    sock.ev.removeAllListeners()
    sock.end(undefined)
  } catch {
    // ignore teardown errors
  }
  sock = null
}

async function resetSession() {
  if (resetInFlight) {
    return { ok: false, message: 'Reset already in progress' }
  }

  resetInFlight = true
  try {
    connected = false
    latestQr = null
    await endSocketQuietly()
    await clearAuthState()
    await startWhatsApp()
    console.log('Session reset — open /qr to scan')
    return { ok: true, message: 'Session cleared. Open /qr to scan.' }
  } catch (err) {
    console.error('Session reset failed:', err)
    try {
      await startWhatsApp()
    } catch (restartErr) {
      console.error('Failed to restart WhatsApp after reset error:', restartErr)
    }
    throw err
  } finally {
    resetInFlight = false
  }
}

async function sendReply(jid, text) {
  if (!sock || !text) return
  const result = await sock.sendMessage(jid, { text })
  if (result?.key?.id) {
    sentByBot.add(result.key.id)
    setTimeout(() => sentByBot.delete(result.key.id), 60_000)
  }
}

async function matchesTargetGroup(jid) {
  if (!isJidGroup(jid)) return false

  if (resolvedGroupJid && jid === resolvedGroupJid) return true

  const configuredJid = process.env.GROUP_JID
  if (configuredJid) {
    return jid === configuredJid
  }

  const groupName = (process.env.GROUP_NAME || 'קניות').trim()
  const cached = groupMetaCache.get(jid)
  let meta = cached?.meta
  
  if (!meta || !cached.fetchedAt || Date.now() - cached.fetchedAt > GROUP_CACHE_TTL_MS) {
    try {
      meta = await sock.groupMetadata(jid)
      groupMetaCache.set(jid, { meta, fetchedAt: Date.now() })
    } catch (err) {
      console.warn('Failed to fetch group metadata', jid, err.message)
      if (meta) {
        console.warn('Using stale cached metadata for', jid)
      } else {
        return false
      }
    }
  }

  if (meta?.subject?.trim() === groupName) {
    resolvedGroupJid = jid
    console.log(`Resolved grocery group JID: ${jid} (subject="${meta.subject}")`)
    return true
  }

  return false
}

function numberMatchesAllowlist(digits, allowed) {
  if (!digits) return false
  if (allowed.has(digits)) return true
  // Israel local 0XXXXXXXXX vs 972XXXXXXXXX
  if (digits.startsWith('0') && allowed.has(`972${digits.slice(1)}`)) return true
  if (digits.startsWith('972') && allowed.has(`0${digits.slice(3)}`)) return true
  return false
}

function senderCandidates(msg) {
  // Prefer PN JIDs (participantAlt) over LID JIDs when WhatsApp uses linked IDs
  const candidates = [
    msg.key.participantAlt,
    msg.key.remoteJidAlt,
    msg.key.participant,
    msg.participant,
    msg.key.fromMe ? sock?.user?.id : null,
    msg.key.fromMe ? sock?.user?.lid : null
  ].filter(Boolean)
  
  const phoneNumberJids = candidates.filter(c => !String(c).includes(':lid'))
  if (phoneNumberJids.length > 0) {
    return phoneNumberJids
  }
  
  return candidates
}

function isAllowedSender(msg) {
  const allowed = getAllowedNumbers()
  if (!allowed.size) {
    console.warn('ALLOWED_NUMBERS is empty — allowing all senders in the grocery group')
    return true
  }

  for (const candidate of senderCandidates(msg)) {
    if (numberMatchesAllowlist(digitsFromJid(candidate), allowed)) return true
  }

  return false
}

function resolveSenderId(msg) {
  for (const candidate of senderCandidates(msg)) {
    const digits = digitsFromJid(candidate)
    if (digits) return digits
  }
  return 'unknown'
}

async function handleIncoming(msg) {
  const jid = msg.key.remoteJid
  if (!jid || msg.key.remoteJid === 'status@broadcast') return
  if (msg.key.id && sentByBot.has(msg.key.id)) return

  const isGroup = await matchesTargetGroup(jid)
  if (!isGroup) return

  if (!isAllowedSender(msg)) {
    console.log('Ignored message from non-allowlisted sender', msg.key.participant || msg.key.remoteJid)
    return
  }

  const text = extractText(msg.message)
  if (!text) return

  const sender = resolveSenderId(msg)

  try {
    const reply = await handleMessage(sender, text)
    if (reply) {
      await sendReply(jid, reply)
    }
  } catch (err) {
    console.error('Command handling failed', err)
    try {
      await sendReply(jid, 'אירעה שגיאה. נסו שוב.')
    } catch (replyErr) {
      console.error('Failed to send error reply:', replyErr)
    }
  }
}

async function resolveWaVersion() {
  const freshForMs = 10 * 60 * 1000
  if (cachedWaVersion && Date.now() - cachedWaVersionAt < freshForMs) {
    return cachedWaVersion
  }

  // fetchLatestBaileysVersion() reads a GitHub constant that lags behind
  // WhatsApp. A stale revision is rejected with 405 before any QR is sent.
  // fetchLatestWaWebVersion() does not throw on failure: isLatest is false
  // and version falls back to that same stale constant.
  const live = await fetchLatestWaWebVersion({ signal: AbortSignal.timeout(8000) })
  if (live.isLatest) {
    cachedWaVersion = live.version
    cachedWaVersionAt = Date.now()
    console.log('Using live WhatsApp Web version', live.version.join('.'))
    return live.version
  }

  console.warn(
    'Live WhatsApp Web version unavailable; falling back to Baileys version',
    live.error?.message || live.error || ''
  )
  const bundled = await fetchLatestBaileysVersion()
  console.log('Using Baileys version', bundled.version.join('.'))
  return bundled.version
}

async function startWhatsApp() {
  const { state, saveCreds } = await useMongoAuthState()
  const version = await resolveWaVersion()

  sock = makeWASocket({
    version,
    auth: state,
    logger,
    printQRInTerminal: false,
    browser: Browsers.ubuntu('Tikva Grocery'),
    markOnlineOnConnect: false,
    syncFullHistory: false,
    getMessage: async () => undefined
  })

  sock.ev.on('creds.update', saveCreds)

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update

    if (qr) {
      latestQr = qr
      connected = false
      console.log('QR updated — open /qr to scan with Linked Devices')
    }

    if (connection === 'open') {
      latestQr = null
      connected = true
      console.log('WhatsApp connected')
    }

    if (connection === 'close') {
      connected = false
      const statusCode = new Boom(lastDisconnect?.error)?.output?.statusCode
      const loggedOut = statusCode === DisconnectReason.loggedOut
      console.log('WhatsApp disconnected', { statusCode, loggedOut })
      if (statusCode === 405) {
        cachedWaVersion = null
        console.error(
          'WhatsApp rejected this client (405) before a QR could be issued. The advertised Web version is too old.'
        )
      }

      if (resetInFlight) {
        return
      }

      if (!loggedOut) {
        console.log('Reconnecting in 2s...')
        setTimeout(async () => {
          try {
            await endSocketQuietly()
            await startWhatsApp()
          } catch (err) {
            console.error('Reconnect failed', err)
          }
        }, 2000)
      } else {
        latestQr = null
        console.log('Logged out — clearing auth and starting fresh QR flow')
        setTimeout(async () => {
          try {
            await resetSession()
          } catch (err) {
            console.error('Logout reset failed', err)
          }
        }, 500)
      }
    }
  })

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify' && type !== 'append') return
    for (const msg of messages) {
      await handleIncoming(msg)
    }
  })

  return sock
}

module.exports = {
  startWhatsApp,
  getConnectionStatus,
  getQrPng,
  resetSession
}
