import { listChiralaCompleted } from './api.js'
import { normalizeConsumerNumber } from './chirala-lookup.js'
import seededCompleted from './data/chirala-seeded-completed.json'

/** Manually seeded Completed consumer numbers (merged with Sheet + local). */
const SEEDED_COMPLETED = new Set(
  (Array.isArray(seededCompleted?.consumerNumbers)
    ? seededCompleted.consumerNumbers
    : []
  )
    .map(normalizeConsumerNumber)
    .filter(Boolean),
)

const LOCAL_KEY = 'ss_chirala_completed_local'
const CACHE_KEY = 'ss_chirala_completed_sheet'
const LOCAL_LOC_KEY = 'ss_chirala_completed_local_loc'
const CACHE_LOC_KEY = 'ss_chirala_completed_sheet_loc'

function readSet(storageKey) {
  try {
    const raw = localStorage.getItem(storageKey)
    if (!raw) return new Set()
    const arr = JSON.parse(raw)
    if (!Array.isArray(arr)) return new Set()
    return new Set(arr.map(normalizeConsumerNumber).filter(Boolean))
  } catch {
    return new Set()
  }
}

function writeSet(storageKey, set) {
  try {
    localStorage.setItem(storageKey, JSON.stringify([...set]))
  } catch {
    // ignore quota / private mode
  }
}

/** @returns {Record<string, { lat: string, lng: string, location: string }>} */
function readLocMap(storageKey) {
  try {
    const raw = localStorage.getItem(storageKey)
    if (!raw) return {}
    const obj = JSON.parse(raw)
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {}
    /** @type {Record<string, { lat: string, lng: string, location: string }>} */
    const out = {}
    for (const [k, v] of Object.entries(obj)) {
      const key = normalizeConsumerNumber(k)
      if (!key || !v || typeof v !== 'object') continue
      out[key] = {
        lat: String(v.lat || '').trim(),
        lng: String(v.lng || '').trim(),
        location: String(v.location || '').trim(),
      }
    }
    return out
  } catch {
    return {}
  }
}

function writeLocMap(storageKey, map) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(map))
  } catch {
    // ignore
  }
}

/**
 * Optimistic / offline fallback IDs from this browser.
 * @param {string} customerNumber
 * @param {{ lat?: string, lng?: string, location?: string } | null} [coords]
 */
export function rememberLocalCompleted(customerNumber, coords = null) {
  const key = normalizeConsumerNumber(customerNumber)
  if (!key) return
  const set = readSet(LOCAL_KEY)
  set.add(key)
  writeSet(LOCAL_KEY, set)

  if (coords && (coords.lat || coords.lng || coords.location)) {
    const map = readLocMap(LOCAL_LOC_KEY)
    map[key] = {
      lat: String(coords.lat || '').trim(),
      lng: String(coords.lng || '').trim(),
      location: String(coords.location || '').trim(),
    }
    writeLocMap(LOCAL_LOC_KEY, map)
  }
}

export function getLocalCompletedSet() {
  return readSet(LOCAL_KEY)
}

export function getCachedSheetCompletedSet() {
  return readSet(CACHE_KEY)
}

/**
 * Load completed consumer numbers from Apps Script Sheet list,
 * merge with any local optimistic IDs, and refresh the sheet cache.
 * Also returns a location map keyed by consumer number when available.
 */
export async function loadCompletedConsumerNumbers() {
  const local = getLocalCompletedSet()
  const localLoc = readLocMap(LOCAL_LOC_KEY)
  let fromSheet = new Set()
  /** @type {Record<string, { lat: string, lng: string, location: string }>} */
  let sheetLoc = {}
  let sheetOk = false

  try {
    const data = await listChiralaCompleted()
    fromSheet = new Set(
      data.consumerNumbers.map(normalizeConsumerNumber).filter(Boolean),
    )
    writeSet(CACHE_KEY, fromSheet)

    sheetLoc = {}
    for (const row of data.registrations) {
      const key = normalizeConsumerNumber(row.customerNumber)
      if (!key) continue
      sheetLoc[key] = {
        lat: row.lat,
        lng: row.lng,
        location: row.location,
      }
    }
    writeLocMap(CACHE_LOC_KEY, sheetLoc)
    sheetOk = true
  } catch {
    // Fallback: last successful sheet cache + local optimistic IDs
    fromSheet = getCachedSheetCompletedSet()
    sheetLoc = readLocMap(CACHE_LOC_KEY)
  }

  const merged = new Set([...fromSheet, ...local, ...SEEDED_COMPLETED])
  /** @type {Record<string, { lat: string, lng: string, location: string }>} */
  const locations = { ...sheetLoc }
  for (const [key, coords] of Object.entries(localLoc)) {
    // Prefer sheet coords when present; otherwise keep local optimistic coords.
    if (!locations[key] || (!locations[key].lat && !locations[key].lng)) {
      locations[key] = coords
    }
  }

  return { completed: merged, locations, sheetOk, fromSheet, seeded: SEEDED_COMPLETED }
}
