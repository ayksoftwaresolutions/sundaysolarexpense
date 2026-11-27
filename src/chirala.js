import chiralaData from './data/chirala-f-zone.json'

const COLUMNS = [
  { key: 'sno', label: 'S.No', numeric: true },
  { key: 'section', label: 'Section', numeric: false },
  { key: 'village', label: 'Village', numeric: false },
  { key: 'consumerNumber', label: 'Consumer Number', numeric: false },
  { key: 'consumerName', label: 'Consumer Name', numeric: false },
]

const PAGE_SIZES = [25, 50]

const ALL_ROWS = Array.isArray(chiralaData.rows) ? chiralaData.rows : []

export const CHIRALA_ROW_COUNT = ALL_ROWS.length

/**
 * @param {{ escapeHtml: (s: string) => string }} deps
 */
export function createChiralaController(deps) {
  const { escapeHtml } = deps

  let search = ''
  let sortKey = 'sno'
  let sortDir = 'asc'
  let page = 1
  let pageSize = 25

  function filteredRows() {
    const q = search.trim().toLowerCase()
    let rows = ALL_ROWS
    if (q) {
      rows = ALL_ROWS.filter((r) => {
        const hay = [
          r.sno,
          r.section,
          r.village,
          r.consumerNumber,
          r.consumerName,
        ]
          .map((v) => String(v ?? '').toLowerCase())
          .join(' ')
        return hay.includes(q)
      })
    }

    const col = COLUMNS.find((c) => c.key === sortKey) || COLUMNS[0]
    const dir = sortDir === 'desc' ? -1 : 1
    rows = rows.slice().sort((a, b) => {
      const av = a[col.key]
      const bv = b[col.key]
      if (col.numeric) {
        return (Number(av) - Number(bv)) * dir
      }
      return String(av ?? '').localeCompare(String(bv ?? ''), undefined, {
        numeric: true,
        sensitivity: 'base',
      }) * dir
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
        ? `<tr><td colspan="${COLUMNS.length}" class="empty-state">No consumers match your search.</td></tr>`
        : slice.rows
            .map(
              (r) => `
      <tr>
        <td class="num">${escapeHtml(String(r.sno ?? ''))}</td>
        <td>${escapeHtml(String(r.section ?? ''))}</td>
        <td>${escapeHtml(String(r.village ?? ''))}</td>
        <td class="mono">${escapeHtml(String(r.consumerNumber ?? ''))}</td>
        <td>${escapeHtml(String(r.consumerName ?? ''))}</td>
      </tr>`,
            )
            .join('')

    const pageSizeOpts = PAGE_SIZES.map(
      (n) =>
        `<option value="${n}" ${n === pageSize ? 'selected' : ''}>${n} / page</option>`,
    ).join('')

    root.innerHTML = `
      <section class="panel chirala-panel" aria-labelledby="chirala-heading">
        <h2 id="chirala-heading">Chirala F-zone consumers</h2>
        <p class="hint">D1 section list (${CHIRALA_ROW_COUNT} consumers). Search any column, sort by header, paginate results.</p>

        <div class="list-toolbar chirala-toolbar">
          <label class="chirala-search">
            Search
            <input
              type="search"
              id="chirala-search"
              placeholder="Name, consumer no., village…"
              value="${escapeHtml(search)}"
              autocomplete="off"
            />
          </label>
          <div class="totals">
            <div>Showing <strong>${slice.start || 0}–${slice.end}</strong> of <strong>${slice.total}</strong></div>
            <div class="totals-overall">All <strong>${CHIRALA_ROW_COUNT}</strong></div>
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

    root.querySelectorAll('[data-sort]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-sort')
        if (!key) return
        if (sortKey === key) {
          sortDir = sortDir === 'asc' ? 'desc' : 'asc'
        } else {
          sortKey = key
          sortDir = key === 'sno' ? 'asc' : 'asc'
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

  return { renderInto }
}
