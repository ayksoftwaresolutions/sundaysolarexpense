# Apps Script glue

1. Sign in as `sundaypowerprojectspvt@gmail.com`.
2. Open the **Sunday Solar Expenses** Sheet → **Extensions → Apps Script**.
3. Paste [`Code.gs`](./Code.gs) and save.
4. Ensure tabs exist (or let the script create them):
   - **`Expenses`** — company expenses
   - **`ChiralaRegistrations`** — public Chirala form rows (`location`, `lat`, `lng` after form GPS fields)
5. Set Script Properties: `EXPENSE_PASS`, `SHEET_ID`, `FOLDER_ID`.
6. Deploy as Web app: **Execute as Me**, **Anyone**.
   - After editing `Code.gs`, use **Manage deployments → Edit → New version** (keeps the same `/exec` URL). Required for new Sheet columns.
7. Put the `/exec` URL into `../src/config.js` → `APPS_SCRIPT_URL` (only if the URL changed).

Full steps + Chirala column layout: [../README.md](../README.md).
