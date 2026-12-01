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

/**
 * @param {{
 *   escapeHtml: (s: string) => string
 *   showToast: (message: string, kind?: string) => void
 * }} deps
 */
export function createChiralaFormController(deps) {
  const { escapeHtml, showToast } = deps

  function applyLookup(form) {
    const customerSelect = form.querySelector('[name="customerNumber"]')
    const nameInput = form.querySelector('[name="name"]')
    const slNoInput = form.querySelector('[name="slNo"]')
    const hint = form.querySelector('#chirala-lookup-hint')
    if (!customerSelect || !nameInput || !slNoInput) return

    const match = lookupChiralaConsumer(customerSelect.value)
    if (match) {
      nameInput.value = String(match.consumerName || '')
      slNoInput.value = String(match.sno ?? '')
      if (hint) {
        hint.textContent = `Selected F-zone row ${match.sno} — ${match.consumerName}`
        hint.hidden = false
        hint.classList.remove('is-miss')
      }
    } else if (String(customerSelect.value || '').trim()) {
      if (hint) {
        hint.textContent = 'Select a customer number from the Chirala F-zone list.'
        hint.hidden = false
        hint.classList.add('is-miss')
      }
    } else if (hint) {
      hint.hidden = true
      hint.textContent = ''
      hint.classList.remove('is-miss')
    }
  }

  function optionHtml(selectedValue = '') {
    const selected = normalizeConsumerNumber(selectedValue)
    const placeholder = `<option value="" ${selected ? '' : 'selected'} disabled>Select a customer number…</option>`
    const opts = CONSUMER_OPTIONS.map((o) => {
      const label = `${o.value} — ${o.name}`
      const isSel = o.value === selected ? 'selected' : ''
      return `<option value="${escapeHtml(o.value)}" ${isSel}>${escapeHtml(label)}</option>`
    }).join('')
    return placeholder + opts
  }

  function filteredOptions(query, selectedValue = '') {
    const q = String(query || '').trim().toLowerCase()
    const selected = normalizeConsumerNumber(selectedValue)
    let rows = CONSUMER_OPTIONS
    if (q) {
      rows = CONSUMER_OPTIONS.filter((o) => o.hay.includes(q) || o.value.includes(q))
    }
    // Keep current selection visible even if filter would hide it
    if (selected && !rows.some((o) => o.value === selected)) {
      const keep = CONSUMER_OPTIONS.find((o) => o.value === selected)
      if (keep) rows = [keep, ...rows]
    }

    const placeholder = `<option value="" ${selected ? '' : 'selected'} disabled>Select a customer number…</option>`
    if (rows.length === 0) {
      return (
        placeholder +
        `<option value="" disabled>No matches — clear search</option>`
      )
    }
    const opts = rows
      .map((o) => {
        const label = `${o.value} — ${o.name}`
        const isSel = o.value === selected ? 'selected' : ''
        return `<option value="${escapeHtml(o.value)}" ${isSel}>${escapeHtml(label)}</option>`
      })
      .join('')
    return placeholder + opts
  }

  function renderInto(root) {
    if (!root) return

    root.innerHTML = `
      <section class="panel chirala-form-panel" aria-labelledby="chirala-form-heading">
        <h2 id="chirala-form-heading">Chirala registration</h2>
        <p class="hint">
          Public form (no passphrase). Pick a Customer Number from the D1 Chirala F-zone list to auto-fill Name and Sl No. Submissions append to the Google Sheet and mark that consumer Completed on
          <a href="#/chirala">Chirala F-zone</a>.
        </p>

        <form id="chirala-reg-form" novalidate>
          <div class="form-grid">
            <div class="full customer-picker">
              <label>
                Search customers
                <input
                  type="search"
                  id="customer-filter"
                  placeholder="Type number or name to filter…"
                  autocomplete="off"
                />
              </label>
              <label>
                Customer Number
                <select name="customerNumber" id="customer-number" required>
                  ${optionHtml()}
                </select>
              </label>
              <p class="customer-picker-note">${CONSUMER_OPTIONS.length} consumers in list — search to narrow, then select.</p>
            </div>
            <label>
              Sl No
              <input type="text" name="slNo" inputmode="numeric" autocomplete="off" placeholder="Auto from list" />
            </label>
            <label class="full">
              Name
              <input type="text" name="name" required autocomplete="name" placeholder="Auto-filled when you select a customer" />
            </label>
            <p class="full lookup-hint" id="chirala-lookup-hint" hidden></p>
            <label class="full">
              SigneeName
              <input type="text" name="signeeName" required autocomplete="name" />
            </label>
            <label>
              Aadhaar number
              <input type="text" name="aadhaar" inputmode="numeric" required autocomplete="off" maxlength="12" />
            </label>
            <label>
              Caste
              <input type="text" name="caste" required autocomplete="off" />
            </label>
            <label class="full">
              Address
              <textarea name="address" required maxlength="800" rows="3"></textarea>
            </label>
            <div class="full location-block">
              <div class="location-head">
                <span class="location-label">Current location</span>
                <div class="location-actions">
                  <button type="button" class="btn-ghost" id="chirala-geo-btn">Use current location</button>
                  <button type="button" class="btn-ghost" id="chirala-maps-btn" disabled title="Needs lat and lng">Open in Maps</button>
                </div>
              </div>
              <p class="location-note">Use GPS or type lat/lng, then Open in Maps to verify the pin in a new tab.</p>
              <label class="location-text-label">
                Location text <span style="font-weight:400;color:var(--ink-muted)">(optional — type if GPS denied)</span>
                <textarea
                  name="location"
                  maxlength="500"
                  rows="2"
                  placeholder="Village / landmark, or use GPS button"
                ></textarea>
              </label>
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
              Mobile Number
              <input type="tel" name="mobile" inputmode="tel" required autocomplete="tel" />
            </label>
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
    const customerSelect = form.querySelector('[name="customerNumber"]')
    const filterInput = root.querySelector('#customer-filter')
    const geoBtn = root.querySelector('#chirala-geo-btn')
    const mapsBtn = root.querySelector('#chirala-maps-btn')
    const geoHint = root.querySelector('#chirala-geo-hint')
    const latInput = form.querySelector('[name="lat"]')
    const lngInput = form.querySelector('[name="lng"]')

    function syncMapsButton() {
      const pair = parseCoordPair(latInput?.value, lngInput?.value)
      if (!mapsBtn) return
      mapsBtn.disabled = !pair
      mapsBtn.title = pair
        ? 'Open this pin in Google Maps'
        : 'Needs valid lat and lng'
    }

    function refreshSelectOptions() {
      if (!customerSelect) return
      const selected = customerSelect.value
      customerSelect.innerHTML = filteredOptions(filterInput?.value || '', selected)
      if (selected && [...customerSelect.options].some((o) => o.value === selected)) {
        customerSelect.value = selected
      }
    }

    filterInput?.addEventListener('input', () => {
      refreshSelectOptions()
    })

    customerSelect?.addEventListener('change', () => {
      applyLookup(form)
    })

    latInput?.addEventListener('input', syncMapsButton)
    lngInput?.addEventListener('input', syncMapsButton)
    latInput?.addEventListener('change', syncMapsButton)
    lngInput?.addEventListener('change', syncMapsButton)
    syncMapsButton()

    mapsBtn?.addEventListener('click', () => {
      const pair = parseCoordPair(latInput?.value, lngInput?.value)
      if (!pair) {
        showToast('Enter lat and lng first (or use GPS).', 'error')
        return
      }
      window.open(mapsUrlFor(pair.lat, pair.lng), '_blank', 'noopener,noreferrer')
    })

    geoBtn?.addEventListener('click', async () => {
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

        const locationInput = form.querySelector('[name="location"]')
        const label = await reverseGeocodeLabel(lat, lng)
        if (locationInput && !String(locationInput.value || '').trim()) {
          locationInput.value = label
        }

        if (geoHint) {
          geoHint.textContent = `GPS captured (${lat}, ${lng}). Open in Maps to verify the pin, or edit the text.`
          geoHint.classList.remove('is-miss')
        }
        showToast('Location filled from GPS.', 'ok')
      } catch (ex) {
        const code = ex && typeof ex.code === 'number' ? ex.code : null
        let message = ex.message || 'Could not get location.'
        if (code === 1) {
          message =
            'Location permission denied — type the location text instead.'
        } else if (code === 2) {
          message = 'Location unavailable — type the location text instead.'
        } else if (code === 3) {
          message = 'Location timed out — try again or type the location.'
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
    })

    form.addEventListener('submit', async (e) => {
      e.preventDefault()
      const err = root.querySelector('#chirala-form-error')
      const btn = root.querySelector('#chirala-submit-btn')
      const fd = new FormData(form)

      applyLookup(form)

      const payload = {
        id: uuid(),
        customerNumber: String(fd.get('customerNumber') || '').trim(),
        slNo: String(fd.get('slNo') || '').trim(),
        name: String(fd.get('name') || '').trim(),
        signeeName: String(fd.get('signeeName') || '').trim(),
        aadhaar: String(fd.get('aadhaar') || '').trim(),
        caste: String(fd.get('caste') || '').trim(),
        address: String(fd.get('address') || '').trim(),
        location: String(fd.get('location') || '').trim(),
        lat: String(fd.get('lat') || '').trim(),
        lng: String(fd.get('lng') || '').trim(),
        mobile: String(fd.get('mobile') || '').trim(),
        date: String(fd.get('date') || '').trim(),
      }

      if (err) {
        err.hidden = true
        err.textContent = ''
      }

      if (!payload.customerNumber || !lookupChiralaConsumer(payload.customerNumber)) {
        showToast('Select a Customer Number from the list.', 'error')
        return
      }
      if (!payload.name || !payload.signeeName) {
        showToast('Name and SigneeName are required.', 'error')
        return
      }
      if (!payload.aadhaar || !payload.caste || !payload.address || !payload.mobile || !payload.date) {
        showToast('Please fill all required fields.', 'error')
        return
      }

      btn.disabled = true
      try {
        const result = await submitChiralaRegistration(payload)
        rememberLocalCompleted(payload.customerNumber)
        form.reset()
        form.querySelector('[name="date"]').value = todayISO()
        if (filterInput) filterInput.value = ''
        if (customerSelect) customerSelect.innerHTML = optionHtml()
        syncMapsButton()
        const hint = form.querySelector('#chirala-lookup-hint')
        if (hint) {
          hint.hidden = true
          hint.textContent = ''
        }
        if (geoHint) {
          geoHint.hidden = true
          geoHint.textContent = ''
          geoHint.classList.remove('is-miss')
        }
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
    })
  }

  return { renderInto }
}
