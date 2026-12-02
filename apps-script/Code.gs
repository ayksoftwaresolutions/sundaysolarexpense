/**
 * Sunday Solar — Expense Tracker + Chirala Registrations (Apps Script)
 *
 * Paste into the Apps Script project attached to the Spreadsheet owned by
 * sundaypowerprojectspvt@gmail.com.
 *
 * Script Properties (Project Settings → Script properties):
 *   EXPENSE_PASS  — shared team passphrase (expenses only)
 *   SHEET_ID      — Spreadsheet ID (from the Sheet URL)
 *   FOLDER_ID     — Drive folder ID for receipts
 *
 * Tabs:
 *   Expenses              — company expenses (passphrase-gated)
 *   ChiralaRegistrations  — public Chirala form submissions (no passphrase)
 *
 * Deploy → New deployment → Web app
 *   Execute as: Me
 *   Who has access: Anyone
 * After each code change, deploy a NEW version (same URL if editing deployment).
 */

var SHEET_NAME = 'Expenses'
var HEADERS = [
  'id',
  'createdAt',
  'person',
  'amount',
  'date',
  'note',
  'receiptFileId',
  'receiptUrl',
]

var CHIRALA_SHEET_NAME = 'ChiralaRegistrations'
var CHIRALA_HEADERS = [
  'id',
  'createdAt',
  'slNo',
  'name',
  'signeeName',
  'customerNumber',
  'aadhaar',
  'caste',
  'address',
  'mobile',
  'date',
  'location',
  'lat',
  'lng',
]

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON,
  )
}

function getProp_(key) {
  var v = PropertiesService.getScriptProperties().getProperty(key)
  if (!v) {
    throw new Error('Missing Script Property: ' + key)
  }
  return v
}

function checkPass_(pass) {
  var expected = getProp_('EXPENSE_PASS')
  if (!pass || String(pass) !== expected) {
    throw new Error('Invalid passphrase.')
  }
}

function getSpreadsheet_() {
  return SpreadsheetApp.openById(getProp_('SHEET_ID'))
}

function getSheet_() {
  var ss = getSpreadsheet_()
  var sheet = ss.getSheetByName(SHEET_NAME)
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME)
  }
  ensureHeaders_(sheet, HEADERS)
  return sheet
}

function getChiralaSheet_() {
  var ss = getSpreadsheet_()
  var sheet = ss.getSheetByName(CHIRALA_SHEET_NAME)
  if (!sheet) {
    sheet = ss.insertSheet(CHIRALA_SHEET_NAME)
  }
  ensureHeaders_(sheet, CHIRALA_HEADERS)
  return sheet
}

function ensureHeaders_(sheet, headers) {
  var lastCol = Math.max(sheet.getLastColumn(), headers.length)
  var existing = sheet.getRange(1, 1, 1, lastCol).getValues()[0]
  var needs = false
  for (var i = 0; i < headers.length; i++) {
    if (String(existing[i] || '') !== headers[i]) {
      needs = true
      break
    }
  }
  if (needs || sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers])
  }
}

function parseBody_(e) {
  if (!e || e.postData == null || !e.postData.contents) {
    throw new Error('Missing POST body.')
  }
  try {
    return JSON.parse(e.postData.contents)
  } catch (err) {
    throw new Error('Body must be JSON.')
  }
}

function cellStr_(v) {
  if (v === null || v === undefined || v === '') return ''
  return String(v).trim()
}

function normalizeCustomerNumber_(v) {
  return String(v || '')
    .trim()
    .replace(/\s+/g, '')
}

/**
 * GET:
 *   ?action=list&pass=...                 — expenses (passphrase)
 *   ?action=chiralaCompleted              — public completed Chirala consumers (+ lat/lng)
 * Returns { ok: true, ... }
 */
function doGet(e) {
  try {
    e = e || { parameter: {} }
    var action = (e.parameter && e.parameter.action) || 'list'

    if (action === 'chiralaCompleted') {
      return jsonOut_(listChiralaCompleted_())
    }

    var pass = (e.parameter && e.parameter.pass) || ''
    checkPass_(pass)

    if (action !== 'list') {
      return jsonOut_({ ok: false, error: 'Unknown action.' })
    }

    var sheet = getSheet_()
    var values = sheet.getDataRange().getValues()
    if (values.length <= 1) {
      return jsonOut_({ ok: true, rows: [] })
    }

    var headers = values[0]
    var rows = []
    for (var r = 1; r < values.length; r++) {
      var row = values[r]
      var obj = {}
      for (var c = 0; c < headers.length; c++) {
        obj[headers[c]] = row[c]
      }
      // Skip blank trailing rows
      if (!obj.id && !obj.person && !obj.amount) continue
      rows.push({
        id: String(obj.id || ''),
        createdAt: String(obj.createdAt || ''),
        person: String(obj.person || ''),
        amount: Number(obj.amount) || 0,
        date: formatDate_(obj.date),
        note: String(obj.note || ''),
        receiptFileId: String(obj.receiptFileId || ''),
        receiptUrl: String(obj.receiptUrl || ''),
      })
    }

    return jsonOut_({ ok: true, rows: rows })
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err.message || err) })
  }
}

function formatDate_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v)) {
    return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd')
  }
  return String(v || '')
}

function listChiralaCompleted_() {
  var sheet = getChiralaSheet_()
  var values = sheet.getDataRange().getValues()
  var consumerNumbers = []
  var registrations = []
  var seen = {}

  if (values.length <= 1) {
    return { ok: true, consumerNumbers: [], registrations: [] }
  }

  var headers = values[0]
  var idx = {}
  for (var h = 0; h < headers.length; h++) {
    idx[String(headers[h])] = h
  }
  var customerIdx = idx.customerNumber
  if (customerIdx == null) customerIdx = 5
  var latIdx = idx.lat
  var lngIdx = idx.lng
  var locationIdx = idx.location

  for (var r = 1; r < values.length; r++) {
    var row = values[r]
    var num = normalizeCustomerNumber_(row[customerIdx])
    if (!num || seen[num]) continue
    seen[num] = true
    consumerNumbers.push(num)
    registrations.push({
      customerNumber: num,
      lat: latIdx == null ? '' : cellStr_(row[latIdx]),
      lng: lngIdx == null ? '' : cellStr_(row[lngIdx]),
      location: locationIdx == null ? '' : cellStr_(row[locationIdx]),
    })
  }

  return { ok: true, consumerNumbers: consumerNumbers, registrations: registrations }
}

/**
 * POST JSON body:
 *
 * Expenses (passphrase required):
 * {
 *   pass, id, person, amount, date, note,
 *   receiptBase64, receiptMimeType, receiptFileName
 * }
 *
 * Chirala registration (public, no passphrase):
 * {
 *   action: 'chiralaRegister',
 *   id, slNo, name, signeeName, customerNumber,
 *   aadhaar, caste, address, mobile, date,
 *   location, lat, lng
 * }
 * Required: id, customerNumber, name, date.
 * Other consumer columns may be blank (filled from F-zone lookup when available).
 */
function doPost(e) {
  try {
    var body = parseBody_(e)
    var action = String(body.action || '').trim()

    if (action === 'chiralaRegister') {
      return jsonOut_(createChiralaRegistration_(body))
    }

    checkPass_(body.pass)

    var id = String(body.id || '').trim()
    var person = String(body.person || '').trim()
    var amount = Number(body.amount)
    var date = String(body.date || '').trim()
    var note = String(body.note || '').trim()
    var b64 = String(body.receiptBase64 || '')
    var mime = String(body.receiptMimeType || 'image/jpeg')
    var fileName = String(body.receiptFileName || 'receipt.jpg')

    if (!id) throw new Error('id is required.')
    if (!person) throw new Error('person is required.')
    if (!(amount > 0)) throw new Error('amount must be > 0.')
    if (!date) throw new Error('date is required.')

    var sheet = getSheet_()

    // Idempotent: if id already exists, return ok without duplicating.
    var existing = sheet.getDataRange().getValues()
    for (var i = 1; i < existing.length; i++) {
      if (String(existing[i][0]) === id) {
        return jsonOut_({ ok: true, id: id, duplicate: true })
      }
    }

    var fileId = ''
    var receiptUrl = ''
    if (b64) {
      var safePerson = person.replace(/[^\w\- ]+/g, '').replace(/\s+/g, '_')
      var driveName = date + '_' + safePerson + '_' + id + '.jpg'
      var blob = Utilities.newBlob(
        Utilities.base64Decode(b64),
        mime,
        driveName || fileName,
      )
      var folder = DriveApp.getFolderById(getProp_('FOLDER_ID'))
      var file = folder.createFile(blob)
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW)
      fileId = file.getId()
      receiptUrl = 'https://drive.google.com/file/d/' + fileId + '/view'
    }

    var createdAt = new Date().toISOString()
    sheet.appendRow([
      id,
      createdAt,
      person,
      amount,
      date,
      note,
      fileId,
      receiptUrl,
    ])

    return jsonOut_({ ok: true, id: id, receiptUrl: receiptUrl })
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err.message || err) })
  }
}

function createChiralaRegistration_(body) {
  var id = String(body.id || '').trim()
  var slNo = String(body.slNo || '').trim()
  var name = String(body.name || '').trim()
  var signeeName = String(body.signeeName || '').trim()
  var customerNumber = normalizeCustomerNumber_(body.customerNumber)
  var aadhaar = String(body.aadhaar || '')
    .trim()
    .replace(/\s+/g, '')
  var caste = String(body.caste || '').trim()
  var address = String(body.address || '').trim()
  var mobile = String(body.mobile || '')
    .trim()
    .replace(/\s+/g, '')
  var date = String(body.date || '').trim()
  var location = String(body.location || '').trim()
  var lat = String(body.lat || '').trim()
  var lng = String(body.lng || '').trim()

  // Simplified public form: Customer Number + Name (from F-zone lookup) + Date
  // (+ optional location). Other Sheet columns stay in the row and may be blank.
  if (!id) throw new Error('id is required.')
  if (!customerNumber) throw new Error('Customer Number is required.')
  if (!name) throw new Error('Name is required.')
  if (!date) throw new Error('Date is required.')

  var sheet = getChiralaSheet_()
  var existing = sheet.getDataRange().getValues()
  var headers = existing[0] || CHIRALA_HEADERS
  var idIdx = 0
  var customerIdx = 5
  for (var h = 0; h < headers.length; h++) {
    if (String(headers[h]) === 'id') idIdx = h
    if (String(headers[h]) === 'customerNumber') customerIdx = h
  }

  for (var i = 1; i < existing.length; i++) {
    if (String(existing[i][idIdx]) === id) {
      return {
        ok: true,
        id: id,
        customerNumber: customerNumber,
        duplicate: true,
      }
    }
    var existingCustomer = normalizeCustomerNumber_(existing[i][customerIdx])
    if (existingCustomer && existingCustomer === customerNumber) {
      return {
        ok: true,
        id: String(existing[i][idIdx] || id),
        customerNumber: customerNumber,
        duplicate: true,
      }
    }
  }

  var createdAt = new Date().toISOString()
  sheet.appendRow([
    id,
    createdAt,
    slNo,
    name,
    signeeName,
    customerNumber,
    aadhaar,
    caste,
    address,
    mobile,
    date,
    location,
    lat,
    lng,
  ])

  return { ok: true, id: id, customerNumber: customerNumber }
}
