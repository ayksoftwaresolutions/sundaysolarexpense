import chiralaData from './data/chirala-f-zone.json'
import approvedData from './data/chirala-approved-consumer-numbers.json'
import { normalizeConsumerNumber } from './chirala-lookup.js'
import { loadCompletedConsumerNumbers } from './chirala-completed.js'

const COLUMNS = [
  { key: 'sno', label: 'S.No', numeric: true },
  { key: 'section', label: 'Section', numeric: false },
  { key: 'village', label: 'Village', numeric: false },
  { key: 'consumerNumber', label: 'Consumer Number', numeric: false },
  { key: 'consumerName', label: 'Consumer Name', numeric: false },
  { key: 'status', label: 'Status', numeric: false },
  { key: 'approved', label: 'Approved', numeric: false },
]

const PAGE_SIZES = [25, 50]

/** @typedef {'all' | 'completed' | 'approved' | 'pending'} StatusFilter */

const ALL_ROWS = Array.isArray(chiralaData.rows) ? chiralaData.rows : []

const APPROVED_SET = new Set(
  (Array.isArray(approvedData?.consumerNumbers)
    ? approvedData.consumerNumbers
    : []
  )
    .map(normalizeConsumerNumber)
    .filter(Boolean),
)

export const CHIRALA_ROW_COUNT = ALL_ROWS.length
export const CHIRALA_APPROVED_MATCHED = ALL_ROWS.filter((r) =>
  APPROVED_SET.has(normalizeConsumerNumber(r.consumerNumber)),
).length

/**
 * @param {{ escapeHtml: (s: string) => string }} deps
 */
export function createChiralaController(deps) {
  const { escapeHtml } = deps

  let search = ''
  /** @type {StatusFilter} */
  let statusFilter = 'all'
  let sortKey = 'sno'
  let sortDir = 'asc'
  let page = 1
  let pageSize = 25
  /** @type {Set<string>} */
  let completed = new Set()
  let completedStatus = 'loading' // loading | ready | fallback | error
  let loadToken = 0

  function isCompleted(row) {
    return completed.has(normalizeConsumerNumber(row.consumerNumber))
  }

  function isApproved(row) {
    return APPROVED_SET.has(normalizeConsumerNumber(row.consumerNumber))
  }

  function statusLabel(row) {
    return isCompleted(row) ? 'Completed' : 'Pending'
  }

  function approvedLabel(row) {
    return isApproved(row) ? 'Yes' : ''
  }

  function filteredRows() {
    let rows = ALL_ROWS

    if (statusFilter === 'completed') {
      rows = rows.filter((r) => isCompleted(r))
    } else if (statusFilter === 'approved') {
      rows = rows.filter((r) => isApproved(r))
    } else if (statusFilter === 'pending') {
      rows = rows.filter((r) => !isCompleted(r))
    }

    const q = search.trim().toLowerCase()
    if (q) {
      rows = rows.filter((r) => {
        const hay = [
          r.sno,
          r.section,
          r.village,
          r.consumerNumber,
          r.consumerName,
          statusLabel(r),
          isApproved(r) ? 'approved yes' : 'not approved',
        ]
          .map((v) => String(v ?? '').toLowerCase())
          .join(' ')
        return hay.includes(q)
      })
    }

    const col = COLUMNS.find((c) => c.key === sortKey) || COLUMNS[0]
    const dir = sortDir === 'desc' ? -1 : 1
    rows = rows.slice().sort((a, b) => {
      if (col.key === 'status') {
        const av = isCompleted(a) ? 1 : 0
        const bv = isCompleted(b) ? 1 : 0
        return (av - bv) * dir
      }
      if (col.key === 'approved') {
        const av = isApproved(a) ? 1 : 0
        const bv = isApproved(b) ? 1 : 0
        return (av - bv) * dir
      }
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

  function pageSlice(rows) {
    const totalPages = Math.max(1, Math.ceil(rows.length / pageSize))
    if (page > totalPages) page = totalPages
    if (page < 1) page = 1
    const start = (page - 1) * pageSize
    return {
      rows: rows.slice(start, start + pageSize),
      total: rows.length,
      totalPages,
      start: rows.length === 0 ? 0 : start + 1,
      end: Math.min(start + pageSize, rows.length),
    }
  }

  function sortIndicator(key) {
    if (key !== sortKey) return ''
    return sortDir === 'asc' ? ' ↑' : ' ↓'
  }

  function statusHintHtml() {
    if (completedStatus === 'loading') {
      return `<p class="chirala-status-hint">Loading Completed status from Sheet…</p>`
    }
    if (completedStatus === 'error') {
      return `<p class="chirala-status-hint is-warn">Could not reach Sheet Completed list — showing local fallback only.</p>`
    }
    if (completedStatus === 'fallback') {
      return `<p class="chirala-status-hint is-warn">Sheet unreachable — merged cached Sheet IDs with local submissions.</p>`
    }
    const n = completed.size
    return `<p class="chirala-status-hint">${n} completed from Sheet${n ? '' : ' (none yet)'}; ${CHIRALA_APPROVED_MATCHED} approved on F-zone. <a href="#/chirala-form">Open registration form</a></p>`
  }

  function filterBtn(id, label, count) {
    const active = statusFilter === id ? 'is-active' : ''
    return `<button type="button" class="filter-chip ${active}" data-status-filter="${id}">${escapeHtml(label)} <span class="filter-chip-count">${count}</span></button>`
  }

  function renderInto(root) {
    if (!root) return

    const filtered = filteredRows()
    const slice = pageSlice(filtered)
    const completedCount = ALL_ROWS.reduce(
      (acc, r) => acc + (isCompleted(r) ? 1 : 0),
      0,
    )
    const pendingCount = CHIRALA_ROW_COUNT - completedCount

    const head = COLUMNS.map((col) => {
      const active = col.key === sortKey ? 'is-sorted' : ''
      const ariaSort =
        col.key === sortKey
          ? sortDir === 'asc'
            ? 'ascending'
            : 'descending'
          : 'none'
      return `<th class="${active}" aria-sort="${ariaSort}">
        <button type="button" class="sort-btn" data-sort="${escapeHtml(col.key)}">
          ${escapeHtml(col.label)}<span class="sort-ind" aria-hidden="true">${sortIndicator(col.key)}</span>
        </button>
      </th>`
    }).join('')

    const body =
      slice.rows.length === 0
        ? `<tr><td colspan="${COLUMNS.length}" class="empty-state">No consumers match your filters.</td></tr>`
        : slice.rows
            .map((r) => {
              const done = isCompleted(r)
              const approved = isApproved(r)
              const badge = done
                ? `<span class="status-badge is-done">Completed</span>`
                : `<span class="status-badge is-pending">Pending</span>`
              const approvedCell = approved
                ? `<span class="status-badge is-approved">Yes</span>`
                : `<span class="muted">—</span>`
              return `
      <tr class="${done ? 'is-completed-row' : ''}${approved ? ' is-approved-row' : ''}">
        <td class="num">${escapeHtml(String(r.sno ?? ''))}</td>
        <td>${escapeHtml(String(r.section ?? ''))}</td>
        <td>${escapeHtml(String(r.village ?? ''))}</td>
        <td class="mono">${escapeHtml(String(r.consumerNumber ?? ''))}</td>
        <td>${escapeHtml(String(r.consumerName ?? ''))}</td>
        <td>${badge}</td>
        <td>${approvedCell}</td>
      </tr>`
            })
            .join('')

    const pageSizeOpts = PAGE_SIZES.map(
      (n) =>
        `<option value="${n}" ${n === pageSize ? 'selected' : ''}>${n} / page</option>`,
    ).join('')

    root.innerHTML = `
      <section class="panel chirala-panel" aria-labelledby="chirala-heading">
        <h2 id="chirala-heading">Chirala F-zone consumers</h2>
        <p class="hint">D1 section list (${CHIRALA_ROW_COUNT} consumers). <strong>Status</strong> syncs from ChiralaRegistrations (Sheet). <strong>Approved</strong> is the manual approved list. Filter Completed and Approved separately.</p>
        ${statusHintHtml()}

        <div class="list-toolbar chirala-toolbar">
          <label class="chirala-search">
            Search
            <input
              type="search"
              id="chirala-search"
              placeholder="Name, consumer no., Completed, Approved…"
              value="${escapeHtml(search)}"
              autocomplete="off"
            />
          </label>
          <div class="totals">
            <div>Showing <strong>${slice.start || 0}–${slice.end}</strong> of <strong>${slice.total}</strong></div>
            <div class="totals-overall">Completed <strong>${completedCount}</strong> · Approved <strong>${CHIRALA_APPROVED_MATCHED}</strong> / ${CHIRALA_ROW_COUNT}</div>
          </div>
        </div>

        <div class="filter-chips" role="group" aria-label="Status filters">
          ${filterBtn('all', 'All', CHIRALA_ROW_COUNT)}
          ${filterBtn('completed', 'Completed', completedCount)}
          ${filterBtn('approved', 'Approved', CHIRALA_APPROVED_MATCHED)}
          ${filterBtn('pending', 'Pending', pendingCount)}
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
            <select id="chirala-page-size">${pageSizeOpts}</select>
          </label>
          <div class="chirala-pager-btns">
            <button type="button" class="btn-ghost" id="chirala-prev" ${page <= 1 ? 'disabled' : ''}>Previous</button>
            <span class="chirala-page-label">Page <strong>${slice.totalPages === 0 ? 0 : page}</strong> of <strong>${slice.totalPages}</strong></span>
            <button type="button" class="btn-ghost" id="chirala-next" ${page >= slice.totalPages ? 'disabled' : ''}>Next</button>
          </div>
        </div>
      </section>
    `

    const searchInput = root.querySelector('#chirala-search')
    searchInput?.addEventListener('input', (e) => {
      search = e.target.value
      page = 1
      renderInto(root)
      const again = root.querySelector('#chirala-search')
      if (again) {
        again.focus()
        const len = again.value.length
        again.setSelectionRange(len, len)
      }
    })

    root.querySelectorAll('[data-status-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('data-status-filter')
        if (!next || next === statusFilter) return
        statusFilter = /** @type {StatusFilter} */ (next)
        page = 1
        renderInto(root)
      })
    })

    root.querySelectorAll('[data-sort]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-sort')
        if (!key) return
        if (sortKey === key) {
          sortDir = sortDir === 'asc' ? 'desc' : 'asc'
        } else {
          sortKey = key
          sortDir = 'asc'
        }
        page = 1
        renderInto(root)
      })
    })

    root.querySelector('#chirala-page-size')?.addEventListener('change', (e) => {
      pageSize = Number(e.target.value) || 25
      page = 1
      renderInto(root)
    })

    root.querySelector('#chirala-prev')?.addEventListener('click', () => {
      if (page > 1) {
        page -= 1
        renderInto(root)
      }
    })

    root.querySelector('#chirala-next')?.addEventListener('click', () => {
      const { totalPages } = pageSlice(filteredRows())
      if (page < totalPages) {
        page += 1
        renderInto(root)
      }
    })
  }

  async function refreshCompleted(root) {
    const token = ++loadToken
    completedStatus = 'loading'
    if (root) renderInto(root)

    try {
      const result = await loadCompletedConsumerNumbers()
      if (token !== loadToken) return
      completed = result.completed
      if (result.sheetOk) {
        completedStatus = 'ready'
      } else if (result.fromSheet.size > 0 || completed.size > 0) {
        completedStatus = 'fallback'
      } else {
        completedStatus = 'error'
      }
    } catch {
      if (token !== loadToken) return
      completedStatus = 'error'
    }

    if (root) renderInto(root)
  }

  function mount(root) {
    renderInto(root)
    refreshCompleted(root)
  }

  return { renderInto: mount, refreshCompleted }
}
