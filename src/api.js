import { APPS_SCRIPT_URL } from './config.js'

function assertConfigured() {
  if (!APPS_SCRIPT_URL || APPS_SCRIPT_URL.includes('PASTE_APPS_SCRIPT')) {
    throw new Error(
      'Set APPS_SCRIPT_URL in src/config.js to your deployed Apps Script web app URL.',
    )
  }
}

async function parseJsonResponse(res) {
  const text = await res.text()
  let data
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('Unexpected response from Apps Script. Redeploy the web app and check the URL.')
  }
  if (!data.ok) {
    throw new Error(data.error || 'Request failed.')
  }
  return data
}

/** List expenses. Passphrase required; Apps Script is the real gate. */
export async function listExpenses(passphrase) {
  assertConfigured()
  const url = new URL(APPS_SCRIPT_URL)
  url.searchParams.set('action', 'list')
  url.searchParams.set('pass', passphrase)

  const res = await fetch(url.toString(), { method: 'GET' })
  const data = await parseJsonResponse(res)
  return data.rows || []
}

/** Create expense with base64 receipt. */
export async function createExpense(passphrase, payload) {
  assertConfigured()
  const res = await fetch(APPS_SCRIPT_URL, {
    method: 'POST',
    // text/plain avoids a CORS preflight against Apps Script web apps
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      pass: passphrase,
      ...payload,
    }),
  })
  return parseJsonResponse(res)
}

/**
 * Public: completed Chirala registrations (consumer numbers + optional lat/lng).
 * Requires Apps Script deploy with action=chiralaCompleted.
 * @returns {Promise<{ consumerNumbers: string[], registrations: Array<{ customerNumber: string, lat: string, lng: string, location: string }> }>}
 */
export async function listChiralaCompleted() {
  assertConfigured()
  const url = new URL(APPS_SCRIPT_URL)
  url.searchParams.set('action', 'chiralaCompleted')

  const res = await fetch(url.toString(), { method: 'GET' })
  const data = await parseJsonResponse(res)
  const consumerNumbers = (
    Array.isArray(data.consumerNumbers) ? data.consumerNumbers : []
  )
    .map((n) => String(n || '').trim())
    .filter(Boolean)

  const registrations = (
    Array.isArray(data.registrations) ? data.registrations : []
  )
    .map((row) => ({
      customerNumber: String(row?.customerNumber || '').trim(),
      lat: String(row?.lat || '').trim(),
      lng: String(row?.lng || '').trim(),
      location: String(row?.location || '').trim(),
    }))
    .filter((row) => row.customerNumber)

  // Older deploys only returned consumerNumbers — synthesize empty coords.
  if (registrations.length === 0 && consumerNumbers.length > 0) {
    for (const customerNumber of consumerNumbers) {
      registrations.push({
        customerNumber,
        lat: '',
        lng: '',
        location: '',
      })
    }
  }

  return { consumerNumbers, registrations }
}

/** Public: append a Chirala registration row (no passphrase). */
export async function submitChiralaRegistration(payload) {
  assertConfigured()
  const res = await fetch(APPS_SCRIPT_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action: 'chiralaRegister',
      ...payload,
    }),
  })
  return parseJsonResponse(res)
}
