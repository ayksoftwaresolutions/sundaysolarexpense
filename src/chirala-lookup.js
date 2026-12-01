import chiralaData from './data/chirala-f-zone.json'

const ALL_ROWS = Array.isArray(chiralaData.rows) ? chiralaData.rows : []

/** Normalize customer / consumer numbers for lookup. */
export function normalizeConsumerNumber(value) {
  return String(value || '')
    .trim()
    .replace(/\s+/g, '')
}

const BY_CONSUMER = (() => {
  const map = new Map()
  for (const row of ALL_ROWS) {
    const key = normalizeConsumerNumber(row.consumerNumber)
    if (key) map.set(key, row)
  }
  return map
})()

export function lookupChiralaConsumer(customerNumber) {
  const key = normalizeConsumerNumber(customerNumber)
  if (!key) return null
  return BY_CONSUMER.get(key) || null
}

export { ALL_ROWS as CHIRALA_ROWS }
