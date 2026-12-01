import { listChiralaCompleted } from './api.js'
import { normalizeConsumerNumber } from './chirala-lookup.js'

const LOCAL_KEY = 'ss_chirala_completed_local'
const CACHE_KEY = 'ss_chirala_completed_sheet'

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

/** Optimistic / offline fallback IDs from this browser. */
export function rememberLocalCompleted(customerNumber) {
  const key = normalizeConsumerNumber(customerNumber)
  if (!key) return
  const set = readSet(LOCAL_KEY)
  set.add(key)
  writeSet(LOCAL_KEY, set)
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
 */
export async function loadCompletedConsumerNumbers() {
  const local = getLocalCompletedSet()
  let fromSheet = new Set()
  let sheetOk = false

  try {
    const list = await listChiralaCompleted()
    fromSheet = new Set(list.map(normalizeConsumerNumber).filter(Boolean))
    writeSet(CACHE_KEY, fromSheet)
    sheetOk = true
  } catch {
    // Fallback: last successful sheet cache + local optimistic IDs
    fromSheet = getCachedSheetCompletedSet()
  }

  const merged = new Set([...fromSheet, ...local])
  return { completed: merged, sheetOk, fromSheet }
}
