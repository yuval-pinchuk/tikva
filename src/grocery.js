const { getDb } = require('./db')

const LIST_ID = 'global'
const MAX_ITEM_LENGTH = 100
const MAX_LIST_SIZE = 200

function collection() {
  return getDb().collection('grocery')
}

async function getItems() {
  const doc = await collection().findOne({ _id: LIST_ID })
  return doc?.items || []
}

async function addItems(rawItems) {
  const items = [...new Set(rawItems.map(normalizeItem).filter(Boolean))]
  if (!items.length) {
    return { added: [], items: await getItems(), errors: [] }
  }

  const errors = []
  const validItems = []
  
  for (const item of items) {
    if (item.length > MAX_ITEM_LENGTH) {
      errors.push(`"${item.slice(0, 30)}..." is too long (max ${MAX_ITEM_LENGTH} chars)`)
    } else {
      validItems.push(item)
    }
  }

  if (!validItems.length) {
    return { added: [], items: await getItems(), errors }
  }

  const existing = await getItems()
  
  if (existing.length >= MAX_LIST_SIZE) {
    errors.push(`List is full (max ${MAX_LIST_SIZE} items)`)
    return { added: [], items: existing, errors }
  }

  const existingSet = new Set(existing.map((i) => i.toLowerCase()))
  let added = validItems.filter((item) => !existingSet.has(item.toLowerCase()))
  
  const spaceLeft = MAX_LIST_SIZE - existing.length
  if (added.length > spaceLeft) {
    const truncated = added.slice(spaceLeft)
    added = added.slice(0, spaceLeft)
    errors.push(`Only ${spaceLeft} slots left, couldn't add: ${truncated.join(', ')}`)
  }

  if (added.length) {
    await collection().updateOne(
      { _id: LIST_ID },
      { $addToSet: { items: { $each: added } } },
      { upsert: true }
    )
  }

  return { added, items: await getItems(), errors }
}

async function removeExact(item) {
  const needle = normalizeItem(item)
  if (!needle) return false

  const current = await getItems()
  const match = current.find((i) => i.toLowerCase() === needle.toLowerCase())
  if (!match) return false

  await collection().updateOne({ _id: LIST_ID }, { $pull: { items: match } })
  return match
}

async function removeItem(item) {
  return removeExact(item)
}

function normalizeItem(value) {
  return String(value || '')
    .replace(/[\u200E\u200F\u202A-\u202E]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

module.exports = {
  getItems,
  addItems,
  removeExact,
  removeItem,
  normalizeItem
}
