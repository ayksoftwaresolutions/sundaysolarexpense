import { submitChiralaRegistration } from './api.js'
import {
  CHIRALA_ROWS,
  lookupChiralaConsumer,
  normalizeConsumerNumber,
} from './chirala-lookup.js'
import {
  loadCompletedConsumerNumbers,
  rememberLocalCompleted,
} from './chirala-completed.js'

const COMPLETED_COLUMNS = [
  { key: 'sno', label: 'S.No', numeric: true },
  { key: 'consumerNumber', label: 'Consumer Number', numeric: false },
  { key: 'consumerName', label: 'Consumer Name', numeric: false },
  { key: 'village', label: 'Village', numeric: false },
  { key: 'section', label: 'Section', numeric: false },
]

const COMPLETED_PAGE_SIZES = [25, 50]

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
  const latStr = String(latRaw ?? '').trim()
  const lngStr = String(lngRaw ?? '').trim()
  // Number('') === 0 — treat blank / missing as no pin (avoid Maps ?q=0,0)
  if (!latStr || !lngStr) return null
  const lat = Number(latStr)
  const lng = Number(lngStr)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null
  // Blank Sheet numerics often surface as 0; real Chirala pins are never 0,0
  if (lat === 0 && lng === 0) return null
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
 * Build display rows for completed consumer numbers using F-zone lookup.
 * @param {Iterable<string>} numbers
 * @param {Record<string, { lat?: string, lng?: string, location?: string }> | null} [locations]
 */
function rowsFromCompletedNumbers(numbers, locations = null) {
  const rows = []
  for (const raw of numbers) {
    const consumerNumber = normalizeConsumerNumber(raw)
    if (!consumerNumber) continue
    const match = lookupChiralaConsumer(consumerNumber)
    const coords = locations?.[consumerNumber] || {}
    rows.push({
      sno: match?.sno ?? '',
      consumerNumber,
      consumerName: match?.consumerName ?? '',
      village: match?.village ?? '',
      section: match?.section ?? '',
      lat: String(coords.lat || '').trim(),
      lng: String(coords.lng || '').trim(),
      location: String(coords.location || '').trim(),
    })
  }
  return rows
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

  /** @type {Array<{ sno: string|number, consumerNumber: string, consumerName: string, village: string, section: string, lat: string, lng: string, location: string }>} */
  let completedRows = []
  let completedStatus = 'loading' // loading | ready | fallback | error
  let completedSearch = ''
  let completedSortKey = 'sno'
  let completedSortDir = 'asc'
  let completedPage = 1
  let completedPageSize = 25
  let completedLoadToken = 0
  /** @type {HTMLElement | null} */
  let completedListEl = null

  function filteredCompletedRows() {
    const q = completedSearch.trim().toLowerCase()
    let rows = completedRows
    if (q) {
      rows = completedRows.filter((r) => {
        const hay = COMPLETED_COLUMNS.map((c) =>
          String(r[c.key] ?? '').toLowerCase(),
        ).join(' ')
        return hay.includes(q)
      })
    }

    const col =
      COMPLETED_COLUMNS.find((c) => c.key === completedSortKey) ||
      COMPLETED_COLUMNS[0]
    const dir = completedSortDir === 'desc' ? -1 : 1
    rows = rows.slice().sort((a, b) => {
      const av = a[col.key]
      const bv = b[col.key]
      if (col.numeric) {
        return (Number(av) - Number(bv)) * dir
      }
      return (
        String(av ?? '').localeCompare(String(bv ?? ''), undefined, {
          numeric: true,
          sensitivity: 'base',
        }) * dir
      )
    })
    return rows
  }

  function completedPageSlice(rows) {
    const totalPages = Math.max(1, Math.ceil(rows.length / completedPageSize))
    if (completedPage > totalPages) completedPage = totalPages
    if (completedPage < 1) completedPage = 1
    const start = (completedPage - 1) * completedPageSize
    return {
      rows: rows.slice(start, start + completedPageSize),
      total: rows.length,
      totalPages,
      start: rows.length === 0 ? 0 : start + 1,
      end: Math.min(start + completedPageSize, rows.length),
    }
  }

  function completedSortIndicator(key) {
    if (key !== completedSortKey) return ''
    return completedSortDir === 'asc' ? ' ↑' : ' ↓'
  }

  function completedStatusHintHtml() {
    if (completedStatus === 'loading') {
      return `<p class="chirala-status-hint">Loading completed registrations from Sheet…</p>`
    }
    if (completedStatus === 'error') {
      return `<p class="chirala-status-hint is-warn">Could not reach Sheet Completed list — showing local fallback only.</p>`
    }
    if (completedStatus === 'fallback') {
      return `<p class="chirala-status-hint is-warn">Sheet unreachable — merged cached Sheet IDs with local submissions.</p>`
    }
    const n = completedRows.length
    return `<p class="chirala-status-hint">${n} completed registration${n === 1 ? '' : 's'} from Sheet${n ? '' : ' (none yet)'}.</p>`
  }

  function renderCompletedList() {
    const root = completedListEl
    if (!root) return

    const filtered = filteredCompletedRows()
    const slice = completedPageSlice(filtered)

    const colCount = COMPLETED_COLUMNS.length + 1
    const head =
      COMPLETED_COLUMNS.map((col) => {
        const active = col.key === completedSortKey ? 'is-sorted' : ''
        const ariaSort =
          col.key === completedSortKey
            ? completedSortDir === 'asc'
              ? 'ascending'
              : 'descending'
            : 'none'
        return `<th class="${active}" aria-sort="${ariaSort}">
        <button type="button" class="sort-btn" data-completed-sort="${escapeHtml(col.key)}">
          ${escapeHtml(col.label)}<span class="sort-ind" aria-hidden="true">${completedSortIndicator(col.key)}</span>
        </button>
      </th>`
      }).join('') +
      `<th class="col-location" scope="col">Location</th>`

    const body =
      completedStatus === 'loading' && completedRows.length === 0
        ? `<tr><td colspan="${colCount}" class="empty-state">Loading…</td></tr>`
        : slice.rows.length === 0
          ? `<tr><td colspan="${colCount}" class="empty-state">${
              completedSearch.trim()
                ? 'No completed registrations match your search.'
                : 'No completed registrations yet.'
            }</td></tr>`
          : slice.rows
              .map((r) => {
                const pair = parseCoordPair(r.lat, r.lng)
                const locationCell = pair
                  ? `<a class="location-link" href="${escapeHtml(mapsUrlFor(pair.lat, pair.lng))}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(r.location || `${pair.lat}, ${pair.lng}`)}">View location</a>`
                  : `<span class="muted">—</span>`
                return `
      <tr class="is-completed-row">
        <td class="num">${escapeHtml(String(r.sno ?? ''))}</td>
        <td class="mono">${escapeHtml(String(r.consumerNumber ?? ''))}</td>
        <td>${escapeHtml(String(r.consumerName ?? '') || '—')}</td>
        <td>${escapeHtml(String(r.village ?? '') || '—')}</td>
        <td>${escapeHtml(String(r.section ?? '') || '—')}</td>
        <td class="col-location">${locationCell}</td>
      </tr>`
              })
              .join('')

    const pageSizeOpts = COMPLETED_PAGE_SIZES.map(
      (n) =>
        `<option value="${n}" ${n === completedPageSize ? 'selected' : ''}>${n} / page</option>`,
    ).join('')

    root.innerHTML = `
      <section class="panel chirala-panel chirala-completed-panel" aria-labelledby="chirala-completed-heading">
        <h2 id="chirala-completed-heading">Completed registrations</h2>
        <p class="hint">Already registered Chirala consumers from the Sheet (same Completed sync as <a href="#/chirala">Chirala F-zone</a>). Search, sort, and page through the list. <strong>View location</strong> opens the saved GPS pin in Google Maps when lat/lng were captured.</p>
        ${completedStatusHintHtml()}

        <div class="list-toolbar chirala-toolbar">
          <label class="chirala-search">
            Search
            <input
              type="search"
              id="chirala-completed-search"
              placeholder="Name, consumer no., village…"
              value="${escapeHtml(completedSearch)}"
              autocomplete="off"
            />
          </label>
          <div class="totals">
            <div>Showing <strong>${slice.start || 0}–${slice.end}</strong> of <strong>${slice.total}</strong></div>
            <div class="totals-overall">Completed <strong>${completedRows.length}</strong></div>
          </div>
        </div>

        <div class="table-wrap">
          <table class="chirala-table">
            <thead><tr>${head}</tr></thead>
            <tbody>${body}</tbody>
          </table>
        </div>

        <div class="chirala-pager">
          <label>
            Rows
            <select id="chirala-completed-page-size">${pageSizeOpts}</select>
          </label>
          <div class="chirala-pager-btns">
            <button type="button" class="btn-ghost" id="chirala-completed-prev" ${completedPage <= 1 ? 'disabled' : ''}>Previous</button>
            <span class="chirala-page-label">Page <strong>${slice.totalPages === 0 ? 0 : completedPage}</strong> of <strong>${slice.totalPages}</strong></span>
            <button type="button" class="btn-ghost" id="chirala-completed-next" ${completedPage >= slice.totalPages ? 'disabled' : ''}>Next</button>
          </div>
        </div>
      </section>
    `

    const searchInput = root.querySelector('#chirala-completed-search')
    searchInput?.addEventListener('input', (e) => {
      completedSearch = e.target.value
      completedPage = 1
      renderCompletedList()
      const again = root.querySelector('#chirala-completed-search')
      if (again) {
        again.focus()
        const len = again.value.length
        again.setSelectionRange(len, len)
      }
    })

    root.querySelectorAll('[data-completed-sort]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-completed-sort')
        if (!key) return
        if (completedSortKey === key) {
          completedSortDir = completedSortDir === 'asc' ? 'desc' : 'asc'
        } else {
          completedSortKey = key
          completedSortDir = 'asc'
        }
        completedPage = 1
        renderCompletedList()
      })
    })

    root
      .querySelector('#chirala-completed-page-size')
      ?.addEventListener('change', (e) => {
        completedPageSize = Number(e.target.value) || 25
        completedPage = 1
        renderCompletedList()
      })

    root.querySelector('#chirala-completed-prev')?.addEventListener('click', () => {
      if (completedPage > 1) {
        completedPage -= 1
        renderCompletedList()
      }
    })

    root.querySelector('#chirala-completed-next')?.addEventListener('click', () => {
      const { totalPages } = completedPageSlice(filteredCompletedRows())
      if (completedPage < totalPages) {
        completedPage += 1
        renderCompletedList()
      }
    })
  }

  async function refreshCompletedList() {
    const token = ++completedLoadToken
    completedStatus = 'loading'
    renderCompletedList()

    try {
      const result = await loadCompletedConsumerNumbers()
      if (token !== completedLoadToken) return
      completedRows = rowsFromCompletedNumbers(result.completed, result.locations)
      if (result.sheetOk) {
        completedStatus = 'ready'
      } else if (result.fromSheet.size > 0 || result.completed.size > 0) {
        completedStatus = 'fallback'
      } else {
        completedStatus = 'error'
      }
    } catch {
      if (token !== completedLoadToken) return
      completedStatus = 'error'
    }

    renderCompletedList()
  }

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
      <div class="chirala-form-page">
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
      <div id="chirala-completed-list"></div>
      </div>
    `

    completedListEl = root.querySelector('#chirala-completed-list')
    renderCompletedList()
    refreshCompletedList()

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
        rememberLocalCompleted(payload.customerNumber, {
          lat: payload.lat,
          lng: payload.lng,
          location: payload.location,
        })
        resetFormUi()
        const msg = result.duplicate
          ? 'Already registered — marked Completed.'
          : 'Registration saved. Consumer marked Completed.'
        showToast(msg, 'ok')
        refreshCompletedList()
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
