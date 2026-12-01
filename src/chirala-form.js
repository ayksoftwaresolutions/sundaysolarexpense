import { submitChiralaRegistration } from './api.js'
import { lookupChiralaConsumer } from './chirala-lookup.js'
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

/**
 * @param {{
 *   escapeHtml: (s: string) => string
 *   showToast: (message: string, kind?: string) => void
 * }} deps
 */
export function createChiralaFormController(deps) {
  const { showToast } = deps

  function applyLookup(form) {
    const customerInput = form.querySelector('[name="customerNumber"]')
    const nameInput = form.querySelector('[name="name"]')
    const slNoInput = form.querySelector('[name="slNo"]')
    const hint = form.querySelector('#chirala-lookup-hint')
    if (!customerInput || !nameInput || !slNoInput) return

    const match = lookupChiralaConsumer(customerInput.value)
    if (match) {
      nameInput.value = String(match.consumerName || '')
      slNoInput.value = String(match.sno ?? '')
      if (hint) {
        hint.textContent = `Matched F-zone row ${match.sno} — ${match.consumerName}`
        hint.hidden = false
        hint.classList.remove('is-miss')
      }
    } else if (String(customerInput.value || '').trim()) {
      if (hint) {
        hint.textContent =
          'No match in Chirala F-zone list — enter Name and Sl No manually.'
        hint.hidden = false
        hint.classList.add('is-miss')
      }
    } else if (hint) {
      hint.hidden = true
      hint.textContent = ''
      hint.classList.remove('is-miss')
    }
  }

  function renderInto(root) {
    if (!root) return

    root.innerHTML = `
      <section class="panel chirala-form-panel" aria-labelledby="chirala-form-heading">
        <h2 id="chirala-form-heading">Chirala registration</h2>
        <p class="hint">
          Public form (no passphrase). Enter Customer Number to auto-fill Name and Sl No from the D1 Chirala F-zone list. Submissions append to the Google Sheet and mark that consumer Completed on
          <a href="#/chirala">Chirala F-zone</a>.
        </p>

        <form id="chirala-reg-form" novalidate>
          <div class="form-grid">
            <label>
              Customer Number
              <input
                type="text"
                name="customerNumber"
                inputmode="numeric"
                autocomplete="off"
                required
                placeholder="e.g. 3411146002527"
              />
            </label>
            <label>
              Sl No
              <input type="text" name="slNo" inputmode="numeric" autocomplete="off" placeholder="Auto from list" />
            </label>
            <label class="full">
              Name
              <input type="text" name="name" required autocomplete="name" placeholder="Auto from list when Customer Number matches" />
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
    const customerInput = form.querySelector('[name="customerNumber"]')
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

    const runLookup = () => applyLookup(form)
    customerInput?.addEventListener('blur', runLookup)
    customerInput?.addEventListener('change', runLookup)
    customerInput?.addEventListener('input', () => {
      const v = String(customerInput.value || '').replace(/\s+/g, '')
      if (v.length >= 10) applyLookup(form)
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
        // Fill location text only when empty so typed overrides stay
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

      if (!payload.customerNumber) {
        showToast('Customer Number is required.', 'error')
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
