import rameshData from './data/ramesh-registered-chirala.json'
import acceptedData from './data/ramesh-accepted-consumer-numbers.json'

const COLUMNS = [
  { key: 'consumerNumber', label: 'Consumer Number', numeric: false },
  { key: 'consumerName', label: 'Consumer Name', numeric: false },
  { key: 'mobileNo', label: 'Mobile No.', numeric: false },
  { key: 'subDivisionName', label: 'Sub Division Name', numeric: false },
  { key: 'villageName', label: 'Village Name', numeric: false },
  { key: 'accepted', label: 'Accepted', numeric: false },
  { key: 'remarks', label: 'Remarks', numeric: false },
]

const PAGE_SIZES = [25, 50]

function normalizeConsumerNumber(value) {
  return String(value || '')
    .trim()
    .replace(/\s+/g, '')
}

const ACCEPTED_SET = new Set(
  (Array.isArray(acceptedData.consumerNumbers)
    ? acceptedData.consumerNumbers
    : []
  ).map(normalizeConsumerNumber).filter(Boolean),
)

const ALL_ROWS = (Array.isArray(rameshData.rows) ? rameshData.rows : []).map(
  (r) => {
    const consumerNumber = r['Consumer Number'] ?? ''
    const isAccepted = ACCEPTED_SET.has(normalizeConsumerNumber(consumerNumber))
    return {
      consumerNumber,
      consumerName: r['Consumer Name'] ?? '',
      mobileNo: r['Mobile No.'] ?? '',
      subDivisionName: r['Sub Division Name'] ?? '',
      villageName: r['Village Name'] ?? '',
      accepted: isAccepted ? 'Yes' : '',
      remarks: r['Remarks'] ?? '',
    }
  },
)

export const RAMESH_ROW_COUNT = ALL_ROWS.length
export const RAMESH_ACCEPTED_LISTED = ACCEPTED_SET.size
export const RAMESH_ACCEPTED_MATCHED = ALL_ROWS.filter((r) => r.accepted === 'Yes')
  .length

/**
 * @param {{ escapeHtml: (s: string) => string }} deps
 */
export function createRameshController(deps) {
  const { escapeHtml } = deps

  let search = ''
  let sortKey = 'consumerName'
  let sortDir = 'asc'
  let page = 1
  let pageSize = 25

  function filteredRows() {
    const q = search.trim().toLowerCase()
    let rows = ALL_ROWS
    if (q) {
      rows = ALL_ROWS.filter((r) => {
        const hay = COLUMNS.map((c) => String(r[c.key] ?? '').toLowerCase()).join(
          ' ',
        )
        return hay.includes(q)
      })
    }

    const col = COLUMNS.find((c) => c.key === sortKey) || COLUMNS[0]
    const dir = sortDir === 'desc' ? -1 : 1
    rows = rows.slice().sort((a, b) => {
      if (col.key === 'accepted') {
        const av = a.accepted === 'Yes' ? 1 : 0
        const bv = b.accepted === 'Yes' ? 1 : 0
        return (av - bv) * dir
      }
      const av = a[col.key]
      const bv = b[col.key]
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

  function renderInto(root) {
    if (!root) return

    const filtered = filteredRows()
    const slice = pageSlice(filtered)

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
        ? `<tr><td colspan="${COLUMNS.length}" class="empty-state">No rows match your search.</td></tr>`
        : slice.rows
            .map(
              (r) => `
      <tr>
        <td class="mono">${escapeHtml(String(r.consumerNumber ?? ''))}</td>
        <td>${escapeHtml(String(r.consumerName ?? ''))}</td>
        <td class="mono">${escapeHtml(String(r.mobileNo ?? ''))}</td>
        <td>${escapeHtml(String(r.subDivisionName ?? ''))}</td>
        <td>${escapeHtml(String(r.villageName ?? ''))}</td>
        <td>${escapeHtml(String(r.accepted || '—'))}</td>
        <td>${escapeHtml(String(r.remarks ?? '') || '—')}</td>
      </tr>`,
            )
            .join('')

    const pageSizeOpts = PAGE_SIZES.map(
      (n) =>
        `<option value="${n}" ${n === pageSize ? 'selected' : ''}>${n} / page</option>`,
    ).join('')

    root.innerHTML = `
      <section class="panel chirala-panel" aria-labelledby="ramesh-heading">
        <h2 id="ramesh-heading">Installation List Chirala</h2>
        <p class="hint">D1 Chirala installation list (${RAMESH_ROW_COUNT} rows; ${RAMESH_ACCEPTED_MATCHED} accepted). Search any column, sort by header, paginate results.</p>

        <div class="list-toolbar chirala-toolbar">
          <label class="chirala-search">
            Search
            <input
              type="search"
              id="ramesh-search"
              placeholder="Name, consumer no., mobile, village…"
              value="${escapeHtml(search)}"
              autocomplete="off"
            />
          </label>
          <div class="totals">
            <div>Showing <strong>${slice.start || 0}–${slice.end}</strong> of <strong>${slice.total}</strong></div>
            <div class="totals-overall">All <strong>${RAMESH_ROW_COUNT}</strong></div>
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
            <select id="ramesh-page-size">${pageSizeOpts}</select>
          </label>
          <div class="chirala-pager-btns">
            <button type="button" class="btn-ghost" id="ramesh-prev" ${page <= 1 ? 'disabled' : ''}>Previous</button>
            <span class="chirala-page-label">Page <strong>${slice.totalPages === 0 ? 0 : page}</strong> of <strong>${slice.totalPages}</strong></span>
            <button type="button" class="btn-ghost" id="ramesh-next" ${page >= slice.totalPages ? 'disabled' : ''}>Next</button>
          </div>
        </div>
      </section>
    `

    const searchInput = root.querySelector('#ramesh-search')
    searchInput?.addEventListener('input', (e) => {
      search = e.target.value
      page = 1
      renderInto(root)
      const again = root.querySelector('#ramesh-search')
      if (again) {
        again.focus()
        const len = again.value.length
        again.setSelectionRange(len, len)
      }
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

    root.querySelector('#ramesh-page-size')?.addEventListener('change', (e) => {
      pageSize = Number(e.target.value) || 25
      page = 1
      renderInto(root)
    })

    root.querySelector('#ramesh-prev')?.addEventListener('click', () => {
      if (page > 1) {
        page -= 1
        renderInto(root)
      }
    })

    root.querySelector('#ramesh-next')?.addEventListener('click', () => {
      const { totalPages } = pageSlice(filteredRows())
      if (page < totalPages) {
        page += 1
        renderInto(root)
      }
    })
  }

  return { renderInto }
}
