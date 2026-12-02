import { submitChiralaRegistration } from './api.js'
import {
  CHIRALA_ROWS,
  lookupChiralaConsumer,
  normalizeConsumerNumber,
} from './chirala-lookup.js'
import { rememberLocalCompleted } from './chirala-completed.js'

function todayISO() {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID()
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

function formatCoord(n) {
  const num = Number(n)
  if (!Number.isFinite(num)) return ''
  return num.toFixed(6)
}

function parseCoordPair(latRaw, lngRaw) {
  const lat = Number(String(latRaw || '').trim())
  const lng = Number(String(lngRaw || '').trim())
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null
  return { lat, lng }
}

function mapsUrlFor(lat, lng) {
  return `https://www.google.com/maps?q=${encodeURIComponent(`${lat},${lng}`)}`
}

/** Free client-side reverse geocode (BigDataCloud). Falls back to coords text. */
async function reverseGeocodeLabel(lat, lng) {
  const fallback = `${formatCoord(lat)}, ${formatCoord(lng)}`
  try {
    const url = new URL(
      'https://api.bigdatacloud.net/data/reverse-geocode-client',
    )
    url.searchParams.set('latitude', String(lat))
    url.searchParams.set('longitude', String(lng))
    url.searchParams.set('localityLanguage', 'en')
    const res = await fetch(url.toString())
    if (!res.ok) return fallback
    const data = await res.json()
    const parts = [
      data.locality || data.city || '',
      data.principalSubdivision || '',
      data.countryName || '',
    ]
      .map((p) => String(p || '').trim())
      .filter(Boolean)
    const label = parts.join(', ')
    return label || data.localityInfo?.informative?.[0]?.name || fallback
  } catch {
    return fallback
  }
}

function getPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Geolocation is not supported in this browser.'))
      return
    }
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      timeout: 20000,
      maximumAge: 60000,
    })
  })
}

const CONSUMER_OPTIONS = CHIRALA_ROWS.map((r) => ({
  value: normalizeConsumerNumber(r.consumerNumber),
  sno: r.sno,
  name: String(r.consumerName || ''),
  village: String(r.village || ''),
  section: String(r.section || ''),
  hay: [
    r.sno,
    r.consumerNumber,
    r.consumerName,
    r.village,
    r.section,
  ]
    .map((v) => String(v ?? '').toLowerCase())
    .join(' '),
}))
  .filter((o) => o.value)
  .sort((a, b) => Number(a.sno) - Number(b.sno) || a.value.localeCompare(b.value))

const MAX_SUGGESTIONS = 40

/**
 * Build Sheet payload from the selected F-zone record + form date/location.
 * Lookup fields stay complete even when no longer editable in the UI.
 */
function payloadFromSelection(customerNumber, formValues) {
  const match = lookupChiralaConsumer(customerNumber)
  if (!match) return null

  const village = String(match.village || '').trim()
  const section = String(match.section || '').trim()
  const addressParts = [village, section].filter(Boolean)

  return {
    id: uuid(),
    customerNumber: normalizeConsumerNumber(match.consumerNumber),
    slNo: String(match.sno ?? '').trim(),
    name: String(match.consumerName || '').trim(),
    // Not on F-zone JSON — keep Sheet columns, leave blank
    signeeName: '',
    aadhaar: '',
    caste: '',
    address: addressParts.join(' · '),
    mobile: '',
    location: String(formValues.location || '').trim(),
    lat: String(formValues.lat || '').trim(),
    lng: String(formValues.lng || '').trim(),
    date: String(formValues.date || '').trim(),
  }
}

/**
 * @param {{
 *   escapeHtml: (s: string) => string
 *   showToast: (message: string, kind?: string) => void
 * }} deps
 */
export function createChiralaFormController(deps) {
  const { escapeHtml, showToast } = deps
  /** @type {AbortController | null} */
  let renderAbort = null

  function renderInto(root) {
    if (!root) return

    renderAbort?.abort()
    renderAbort = new AbortController()
    const { signal } = renderAbort

    /** @type {{ value: string, name: string } | null} */
    let selected = null
    /** @type {string} */
    let locationLabel = ''

    root.innerHTML = `
      <section class="panel chirala-form-panel" aria-labelledby="chirala-form-heading">
        <h2 id="chirala-form-heading">Chirala registration</h2>
        <p class="hint">
          Public form (no passphrase). Search and pick a Customer Number — Name fills from the F-zone list. Location + date are captured here; other Sheet columns come from the selected record. Marks Completed on
          <a href="#/chirala">Chirala F-zone</a>.
        </p>

        <form id="chirala-reg-form" novalidate>
          <div class="form-grid">
            <div class="full customer-combobox" data-open="false">
              <label for="customer-number">
                Customer Number
                <input
                  type="search"
                  name="customerNumber"
                  id="customer-number"
                  required
                  autocomplete="off"
                  spellcheck="false"
                  placeholder="Type number or name to search…"
                  aria-autocomplete="list"
                  aria-controls="customer-suggestions"
                  aria-expanded="false"
                />
              </label>
              <ul
                class="customer-suggestions"
                id="customer-suggestions"
                role="listbox"
                hidden
              ></ul>
              <p class="customer-picker-note">${CONSUMER_OPTIONS.length} consumers — type to search, then pick one.</p>
            </div>

            <div class="full selected-name" id="selected-name-block" hidden>
              <span class="selected-name-label">Name</span>
              <p class="selected-name-value" id="selected-name-value"></p>
            </div>

            <div class="full location-block">
              <div class="location-head">
                <span class="location-label">Current location</span>
                <div class="location-actions">
                  <button type="button" class="btn-ghost" id="chirala-geo-btn">Use current location</button>
                  <button type="button" class="btn-ghost" id="chirala-maps-btn" disabled title="Needs lat and lng">Open in Maps</button>
                </div>
              </div>
              <p class="location-note">Use GPS or type lat/lng, then Open in Maps to verify the pin in a new tab.</p>
              <div class="location-coords">
                <label>
                  Lat
                  <input type="text" name="lat" inputmode="decimal" autocomplete="off" placeholder="—" />
                </label>
                <label>
                  Lng
                  <input type="text" name="lng" inputmode="decimal" autocomplete="off" placeholder="—" />
                </label>
              </div>
              <p class="lookup-hint" id="chirala-geo-hint" hidden></p>
            </div>

            <label>
              Date
              <input type="date" name="date" required value="${todayISO()}" />
            </label>
          </div>
          <p class="field-error" id="chirala-form-error" hidden></p>
          <div class="form-actions">
            <button class="btn-primary" type="submit" id="chirala-submit-btn">Submit registration</button>
          </div>
        </form>
      </section>
    `

    const form = root.querySelector('#chirala-reg-form')
    const customerInput = form.querySelector('#customer-number')
    const suggestions = root.querySelector('#customer-suggestions')
    const combo = root.querySelector('.customer-combobox')
    const nameBlock = root.querySelector('#selected-name-block')
    const nameValue = root.querySelector('#selected-name-value')
    const geoBtn = root.querySelector('#chirala-geo-btn')
    const mapsBtn = root.querySelector('#chirala-maps-btn')
    const geoHint = root.querySelector('#chirala-geo-hint')
    const latInput = form.querySelector('[name="lat"]')
    const lngInput = form.querySelector('[name="lng"]')

    function setExpanded(open) {
      if (!combo || !customerInput || !suggestions) return
      combo.dataset.open = open ? 'true' : 'false'
      customerInput.setAttribute('aria-expanded', open ? 'true' : 'false')
      suggestions.hidden = !open
    }

    function showSelected(opt) {
      selected = opt
        ? { value: opt.value, name: opt.name }
        : null
      if (nameBlock && nameValue) {
        if (selected) {
          nameValue.textContent = selected.name || '—'
          nameBlock.hidden = false
        } else {
          nameValue.textContent = ''
          nameBlock.hidden = true
        }
      }
    }

    function pickOption(opt) {
      if (!opt || !customerInput) return
      customerInput.value = opt.value
      showSelected(opt)
      setExpanded(false)
    }

    function clearSelectionIfMismatch() {
      const typed = normalizeConsumerNumber(customerInput?.value)
      if (!selected) return
      if (typed !== selected.value) {
        showSelected(null)
      }
    }

    function filteredRows(query) {
      const q = String(query || '').trim().toLowerCase()
      let rows = CONSUMER_OPTIONS
      if (q) {
        rows = CONSUMER_OPTIONS.filter(
          (o) => o.hay.includes(q) || o.value.includes(q),
        )
      }
      return rows.slice(0, MAX_SUGGESTIONS)
    }

    function renderSuggestions(query, { open } = { open: true }) {
      if (!suggestions) return
      const rows = filteredRows(query)
      if (rows.length === 0) {
        suggestions.innerHTML = `<li class="customer-suggestion is-empty" role="option" aria-disabled="true">No matches</li>`
      } else {
        suggestions.innerHTML = rows
          .map((o) => {
            const label = `${o.value} — ${o.name}`
            const active =
              selected && selected.value === o.value ? ' is-active' : ''
            return `<li class="customer-suggestion${active}" role="option" data-value="${escapeHtml(o.value)}" tabindex="-1">${escapeHtml(label)}</li>`
          })
          .join('')
      }
      setExpanded(open)
    }

    function syncMapsButton() {
      const pair = parseCoordPair(latInput?.value, lngInput?.value)
      if (!mapsBtn) return
      mapsBtn.disabled = !pair
      mapsBtn.title = pair
        ? 'Open this pin in Google Maps'
        : 'Needs valid lat and lng'
    }

    function resetFormUi() {
      selected = null
      locationLabel = ''
      form.reset()
      form.querySelector('[name="date"]').value = todayISO()
      showSelected(null)
      setExpanded(false)
      if (suggestions) suggestions.innerHTML = ''
      syncMapsButton()
      if (geoHint) {
        geoHint.hidden = true
        geoHint.textContent = ''
        geoHint.classList.remove('is-miss')
      }
    }

    customerInput?.addEventListener(
      'focus',
      () => {
        renderSuggestions(customerInput.value, { open: true })
      },
      { signal },
    )

    customerInput?.addEventListener(
      'input',
      () => {
        clearSelectionIfMismatch()
        const typed = normalizeConsumerNumber(customerInput.value)
        const exact = typed
          ? CONSUMER_OPTIONS.find((o) => o.value === typed)
          : null
        if (exact && customerInput.value.trim() === exact.value) {
          showSelected(exact)
        }
        renderSuggestions(customerInput.value, { open: true })
      },
      { signal },
    )

    customerInput?.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Escape') {
          setExpanded(false)
          return
        }
        if (e.key === 'Enter') {
          const first = suggestions?.querySelector(
            '.customer-suggestion:not(.is-empty)',
          )
          if (first && combo?.dataset.open === 'true') {
            e.preventDefault()
            const value = first.getAttribute('data-value')
            const opt = CONSUMER_OPTIONS.find((o) => o.value === value)
            if (opt) pickOption(opt)
          }
        }
      },
      { signal },
    )

    suggestions?.addEventListener(
      'mousedown',
      (e) => {
        const li = e.target.closest('.customer-suggestion[data-value]')
        if (!li) return
        e.preventDefault()
        const value = li.getAttribute('data-value')
        const opt = CONSUMER_OPTIONS.find((o) => o.value === value)
        if (opt) pickOption(opt)
      },
      { signal },
    )

    document.addEventListener(
      'click',
      (e) => {
        if (!combo) return
        if (!combo.contains(e.target)) setExpanded(false)
      },
      { signal },
    )

    latInput?.addEventListener('input', syncMapsButton, { signal })
    lngInput?.addEventListener('input', syncMapsButton, { signal })
    latInput?.addEventListener('change', syncMapsButton, { signal })
    lngInput?.addEventListener('change', syncMapsButton, { signal })
    syncMapsButton()

    mapsBtn?.addEventListener(
      'click',
      () => {
        const pair = parseCoordPair(latInput?.value, lngInput?.value)
        if (!pair) {
          showToast('Enter lat and lng first (or use GPS).', 'error')
          return
        }
        window.open(mapsUrlFor(pair.lat, pair.lng), '_blank', 'noopener,noreferrer')
      },
      { signal },
    )

    geoBtn?.addEventListener(
      'click',
      async () => {
      geoBtn.disabled = true
      if (geoHint) {
        geoHint.hidden = false
        geoHint.classList.remove('is-miss')
        geoHint.textContent = 'Getting location…'
      }
      try {
        const pos = await getPosition()
        const lat = formatCoord(pos.coords.latitude)
        const lng = formatCoord(pos.coords.longitude)
        form.querySelector('[name="lat"]').value = lat
        form.querySelector('[name="lng"]').value = lng
        syncMapsButton()

        const label = await reverseGeocodeLabel(lat, lng)
        if (!locationLabel) locationLabel = label

        if (geoHint) {
          geoHint.textContent = `GPS captured (${lat}, ${lng}). Open in Maps to verify the pin.`
          geoHint.classList.remove('is-miss')
        }
        showToast('Location filled from GPS.', 'ok')
      } catch (ex) {
        const code = ex && typeof ex.code === 'number' ? ex.code : null
        let message = ex.message || 'Could not get location.'
        if (code === 1) {
          message = 'Location permission denied — enter lat/lng manually.'
        } else if (code === 2) {
          message = 'Location unavailable — enter lat/lng manually.'
        } else if (code === 3) {
          message = 'Location timed out — try again or enter lat/lng.'
        }
        if (geoHint) {
          geoHint.textContent = message
          geoHint.classList.add('is-miss')
          geoHint.hidden = false
        }
        showToast(message, 'error')
      } finally {
        geoBtn.disabled = false
      }
      },
      { signal },
    )

    form.addEventListener(
      'submit',
      async (e) => {
      e.preventDefault()
      const err = root.querySelector('#chirala-form-error')
      const btn = root.querySelector('#chirala-submit-btn')
      const fd = new FormData(form)

      const typed = normalizeConsumerNumber(fd.get('customerNumber'))
      const matchOpt =
        (selected && selected.value === typed
          ? CONSUMER_OPTIONS.find((o) => o.value === typed)
          : null) || CONSUMER_OPTIONS.find((o) => o.value === typed)

      if (err) {
        err.hidden = true
        err.textContent = ''
      }

      if (!matchOpt) {
        showToast('Select a Customer Number from the list.', 'error')
        customerInput?.focus()
        renderSuggestions(customerInput?.value || '', { open: true })
        return
      }

      pickOption(matchOpt)

      const payload = payloadFromSelection(matchOpt.value, {
        date: fd.get('date'),
        lat: fd.get('lat'),
        lng: fd.get('lng'),
        location: locationLabel,
      })

      if (!payload || !payload.name) {
        showToast('Could not load that consumer from the F-zone list.', 'error')
        return
      }
      if (!payload.date) {
        showToast('Date is required.', 'error')
        return
      }

      btn.disabled = true
      try {
        const result = await submitChiralaRegistration(payload)
        rememberLocalCompleted(payload.customerNumber)
        resetFormUi()
        const msg = result.duplicate
          ? 'Already registered — marked Completed.'
          : 'Registration saved. Consumer marked Completed.'
        showToast(msg, 'ok')
      } catch (ex) {
        const message = ex.message || 'Could not save registration.'
        if (err) {
          err.textContent = message
          err.hidden = false
        }
        showToast(message, 'error')
      } finally {
        btn.disabled = false
      }
      },
      { signal },
    )
  }

  return { renderInto }
}
