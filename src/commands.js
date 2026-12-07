const grocery = require('./grocery')
const { findClosest } = require('./fuzzy')
const pending = require('./pending')

function splitItems(text) {
  return String(text || '')
    .split(/[,|\n|\r]+/)
    .map((part) => grocery.normalizeItem(part))
    .filter(Boolean)
}

function formatList(items) {
  if (!items.length) {
    return 'הרשימה ריקה.'
  }
  return `רשימת קניות:\n${items.map((item, i) => `${i + 1}. ${item}`).join('\n')}`
}

function suggestionText(query, suggestion) {
  return `לא מצאתי "${query}". התכוונת ל"${suggestion}"? כן/לא`
}

function normalizeCommand(text) {
  return String(text || '')
    .replace(/[\u200E\u200F\u202A-\u202E]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function isYesResponse(text) {
  const normalized = normalizeCommand(text).replace(/[.,!?\u05F4\u05F3]/g, '')
  return normalized === 'כן' || normalized === '✅' || normalized === 'yes'
}

function isNoResponse(text) {
  const normalized = normalizeCommand(text).replace(/[.,!?\u05F4\u05F3]/g, '')
  return normalized === 'לא' || normalized === '❌' || normalized === 'no'
}

async function handleMessage(sender, text) {
  const trimmed = normalizeCommand(text)
  if (!trimmed) return null

  const pendingCurrent = await pending.peekCurrent(sender)

  if (pendingCurrent && (isYesResponse(trimmed) || isNoResponse(trimmed))) {
    return handleConfirmation(sender, isYesResponse(trimmed))
  }

  if (trimmed === '?') {
    await pending.clearPending(sender)
    const items = await grocery.getItems()
    return formatList(items)
  }

  if (trimmed === 'מחק' || trimmed.startsWith('מחק ') || trimmed.startsWith('מחק\n')) {
    const rest = trimmed === 'מחק' ? '' : trimmed.replace(/^מחק[\s\n\r]+/, '')
    const items = splitItems(rest)
    if (!items.length) {
      return 'כתוב מחק ואז פריטים, למשל: מחק חלב, לחם'
    }
    return handleDelete(sender, items)
  }

  await pending.clearPending(sender)
  const toAdd = splitItems(trimmed)
  if (!toAdd.length) return null

  const { added, items, errors } = await grocery.addItems(toAdd)
  const lines = []
  
  if (errors && errors.length) {
    lines.push(`⚠️ ${errors.join('. ')}`)
  }
  
  if (!added.length) {
    lines.push('כבר ברשימה.')
  } else {
    lines.push(`נוסף: ${added.join(', ')}`)
  }
  
  lines.push('')
  lines.push(formatList(items))
  
  return lines.join('\n')
}

async function handleConfirmation(sender, yes) {
  const popped = await pending.popCurrent(sender)
  if (!popped?.current) {
    return 'אין מחיקה ממתינה.'
  }

  const { current, next } = popped
  const lines = []

  if (yes) {
    const removed = await grocery.removeItem(current.suggestion)
    if (removed) {
      lines.push(`נמחק: ${removed}`)
    } else {
      lines.push(`לא הצלחתי למחוק את "${current.suggestion}" (אולי כבר נמחק).`)
    }
  } else {
    lines.push(`לא מוחק את "${current.suggestion}".`)
  }

  if (next) {
    lines.push(suggestionText(next.query, next.suggestion))
  } else {
    lines.push(formatList(await grocery.getItems()))
  }

  return lines.join('\n\n')
}

async function handleDelete(sender, queries) {
  await pending.clearPending(sender)

  const removed = []
  const notFound = []
  const suggestions = []
  const suggestedItems = new Set()

  for (const query of queries) {
    const exact = await grocery.removeExact(query)
    if (exact) {
      removed.push(exact)
      continue
    }

    const items = (await grocery.getItems()).filter((item) => !suggestedItems.has(item))
    const closest = findClosest(query, items)
    if (closest) {
      suggestions.push({ query, suggestion: closest.item })
      suggestedItems.add(closest.item)
    } else {
      notFound.push(query)
    }
  }

  const lines = []
  if (removed.length) {
    lines.push(`נמחק: ${removed.join(', ')}`)
  }
  if (notFound.length) {
    lines.push(`לא נמצא: ${notFound.join(', ')}`)
  }

  if (suggestions.length) {
    await pending.setPending(sender, suggestions)
    lines.push(suggestionText(suggestions[0].query, suggestions[0].suggestion))
  } else if (!removed.length && !notFound.length) {
    lines.push('לא צוינו פריטים למחיקה.')
  } else if (!suggestions.length) {
    lines.push(formatList(await grocery.getItems()))
  }

  return lines.join('\n\n')
}

module.exports = { handleMessage, splitItems, formatList }
