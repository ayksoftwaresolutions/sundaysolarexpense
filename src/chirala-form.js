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

    const runLookup = () => applyLookup(form)
    customerInput?.addEventListener('blur', runLookup)
    customerInput?.addEventListener('change', runLookup)
    customerInput?.addEventListener('input', () => {
      // Debounced light lookup while typing longer numbers
      const v = String(customerInput.value || '').replace(/\s+/g, '')
      if (v.length >= 10) applyLookup(form)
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
        const hint = form.querySelector('#chirala-lookup-hint')
        if (hint) {
          hint.hidden = true
          hint.textContent = ''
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
