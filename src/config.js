/**
 * Sunday Solar Expense Tracker — frontend config
 *
 * Edit TEAM_NAMES here when members change. Passphrase is NEVER committed:
 * each person unlocks in the browser; Apps Script checks EXPENSE_PASS
 * (Script Properties). See README.md.
 */

/** Paste the Apps Script web-app URL after deploy (ends with /exec). */
export const APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbw7GE6nArmUc49WQXRa_j73vSCcxFah7DEnoTwdztTY0sZxarymK9W1sRdWGm8EuodTLw/exec'

/** Display currency label (amounts are plain numbers in the Sheet). */
export const CURRENCY = 'Rs'

/** Person dropdown — exactly these four. Edit this array if membership changes. */
export const TEAM_NAMES = ['Yashwanth', 'Sandeep', 'Ashok', 'Ramesh', 'Chenchi Reddy']

/** sessionStorage key after successful unlock this tab session */
export const SESSION_UNLOCK_KEY = 'ss_expense_unlocked'

/** sessionStorage key for the passphrase used on API calls this session */
export const SESSION_PASS_KEY = 'ss_expense_pass'
