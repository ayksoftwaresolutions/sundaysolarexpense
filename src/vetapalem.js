import vetapalemData from './data/vetapalem-rural.json'

const COLUMNS = [
  { key: 'sno', label: 'S.No', numeric: true },
  { key: 'section', label: 'Section', numeric: false },
  { key: 'village', label: 'Village', numeric: false },
  { key: 'consumerNumber', label: 'Consumer Number', numeric: false },
  { key: 'consumerName', label: 'Consumer Name', numeric: false },
]

const PAGE_SIZES = [25, 50]

/** Letters + spaces only — strip numbers & symbols from village for filter options. */
export function villageFilterLabel(value) {
  return String(value ?? '')
    .replace(/[^A-Za-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const ALL_ROWS = (Array.isArray(vetapalemData.rows) ? vetapalemData.rows : []).map(
  (r) => ({
    sno: r.sno,
    section: r.section ?? '',
    village: r.village ?? '',
    villageKey: villageFilterLabel(r.village),
    consumerNumber: String(r.consumerNumber ?? ''),
    consumerName: String(r.consumerName ?? ''),
  }),
)

const VILLAGE_OPTIONS = [
  ...new Set(ALL_ROWS.map((r) => r.villageKey).filter(Boolean)),
].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))

export const VETAPALEM_ROW_COUNT = ALL_ROWS.length
export const VETAPALEM_VILLAGE_COUNT = VILLAGE_OPTIONS.length

/**
 * @param {{ escapeHtml: (s: string) => string }} deps
 */
export function createVetapalemController(deps) {
  const { escapeHtml } = deps

  let search = ''
  let villageFilter = 'all'
  let sortKey = 'sno'
  let sortDir = 'asc'
  let page = 1
  let pageSize = 25

  function filteredRows() {
    let rows = ALL_ROWS

    if (villageFilter !== 'all') {
      rows = rows.filter((r) => r.villageKey === villageFilter)
    }

    const q = search.trim().toLowerCase()
    if (q) {
      rows = rows.filter((r) => {
        const name = r.consumerName.toLowerCase()
        const number = r.consumerNumber.toLowerCase()
        return name.includes(q) || number.includes(q)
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

  function villageCounts() {
    const map = new Map(VILLAGE_OPTIONS.map((v) => [v, 0]))
    for (const r of ALL_ROWS) {
      if (!r.villageKey) continue
      map.set(r.villageKey, (map.get(r.villageKey) || 0) + 1)
    }
    return map
  }

  function renderInto(root) {
    if (!root) return

    const filtered = filteredRows()
    const slice = pageSlice(filtered)
    const counts = villageCounts()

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

    const villageOpts = [
      `<option value="all" ${villageFilter === 'all' ? 'selected' : ''}>All villages (${VETAPALEM_ROW_COUNT})</option>`,
      ...VILLAGE_OPTIONS.map((v) => {
        const n = counts.get(v) || 0
        return `<option value="${escapeHtml(v)}" ${villageFilter === v ? 'selected' : ''}>${escapeHtml(v)} (${n})</option>`
      }),
    ].join('')

    root.innerHTML = `
      <section class="panel chirala-panel" aria-labelledby="vetapalem-heading">
        <h2 id="vetapalem-heading">Vetapalem Rural consumers</h2>
        <p class="hint">Sunday Power projects list (${VETAPALEM_ROW_COUNT} consumers across ${VETAPALEM_VILLAGE_COUNT} villages). Filter by village, search by consumer name or number, then page through results.</p>

        <div class="list-toolbar chirala-toolbar">
          <label class="chirala-search">
            Search
            <input
              type="search"
              id="vetapalem-search"
              placeholder="Consumer name or number…"
              value="${escapeHtml(search)}"
              autocomplete="off"
            />
          </label>
          <label>
            Village
            <select id="vetapalem-village">${villageOpts}</select>
          </label>
          <div class="totals">
            <div>Showing <strong>${slice.start || 0}–${slice.end}</strong> of <strong>${slice.total}</strong></div>
            <div class="totals-overall">All <strong>${VETAPALEM_ROW_COUNT}</strong></div>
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
            <select id="vetapalem-page-size">${pageSizeOpts}</select>
          </label>
          <div class="chirala-pager-btns">
            <button type="button" class="btn-ghost" id="vetapalem-prev" ${page <= 1 ? 'disabled' : ''}>Previous</button>
            <span class="chirala-page-label">Page <strong>${slice.totalPages === 0 ? 0 : page}</strong> of <strong>${slice.totalPages}</strong></span>
            <button type="button" class="btn-ghost" id="vetapalem-next" ${page >= slice.totalPages ? 'disabled' : ''}>Next</button>
            <label class="chirala-jump">
              Go to
              <input
                type="number"
                id="vetapalem-jump"
                min="1"
                max="${Math.max(1, slice.totalPages)}"
                value="${page}"
                inputmode="numeric"
              />
            </label>
            <button type="button" class="btn-ghost" id="vetapalem-jump-btn">Go</button>
          </div>
        </div>
      </section>
    `

    const searchInput = root.querySelector('#vetapalem-search')
    searchInput?.addEventListener('input', (e) => {
      search = e.target.value
      page = 1
      renderInto(root)
      const again = root.querySelector('#vetapalem-search')
      if (again) {
        again.focus()
        const len = again.value.length
        again.setSelectionRange(len, len)
      }
    })

    root.querySelector('#vetapalem-village')?.addEventListener('change', (e) => {
      villageFilter = e.target.value || 'all'
      page = 1
      renderInto(root)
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

    root.querySelector('#vetapalem-page-size')?.addEventListener('change', (e) => {
      pageSize = Number(e.target.value) || 25
      page = 1
      renderInto(root)
    })

    root.querySelector('#vetapalem-prev')?.addEventListener('click', () => {
      if (page > 1) {
        page -= 1
        renderInto(root)
      }
    })

    root.querySelector('#vetapalem-next')?.addEventListener('click', () => {
      const { totalPages } = pageSlice(filteredRows())
      if (page < totalPages) {
        page += 1
        renderInto(root)
      }
    })

    const jumpInput = root.querySelector('#vetapalem-jump')
    const jumpTo = () => {
      const { totalPages } = pageSlice(filteredRows())
      const raw = Number(jumpInput?.value)
      if (!Number.isFinite(raw)) return
      const next = Math.min(totalPages, Math.max(1, Math.floor(raw)))
      if (next === page) return
      page = next
      renderInto(root)
    }
    root.querySelector('#vetapalem-jump-btn')?.addEventListener('click', jumpTo)
    jumpInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault()
        jumpTo()
      }
    })
  }

  return { renderInto }
}
