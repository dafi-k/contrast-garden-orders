/**
 * קטלוג הזמנות ריהוט גן ומרפסת - קוד השרת
 * Google Apps Script, מחובר לגיליון (תוספים > Apps Script מתוך הגיליון)
 *
 * אחרי כל שינוי בקוד הזה: פריסה > ניהול פריסות > עיפרון > גרסה: גרסה חדשה > פריסה
 *
 * עקרונות:
 * - מהאתר מתקבלים רק מזהים וכמויות. מחירים וסכומים מחושבים כאן, לפי הגיליון בלבד.
 * - אין כמויות מלאי. "במלאי" ו"מוצג" הם מתגים ידניים, ונבדקים שוב ברגע השליחה.
 *   אם פריט אחד לא זמין - שום דבר לא נכתב.
 * - אין הגבלה על מספר הזמנות לטלפון. "מזהה בקשה" מונע כפילות כשהאתר שולח שוב אחרי ניתוק.
 * - כשל במייל לא מבטל הזמנה. הסטטוס נרשם בעמודה "סטטוס מייל".
 */

// ---------- שמות הלשוניות ----------
var SH = {
  PRODUCTS: 'מוצרים',
  ORDERS:   'הזמנות',
  ITEMS:    'פריטי הזמנה',
  LOG:      'יומן שינויים',
  SETTINGS: 'הגדרות'
};

var HEADERS = {};
HEADERS[SH.PRODUCTS] = ['מזהה', 'קבוצה', 'קוד', 'מק"ט', 'שם', 'תיאור מורחב', 'צבע', 'מחיר', 'מתנה', 'תמונה', 'במלאי', 'מוצג', 'סדר'];
HEADERS[SH.ORDERS] = ['מספר הזמנה', 'תאריך', 'שם מלא', 'כתובת', 'ישוב', 'טלפון', 'הערות להזמנה', 'סה"כ', 'סטטוס', 'סטטוס מייל',
  'קובץ Excel', 'הערות צוות', 'מזהה בקשה'];
HEADERS[SH.ITEMS] = ['מספר הזמנה', 'תאריך', 'שם מלא', 'מזהה', 'קוד', 'מק"ט', 'שם', 'צבע', 'מתנה', 'כמות', 'מחיר יחידה',
  'סה"כ שורה', 'סטטוס הזמנה'];
HEADERS[SH.LOG] = ['תאריך', 'מי', 'מזהה', 'קוד', 'שדה', 'ערך ישן', 'ערך חדש'];

// עמודות שנשמרות תמיד כטקסט (שלא ייעלם אפס בהתחלה, ומק"ט לא יהפוך למספר או לתאריך)
var TEXT_COLS = ['מספר הזמנה', 'טלפון', 'מזהה', 'קוד', 'מק"ט', 'מזהה בקשה'];
var DATE_FMT = 'dd/MM/yyyy HH:mm';

var SITE_NAME = 'קטלוג הזמנות ריהוט גן ומרפסת';
var DEFAULT_SETTINGS = [
  ['נמעני מייל צוות', '', 'כתובות מופרדות בפסיק'],
  ['פתוח להזמנות', 'לא', 'כן / לא. כש"לא" - רק הזמנות בדיקה עם קוד בדיקה'],
  ['קוד בדיקה', '', 'לשליחת הזמנות בדיקה: לפתוח את האתר עם ?test=הקוד. למחוק את הערך אחרי הבדיקות'],
  ['תיקיית קבצים', '', 'מזהה תיקיית Drive לקובצי ה-Excel של ההזמנות (נוצרת אוטומטית)'],
  ['שם האתר', SITE_NAME, 'מופיע כשם השולח וככותרת במייל וב-Excel']
];

var HEADER_COLOR = '#5C6B3A'; // ירוק זית
var TZ = 'Asia/Jerusalem';
var ST = { NEW: 'חדשה', PAID: 'שולמה', SUPPLIER: 'נשלחה לספק', SUPPLIED: 'סופקה', CANCELLED: 'בוטלה' };
var STATUS_LIST = [ST.NEW, ST.PAID, ST.SUPPLIER, ST.SUPPLIED, ST.CANCELLED];
var MAIL = { PENDING: 'ממתין', SENT: 'נשלח', FAILED: 'לא נשלח' };
// כתובת האתר הציבורי - ממנה נלקחות תמונות מוקטנות (pic/thumbs) למייל ול-Excel, ורשימת המוצרים לייבוא הראשון
var SITE_URL = 'https://dafi-k.github.io/contrast-garden-orders/';
var XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
var WATCHDOG_MINUTES = 2; // אחרי כמה דקות ב"ממתין" השרת שולח את המייל בעצמו
var MAX_QTY = 999;
var PRICE_NOTE = 'המחירים כוללים מע"מ ואינם כוללים משלוח והרכבה. משלוח והרכבה בתיאום עם נציג.';

// =====================================================================
// הקמה (להריץ מהעורך - בטוח להריץ שוב, לא משכפל ולא מוחק נתונים)
// =====================================================================
function setupSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  // שומרים את מזהה הגיליון, כדי שאפליקציית האינטרנט תפתח אותו לפי מזהה (openById)
  PropertiesService.getScriptProperties().setProperty('SHEET_ID', ss.getId());
  SpreadsheetApp.openById(ss.getId()); // מבקש את הרשאת הגיליונות המלאה כבר עכשיו
  ss.setSpreadsheetLocale('iw_IL');
  [SH.PRODUCTS, SH.ORDERS, SH.ITEMS, SH.LOG].forEach(function (name) {
    var sh = ss.getSheetByName(name) || ss.insertSheet(name);
    if (sh.getLastRow() === 0) sh.getRange(1, 1, 1, HEADERS[name].length).setValues([HEADERS[name]]);
    ensureHeaders_(sh, HEADERS[name]);
    styleSheet_(sh);
    // הכותרות נקראות ישירות מהלשונית: לשונית שנוצרה הרגע עוד לא נראית דרך openById עד flush
    var head = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getValues()[0];
    formatCols_(sh, head, 2, sh.getMaxRows() - 1);
  });

  var st = ss.getSheetByName(SH.SETTINGS) || ss.insertSheet(SH.SETTINGS);
  if (st.getLastRow() === 0) st.getRange(1, 1, 1, 3).setValues([['הגדרה', 'ערך', 'הסבר']]);
  var firstRun = st.getLastRow() < 2;
  ensureSettings_(st);
  styleSheet_(st);
  SpreadsheetApp.flush(); // מכאן והלאה הקוד קורא דרך openById, שיראה את כל הלשוניות החדשות
  ['Sheet1', 'גיליון1'].forEach(function (n) {
    var s = ss.getSheetByName(n);
    if (s && s.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(s);
  });
  // קוד בדיקה נוצר רק בהקמה הראשונה. אם מחקו אותו אחרי הבדיקות - הרצה חוזרת לא מחזירה אותו.
  if (firstRun) setSetting_('קוד בדיקה', 'test' + Math.floor(100000 + Math.random() * 900000));

  var added = importProducts_();
  getFilesFolder_(); // יוצר את התיקייה ב-Drive אם צריך (ומבקש הרשאת Drive)
  var s = getSettings_();
  Logger.log('הגיליון מוכן. מוצרים בלשונית: ' + readTable_(SH.PRODUCTS).rows.length + (added ? ' (יובאו עכשיו: ' + added + ')' : ' (לא יובא דבר, הלשונית כבר מלאה)'));
  Logger.log('פתוח להזמנות: ' + s['פתוח להזמנות'] + ' | קוד בדיקה: ' + (s['קוד בדיקה'] || '(אין)'));
  Logger.log('נמעני צוות: ' + (s['נמעני מייל צוות'] || '(ריק - למלא בלשונית הגדרות)'));
}

// ייבוא חד-פעמי של המוצרים. רץ רק כשהלשונית ריקה, כדי שלעולם לא ידרוס מחירים שעודכנו בגיליון.
function importProducts_() {
  var t = readTable_(SH.PRODUCTS);
  if (t.rows.length) return 0;
  var res = UrlFetchApp.fetch(SITE_URL + 'data/products.json', { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('רשימת המוצרים לא נטענה מהאתר (קוד ' + res.getResponseCode() + '). להריץ שוב בעוד דקה.');
  var list = JSON.parse(res.getContentText('UTF-8')).products;
  appendRows_(t, list.map(function (p) {
    return rowFor_(t, { 'מזהה': p.id, 'קבוצה': p.group, 'קוד': p.code, 'מק"ט': p.sku, 'שם': p.name, 'תיאור מורחב': p.desc, 'צבע': p.color,
      'מחיר': p.price, 'מתנה': p.gift, 'תמונה': p.img, 'במלאי': 'כן', 'מוצג': 'כן', 'סדר': p.order });
  }));
  return list.length;
}

function ensureHeaders_(sh, headers) {
  var lc = Math.max(sh.getLastColumn(), 1);
  var cur = sh.getRange(1, 1, 1, lc).getValues()[0].map(function (h) { return String(h).trim(); });
  headers.forEach(function (h) {
    if (cur.indexOf(h) >= 0) return;
    cur.push(h);
    if (cur.length > sh.getMaxColumns()) sh.insertColumnAfter(sh.getMaxColumns());
    sh.getRange(1, cur.length).setValue(h);
  });
}

function ensureSettings_(st) {
  var vals = st.getDataRange().getValues();
  var have = vals.map(function (r) { return String(r[0]).trim(); });
  DEFAULT_SETTINGS.forEach(function (d) {
    if (have.indexOf(d[0]) < 0) st.appendRow(d);
  });
}

function styleSheet_(sh) {
  sh.setRightToLeft(true);
  sh.setFrozenRows(1);
  var lc = Math.max(sh.getLastColumn(), 1);
  sh.getRange(1, 1, 1, lc).setBackground(HEADER_COLOR).setFontColor('#ffffff').setFontWeight('bold');
}

// בדיקת החשבון והמכסה היומית של מיילים (להריץ מהעורך ולקרוא ביומן הביצוע)
function checkAccount() {
  var email = Session.getEffectiveUser().getEmail();
  var isGmail = /@gmail\.com$/i.test(email);
  Logger.log('הסקריפט רץ מהחשבון: ' + email);
  Logger.log('סוג חשבון: ' + (isGmail ? 'Gmail רגיל - עד 100 נמענים ביום' : 'Workspace - עד 1,500 נמענים ביום'));
  Logger.log('נמענים שנותרו היום: ' + MailApp.getRemainingDailyQuota());
  Logger.log('מיילים של הזמנות שנשלחו היום: ' + mailCountToday_());
}

// =====================================================================
// כלי עזר
// =====================================================================
function ss_() {
  var id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  if (!id) throw new Error('צריך להריץ פעם אחת את setupSheet מהעורך');
  return SpreadsheetApp.openById(id);
}

function readTable_(name) {
  var sh = ss_().getSheetByName(name);
  if (!sh) throw new Error('חסרה לשונית: ' + name);
  var values = sh.getDataRange().getValues();
  var head = values.shift() || [];
  var col = {};
  head.forEach(function (h, i) { col[String(h).trim()] = i; });
  return { sheet: sh, head: head, col: col, rows: values };
}

// שורה חדשה לפי שמות העמודות בגיליון (לא תלוי בסדר העמודות)
function rowFor_(t, obj) {
  var row = t.head.map(function () { return ''; });
  for (var k in obj) { if (t.col[k] !== undefined) row[t.col[k]] = obj[k]; }
  return row;
}

function formatCols_(sh, head, start, n) {
  head.forEach(function (h, i) {
    h = String(h).trim();
    var fmt = TEXT_COLS.indexOf(h) >= 0 ? '@' : h === 'תאריך' ? DATE_FMT : '';
    if (fmt) sh.getRange(start, i + 1, n, 1).setNumberFormat(fmt);
  });
}

function appendRows_(t, rows) {
  if (!rows.length) return;
  var start = t.sheet.getLastRow() + 1, missing = start + rows.length - 1 - t.sheet.getMaxRows();
  if (missing > 0) t.sheet.insertRowsAfter(t.sheet.getMaxRows(), missing + 200); // לשונית חדשה מתחילה עם 1,000 שורות
  formatCols_(t.sheet, t.head, start, rows.length); // לפני הכתיבה, כדי שטקסט לא יהפוך למספר
  t.sheet.getRange(start, 1, rows.length, t.head.length).setValues(rows);
}

function getSettings_() {
  var t = readTable_(SH.SETTINGS), s = {};
  t.rows.forEach(function (r) { if (r[0] !== '') s[String(r[0]).trim()] = r[1]; });
  return s;
}

function setSetting_(key, value) {
  var t = readTable_(SH.SETTINGS);
  for (var i = 0; i < t.rows.length; i++) {
    if (String(t.rows[i][0]).trim() === key) { t.sheet.getRange(i + 2, 2).setValue(value); return; }
  }
  t.sheet.appendRow([key, value, '']);
}

function isYes_(v) { return v === true || String(v).trim() === 'כן'; }
function normPhone_(v) {
  var d = String(v || '').replace(/\D/g, '').replace(/^(00)?972/, '0').replace(/^00/, '0');
  return d.length === 9 && d.charAt(0) !== '0' ? '0' + d : d;
}
function round2_(n) { return Math.round(n * 100) / 100; }
// אגורות מוצגות רק כשיש
function money_(n) {
  n = round2_(n);
  if (n % 1 === 0) return '₪' + n.toLocaleString('en-US');
  var p = n.toFixed(2).split('.');
  return '₪' + p[0].replace(/\B(?=(\d{3})+$)/g, ',') + '.' + p[1];
}
function cleanText_(v, max) { return String(v === undefined || v === null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max); }
// טקסט ארוך: שומר מעברי שורה
function cleanNote_(v, max) {
  return String(v === undefined || v === null ? '' : v).replace(/\r\n?/g, '\n').replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
}
// טקסט חופשי לתא: הגרש בהתחלה אומר לגיליון לשמור כטקסט (מק"ט 00123 או 12-5 לא הופך למספר/תאריך, ו-"=" לא הופך לנוסחה)
function textCell_(v) { var s = String(v === undefined || v === null ? '' : v); return s ? "'" + s : ''; }
function esc_(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
function now_() { return new Date(); }
function fmtDate_(d) { return Utilities.formatDate(d, TZ, 'dd/MM/yyyy HH:mm'); }

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// =====================================================================
// קטלוג
// =====================================================================
// מפת מוצרים לפי מזהה. i = אינדקס השורה בגיליון
function productMap_(t) {
  var c = t.col, map = {};
  t.rows.forEach(function (r, i) {
    var id = String(r[c['מזהה']] || '').trim();
    if (!id || map[id]) return;
    map[id] = {
      i: i, id: id, group: String(r[c['קבוצה']] || ''), code: String(r[c['קוד']]), sku: String(r[c['מק"ט']]),
      name: String(r[c['שם']]), desc: String(r[c['תיאור מורחב']] || ''), color: String(r[c['צבע']] || ''),
      price: round2_(Number(r[c['מחיר']])) || 0, gift: String(r[c['מתנה']] || ''), img: String(r[c['תמונה']] || ''),
      inStock: isYes_(r[c['במלאי']]), shown: isYes_(r[c['מוצג']]), order: Number(r[c['סדר']]) || 0
    };
  });
  return map;
}
function getP_(pm, id) { return Object.prototype.hasOwnProperty.call(pm, id) ? pm[id] : null; }
function productList_(pm) {
  return Object.keys(pm).map(function (id) { return pm[id]; }).sort(function (a, b) { return a.order - b.order || a.i - b.i; });
}
// מוצג ללקוח: רק "מוצג" = כן, ועם מחיר תקין
function isPublic_(P) { return !!P && P.shown && P.price > 0; }

function getCatalog_() {
  var s = getSettings_();
  var products = productList_(productMap_(readTable_(SH.PRODUCTS))).filter(isPublic_).map(function (P) {
    return { id: P.id, group: P.group, code: P.code, sku: P.sku, name: P.name, desc: P.desc, color: P.color, price: P.price,
      gift: P.gift, img: P.img, inStock: P.inStock, order: P.order };
  });
  return { ok: true, open: isYes_(s['פתוח להזמנות']), products: products, time: new Date().toISOString() };
}

// =====================================================================
// שליחת הזמנה
// =====================================================================
function cleanCustomer_(c) {
  c = c || {};
  var out = { name: cleanText_(c.name, 100), address: cleanText_(c.address, 200), town: cleanText_(c.town, 100),
    phone: normPhone_(c.phone), note: cleanNote_(c.note, 500) };
  if (out.name.length < 2) return { error: 'חסר שם מלא' };
  if (out.address.length < 2) return { error: 'חסרה כתובת' };
  if (out.town.length < 2) return { error: 'חסר ישוב' };
  if (!/^05\d{8}$/.test(out.phone)) return { error: 'מספר הטלפון הנייד לא תקין' };
  return out;
}

// שורות מהאתר: [{id, qty}] - רק מזהים וכמויות. כל שדה אחר (כמו מחיר) לא נקרא.
function cleanLines_(lines) {
  if (!Array.isArray(lines) || !lines.length) return { error: 'העגלה ריקה' };
  if (lines.length > 300) return { error: 'יותר מדי שורות בהזמנה' };
  var out = [], byId = {};
  for (var i = 0; i < lines.length; i++) {
    var l = lines[i] || {}, id = String(l.id || '').trim().slice(0, 40), qty = l.qty;
    if (!id) return { error: 'פריט לא תקין' };
    if (typeof qty !== 'number' || !(qty >= 1 && qty <= MAX_QTY && Math.floor(qty) === qty)) return { error: 'כמות לא תקינה' };
    var prev = getP_(byId, id);
    if (prev) {
      prev.qty += qty;
      if (prev.qty > MAX_QTY) return { error: 'כמות לא תקינה' };
    } else { byId[id] = { id: id, qty: qty }; out.push(byId[id]); }
  }
  return { lines: out };
}

// מספר הזמנה: מונה שמור (ולא מספר השורות), כך שמחיקת שורה בגיליון לא יוצרת מספר כפול. רק בתוך נעילה.
function nextSeq_(o) {
  var props = PropertiesService.getScriptProperties(), n = Number(props.getProperty('ORDER_SEQ') || 0);
  o.rows.forEach(function (r) {
    var m = String(r[o.col['מספר הזמנה']]).match(/-(\d+)$/);
    if (m) n = Math.max(n, Number(m[1]));
  });
  n++;
  props.setProperty('ORDER_SEQ', String(n));
  return n < 1000 ? ('00' + n).slice(-3) : String(n);
}

function submitOrder_(p) {
  var c = cleanCustomer_(p.customer);
  if (c.error) return { ok: false, code: 'invalid', error: c.error };
  var cl = cleanLines_(p.lines);
  if (cl.error) return { ok: false, code: 'invalid', error: cl.error };
  var reqId = String(p.requestId || '');
  if (!/^[A-Za-z0-9-]{16,64}$/.test(reqId)) return { ok: false, code: 'invalid', error: 'חסר מזהה בקשה. יש לרענן את הדף ולנסות שוב.' };

  return withLock_(function () {
    // 1. אותה בקשה כבר נקלטה (התשובה הקודמת לא הגיעה לאתר) - מחזירים את ההזמנה הקיימת
    var o = readTable_(SH.ORDERS), oc = o.col;
    for (var i = 0; i < o.rows.length; i++) {
      if (String(o.rows[i][oc['מזהה בקשה']]) === reqId) return savedOrder_(o.rows[i], oc);
    }

    // 2. האתר פתוח?
    var s = getSettings_(), testCode = String(s['קוד בדיקה'] || '').trim();
    var isTest = !!testCode && String(p.testCode || '').trim() === testCode;
    if (!isYes_(s['פתוח להזמנות']) && !isTest) return { ok: false, code: 'closed', error: 'שליחת הזמנות סגורה כרגע.' };

    // 3. כל פריט עדיין "מוצג" ו"במלאי"?
    var pm = productMap_(readTable_(SH.PRODUCTS));
    var bad = cl.lines.filter(function (l) { var P = getP_(pm, l.id); return !isPublic_(P) || !P.inStock; });
    if (bad.length) {
      return { ok: false, code: 'unavailable', error: 'חלק מהפריטים כבר לא זמינים. ההזמנה לא נשלחה.',
        items: bad.map(function (l) {
          var P = getP_(pm, l.id);
          return { id: l.id, name: P ? P.name : l.id, code: P ? P.code : l.id, reason: isPublic_(P) ? 'out' : 'hidden' };
        }) };
    }

    // 4. מחירים וסכומים - רק מהגיליון
    var total = 0;
    var lines = cl.lines.map(function (l) {
      var x = line_(pm[l.id], l.qty, pm[l.id].price);
      total += x.subtotal;
      return x;
    });
    total = round2_(total);

    // 5. כתיבה. קודם הפריטים ובסוף שורת ההזמנה: אם משהו נכשל באמצע אין הזמנה חלקית, והאתר יכול לשלוח שוב.
    var it = readTable_(SH.ITEMS), now = now_();
    var orderId = (isTest ? 'TEST-' : 'GM-') + Utilities.formatDate(now, TZ, 'yyMMdd') + '-' + nextSeq_(o);
    appendRows_(it, lines.map(function (l) {
      return rowFor_(it, { 'מספר הזמנה': orderId, 'תאריך': now, 'שם מלא': textCell_(c.name), 'מזהה': l.id, 'קוד': l.code, 'מק"ט': l.sku,
        'שם': textCell_(l.name), 'צבע': textCell_(l.color), 'מתנה': textCell_(l.gift), 'כמות': l.qty, 'מחיר יחידה': l.price,
        'סה"כ שורה': l.subtotal, 'סטטוס הזמנה': ST.NEW });
    }));
    appendRows_(o, [rowFor_(o, { 'מספר הזמנה': orderId, 'תאריך': now, 'שם מלא': textCell_(c.name), 'כתובת': textCell_(c.address),
      'ישוב': textCell_(c.town), 'טלפון': c.phone, 'הערות להזמנה': textCell_(c.note), 'סה"כ': total, 'סטטוס': ST.NEW,
      'סטטוס מייל': MAIL.PENDING, 'הערות צוות': isTest ? 'הזמנת בדיקה' : '', 'מזהה בקשה': reqId })]);
    return { ok: true, orderId: orderId, test: isTest, date: fmtDate_(now), customer: c, total: total, lines: lines };
  });
}

// תשובה להזמנה שכבר שמורה (ניסיון חוזר עם אותו מזהה בקשה)
function savedOrder_(r, c) {
  var id = String(r[c['מספר הזמנה']]);
  return { ok: true, already: true, orderId: id, test: id.indexOf('TEST-') === 0, date: String(cellVal_(r[c['תאריך']])),
    customer: { name: String(r[c['שם מלא']]), address: String(r[c['כתובת']]), town: String(r[c['ישוב']]), phone: normPhone_(r[c['טלפון']]),
      note: String(r[c['הערות להזמנה']] || '') },
    total: Number(r[c['סה"כ']]) || 0, lines: orderLines_(id) };
}

// =====================================================================
// שורות תצוגה של הזמנה (אתר, Excel, מייל, מסכי ניהול)
// =====================================================================
function line_(P, qty, price) {
  return { id: P.id, code: P.code, sku: P.sku, name: P.name, desc: P.desc, color: P.color, gift: P.gift, img: P.img,
    qty: qty, price: price, subtotal: round2_(price * qty) };
}
// { מספר הזמנה: [שורות] }. מחיר, שם, צבע ומתנה - כפי שנשמרו בהזמנה. התיאור והתמונה - מלשונית המוצרים.
function itemsByOrder_(pm) {
  var it = readTable_(SH.ITEMS), c = it.col, out = {};
  it.rows.forEach(function (r) {
    var orderId = String(r[c['מספר הזמנה']] || '');
    if (!orderId) return;
    var id = String(r[c['מזהה']]), P = getP_(pm, id) || {};
    (out[orderId] = out[orderId] || []).push(line_({ id: id, code: String(r[c['קוד']]), sku: String(r[c['מק"ט']]), name: String(r[c['שם']]),
      desc: P.desc || '', color: String(r[c['צבע']] || ''), gift: String(r[c['מתנה']] || ''), img: P.img || '' },
      Number(r[c['כמות']]) || 0, Number(r[c['מחיר יחידה']]) || 0));
  });
  return out;
}
function orderLines_(orderId) { return itemsByOrder_(productMap_(readTable_(SH.PRODUCTS)))[orderId] || []; }
function imgFiles_(lines) {
  var files = [];
  lines.forEach(function (l) { if (l.img && files.indexOf(l.img) < 0) files.push(l.img); });
  return files;
}
function thumbName_(img) { return String(img || '').replace(/\.[a-z0-9]+$/i, '') + '.jpg'; }
function thumbUrl_(img) { return SITE_URL + 'pic/thumbs/' + encodeURIComponent(thumbName_(img)); }

// =====================================================================
// מייל (בקשה נפרדת - כשל כאן לא מבטל את ההזמנה)
// =====================================================================
// "תפיסת" שליחה של הזמנה - כדי שהאתר, ניסיון חוזר והגיבוי האוטומטי לא ישלחו אותו מייל פעמיים במקביל
function claimMail_(orderId) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return false;
  try {
    var cache = CacheService.getScriptCache(), k = 'mailclaim-' + orderId;
    if (cache.get(k)) return false;
    cache.put(k, '1', 300);
    return true;
  } finally { lock.releaseLock(); }
}
function releaseMail_(orderId) { CacheService.getScriptCache().remove('mailclaim-' + orderId); }
function findOrder_(orderId) {
  var o = readTable_(SH.ORDERS), c = o.col;
  for (var i = 0; i < o.rows.length; i++) {
    if (String(o.rows[i][c['מספר הזמנה']]) === String(orderId)) return { t: o, i: i, row: o.rows[i], c: c };
  }
  return null;
}

function setOrderField_(f, field, value) {
  f.t.sheet.getRange(f.i + 2, f.c[field] + 1).setValue(value);
}

function getFilesFolder_() {
  var s = getSettings_(), id = String(s['תיקיית קבצים'] || '').trim();
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  var folder = DriveApp.createFolder('הזמנות ריהוט גן ומרפסת - קבצים');
  setSetting_('תיקיית קבצים', folder.getId());
  return folder;
}


// הבקשה מהאתר אחרי שההזמנה נשמרה. השרת בונה את ה-Excel ושולח.
function sendOrderEmail_(p) {
  var f = findOrder_(p.orderId);
  if (!f) return { ok: false, error: 'הזמנה לא נמצאה' };
  if (normPhone_(f.row[f.c['טלפון']]) !== normPhone_(p.phone)) return { ok: false, error: 'פרטי ההזמנה לא תואמים' };
  // שליחה אחרת של אותה הזמנה כבר רצה (ניסיון קודם שהתשובה שלו לא הגיעה, או הגיבוי האוטומטי)
  if (!claimMail_(p.orderId)) return { ok: true, emailed: false, pending: true };
  try {
    // קוראים את הסטטוס שוב אחרי התפיסה: ייתכן שהמייל נשלח בדיוק בינתיים
    f = findOrder_(p.orderId);
    if (String(f.row[f.c['סטטוס מייל']]).indexOf(MAIL.SENT) === 0) return { ok: true, emailed: true, already: true };
    return { ok: true, emailed: sendEmailForOrder_(p.orderId).ok };
  } finally { releaseMail_(p.orderId); }
}

// קובץ ה-Excel של ההזמנה ב-Drive. אם אין (למשל האתר לא הספיק להעלות) - השרת בונה אותו מהגיליון ושומר.
function ensureOrderXlsx_(f, orderId) {
  var url = String(f.row[f.c['קובץ Excel']] || '');
  var m = url.match(/[-\w]{25,}/);
  if (m) { try { return DriveApp.getFileById(m[0]); } catch (e) { /* הקובץ נמחק - בונים מחדש */ } }
  var file = getFilesFolder_().createFile(buildOrderXlsx_(orderId));
  setOrderField_(f, 'קובץ Excel', file.getUrl());
  f.row[f.c['קובץ Excel']] = file.getUrl();
  return file;
}

// שולח את מייל ההזמנה לצוות ומעדכן "סטטוס מייל". משמש גם לשליחה חוזרת ולגיבוי האוטומטי.
function sendEmailForOrder_(orderId, via) {
  var f = findOrder_(orderId);
  if (!f) return { ok: false, error: 'הזמנה לא נמצאה' };
  var c = f.c, r = f.row, s = getSettings_();
  try {
    var staff = String(s['נמעני מייל צוות'] || '').split(/[,;\s]+/).filter(function (x) { return /@/.test(x); });
    if (!staff.length) throw new Error('אין נמענים בלשונית הגדרות');
    if (MailApp.getRemainingDailyQuota() < staff.length) throw new Error('מכסת המיילים היומית נגמרה');

    var attachments = [], xlsxNote = '';
    try { attachments.push(ensureOrderXlsx_(f, orderId).getBlob()); }
    catch (e) { xlsxNote = ' (בלי Excel: ' + String(e && e.message || e).slice(0, 80) + ')'; }

    var isTest = String(orderId).indexOf('TEST-') === 0, site = s['שם האתר'] || SITE_NAME;
    var inline = {}; // תמונות מוקטנות בתוך המייל (cid:) - Gmail לא חוסם אותן כמו קישור חיצוני
    var html = buildEmailHtml_(orderId, f, isTest, inline, site);
    var opts = { to: staff.join(','), subject: (isTest ? '[בדיקה] ' : '') + 'הזמנת ריהוט גן ' + orderId + ' - ' + r[c['שם מלא']] + ' (' + r[c['ישוב']] + ')',
      htmlBody: html, name: site, attachments: attachments };
    if (Object.keys(inline).length) opts.inlineImages = inline;
    MailApp.sendEmail(opts);
    bumpMailCount_(staff.length);
    setOrderField_(f, 'סטטוס מייל', MAIL.SENT + ' ' + fmtDate_(now_()) + (via ? ' (' + via + ')' : '') + xlsxNote);
    return { ok: true, attached: attachments.length > 0 };
  } catch (err) {
    var msg = String(err && err.message || err);
    setOrderField_(f, 'סטטוס מייל', MAIL.FAILED + ': ' + msg);
    return { ok: false, error: msg };
  }
}

function orderInfo_(r, c) {
  return [['שם מלא', r[c['שם מלא']]], ['טלפון', normPhone_(r[c['טלפון']])], ['כתובת', r[c['כתובת']]], ['ישוב', r[c['ישוב']]],
    ['תאריך הזמנה', cellVal_(r[c['תאריך']])]].map(function (kv) { return [kv[0], String(kv[1])]; });
}

// inline: אובייקט שמתמלא בתמונות המוקטנות { img0: blob, ... } ל-MailApp inlineImages
function buildEmailHtml_(orderId, f, isTest, inline, site) {
  var c = f.c, r = f.row, lines = orderLines_(orderId), files = imgFiles_(lines), thumbs = fetchThumbs_(files), cid = {};
  files.forEach(function (im, i) {
    if (!thumbs[im]) return;
    cid[im] = 'img' + i;
    inline[cid[im]] = Utilities.newBlob(thumbs[im], 'image/jpeg', thumbName_(im));
  });
  var td = 'padding:8px 10px;border-bottom:1px solid #E6DDC8;text-align:right;vertical-align:middle;';
  var rows = lines.map(function (l) {
    // תמונה שלא נטענה פשוט לא מוצגת (בלי קישור חיצוני)
    var pic = cid[l.img] ? '<img src="cid:' + cid[l.img] + '" width="80" height="60" alt="" style="width:80px;height:60px;border:1px solid #E6DDC8;border-radius:6px;vertical-align:middle">' : '';
    return '<tr><td style="' + td + '">' + pic + '</td><td style="' + td + '"><b>' + esc_(l.code) + ' - ' + esc_(l.name) + '</b>' +
      (l.color ? ' · ' + esc_(l.color) : '') +
      (l.desc && l.desc !== l.name ? '<br><span style="color:#6E6A5E;font-size:12px">' + esc_(l.desc) + '</span>' : '') +
      '<br><span style="color:#6E6A5E;font-size:12px">מק&quot;ט: <span dir="ltr">' + esc_(l.sku) + '</span></span>' +
      (l.gift ? '<br><span style="color:#C0663F;font-size:13px"><b>במתנה:</b> ' + esc_(l.gift) + '</span>' : '') +
      '</td><td style="' + td + 'text-align:center">' + esc_(l.qty) + '</td><td style="' + td + '">' + money_(l.price) +
      '</td><td style="' + td + 'font-weight:bold">' + money_(l.subtotal) + '</td></tr>';
  }).join('');
  var note = String(r[c['הערות להזמנה']] || '');
  return '<div dir="rtl" style="font-family:Arial,sans-serif;color:#2F3A26;max-width:680px">' +
    (isTest ? '<div style="background:#F8E4DA;color:#B23A2E;padding:10px;border-radius:8px;margin-bottom:10px;font-weight:bold">הזמנת בדיקה - לא להעביר לביצוע</div>' : '') +
    '<div style="background:#5C6B3A;color:#fff;padding:18px;border-radius:10px;text-align:center">' +
    '<div style="font-size:22px;font-weight:bold">' + esc_(site) + '</div><div style="margin-top:4px">הזמנה ' + esc_(orderId) + '</div></div>' +
    '<table style="margin:16px 0;font-size:14px">' + orderInfo_(r, c).map(function (kv) {
      return '<tr><td style="padding:3px 0;color:#6E6A5E;width:110px">' + kv[0] + ':</td><td style="padding:3px 0"><b>' + esc_(kv[1]) + '</b></td></tr>';
    }).join('') + '</table>' +
    (note ? '<div style="background:#F4EBD6;border-radius:8px;padding:10px 14px;margin-bottom:14px;font-size:14px"><b>הערות להזמנה:</b><br>' + esc_(note).replace(/\n/g, '<br>') + '</div>' : '') +
    '<table style="width:100%;border-collapse:collapse;font-size:14px;border:1px solid #E6DDC8">' +
    '<tr style="background:#5C6B3A;color:#fff"><th style="padding:8px 10px"></th><th style="padding:8px 10px;text-align:right">פריט</th><th style="padding:8px 10px">כמות</th><th style="padding:8px 10px;text-align:right">מחיר</th><th style="padding:8px 10px;text-align:right">סה"כ</th></tr>' +
    rows + '</table>' +
    '<div style="margin-top:14px;padding:12px 16px;border:1px solid #E6DDC8;border-radius:10px;font-size:16px"><b>סה"כ הזמנה: ' + money_(Number(r[c['סה"כ']]) || 0) + '</b></div>' +
    '<p style="font-size:13px;color:#6E6A5E;margin-top:12px">' + esc_(PRICE_NOTE) + '</p></div>';
}

function mailKey_() { return 'mail-' + Utilities.formatDate(now_(), TZ, 'yyyyMMdd'); }
function mailCountToday_() { return Number(PropertiesService.getScriptProperties().getProperty(mailKey_()) || 0); }
function bumpMailCount_(n) {
  var props = PropertiesService.getScriptProperties();
  props.setProperty(mailKey_(), String(mailCountToday_() + n));
}

// שליחה חוזרת של כל המיילים שלא נשלחו (אפשר להריץ מהעורך; במסכי הניהול יש כפתור "שלח שוב")
function resendFailedEmails() {
  var o = readTable_(SH.ORDERS), c = o.col, n = 0, ok = 0;
  o.rows.forEach(function (r) {
    var st = String(r[c['סטטוס מייל']] || ''), id = String(r[c['מספר הזמנה']]);
    if (!id || st.indexOf(MAIL.SENT) === 0 || String(r[c['סטטוס']]) === ST.CANCELLED) return;
    if (!claimMail_(id)) return;
    n++;
    try {
      var res = sendEmailForOrder_(id);
      if (res.ok) ok++;
      Logger.log(id + ': ' + (res.ok ? 'נשלח' : 'נכשל - ' + res.error));
    } finally { releaseMail_(id); }
  });
  Logger.log('נשלחו ' + ok + ' מתוך ' + n);
}

// =====================================================================
// גיבוי אוטומטי: הזמנה שנשארה "ממתין" יותר מ-2 דקות (למשל הדפדפן נסגר או נקטע אחרי השמירה)
// - השרת בונה את ה-Excel מהגיליון ושולח את המייל בעצמו. רץ כל דקה (טריגר).
// =====================================================================
// להריץ פעם אחת מהעורך: מתקין את הטריגר (ומבקש את ההרשאות החדשות). בטוח להריץ שוב.
function installMailWatchdog() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'mailWatchdog') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('mailWatchdog').timeBased().everyMinutes(1).create();
  // רק הזמנות מעכשיו והלאה (הזמנות בדיקה ישנות שנשארו "ממתין" לא יישלחו פתאום)
  PropertiesService.getScriptProperties().setProperty('WATCHDOG_SINCE', String(now_().getTime()));
  UrlFetchApp.fetch(SITE_URL + 'pic/thumbs/OD1.jpg', { muteHttpExceptions: true }); // מבקש הרשאת גישה לאתר (תמונות ל-Excel)
  Logger.log('הגיבוי האוטומטי פועל: כל דקה נבדקות הזמנות שנשארו "ממתין" יותר מ-' + WATCHDOG_MINUTES + ' דקות.');
}

function mailWatchdog() {
  var since = Number(PropertiesService.getScriptProperties().getProperty('WATCHDOG_SINCE') || 0);
  var o = readTable_(SH.ORDERS), c = o.col, nowMs = now_().getTime(), sent = 0;
  for (var i = 0; i < o.rows.length && sent < 10; i++) {
    var r = o.rows[i], id = String(r[c['מספר הזמנה']] || '');
    if (!id || String(r[c['סטטוס מייל']] || '').trim() !== MAIL.PENDING || String(r[c['סטטוס']]) === ST.CANCELLED) continue;
    var d = r[c['תאריך']], t = d instanceof Date ? d.getTime() : 0;
    if (!t || t < since || nowMs - t < WATCHDOG_MINUTES * 60 * 1000) continue;
    if (!claimMail_(id)) continue;
    try {
      var res = sendEmailForOrder_(id, 'גיבוי אוטומטי');
      sent++;
      Logger.log(id + ': ' + (res.ok ? 'נשלח (גיבוי אוטומטי)' : 'נכשל - ' + res.error));
    } finally { releaseMail_(id); }
  }
}

// =====================================================================
// Excel שנבנה בשרת מהגיליון (כשהאתר לא העלה קובץ) - קובץ xlsx אמיתי, עם תמונות מוקטנות
// =====================================================================
function xmlEsc_(s) {
  return String(s === null || s === undefined ? '' : s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/[&<>"]/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]; });
}
function textBlob_(str, name, type) {
  var b = Utilities.newBlob('', type || 'application/xml', name);
  b.setDataFromString(str, 'UTF-8');
  return b;
}
// תמונות מוקטנות (JPEG) מהאתר: { 'OD1.webp': bytes }
function fetchThumbs_(files) {
  var out = {};
  if (!files.length) return out;
  try {
    var res = UrlFetchApp.fetchAll(files.map(function (f) { return { url: thumbUrl_(f), muteHttpExceptions: true }; }));
    res.forEach(function (x, i) { if (x.getResponseCode() === 200) out[files[i]] = x.getContent(); });
  } catch (e) { /* בלי תמונות - הקובץ עדיין נבנה */ }
  return out;
}


function buildOrderXlsx_(orderId) {
  var f = findOrder_(orderId);
  if (!f) throw new Error('הזמנה לא נמצאה');
  var r = f.row, c = f.c, lines = orderLines_(orderId);
  var order = { id: orderId, test: String(orderId).indexOf('TEST-') === 0, site: getSettings_()['שם האתר'] || SITE_NAME,
    total: Number(r[c['סה"כ']]) || 0, info: orderInfo_(r, c), note: String(r[c['הערות להזמנה']] || '') };
  var blobs = xlsxParts_(order, lines, fetchThumbs_(imgFiles_(lines))).map(function (p) {
    return typeof p.data === 'string' ? textBlob_(p.data, p.name) : Utilities.newBlob(p.data, 'image/jpeg', p.name);
  });
  var name = ('הזמנה_' + orderId + '_' + r[c['שם מלא']]).replace(/[\\\/:*?"<>|\n]/g, '_').slice(0, 80) + '.xlsx';
  var zip = Utilities.zip(blobs, name);
  zip.setContentType(XLSX_MIME);
  return zip;
}

// בונה את קובצי ה-XML של ה-xlsx (נבדק מקומית עם ExcelJS)
function xlsxParts_(order, lines, thumbs) {
  var NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  var NSR = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  var COLS = 'ABCDEFGHI';
  var rowsXml = [], merges = [], anchors = [], media = [], rowN = 0;
  var cell = function (ci, v, st) {
    var ref = COLS.charAt(ci) + rowN;
    // סכום עם אגורות: אותו סגנון, עם 2 ספרות אחרי הנקודה (13-16 מקבילים ל-6, 8, 9, 12)
    if (typeof v === 'number' && v % 1 !== 0) st = { 6: 13, 8: 14, 9: 15, 12: 16 }[st] || st;
    if (typeof v === 'number') return '<c r="' + ref + '" s="' + st + '"><v>' + v + '</v></c>';
    return '<c r="' + ref + '" s="' + st + '" t="inlineStr"><is><t xml:space="preserve">' + xmlEsc_(v) + '</t></is></c>';
  };
  var addRow = function (cells, ht) {
    rowN++;
    var xml = cells.map(function (x, i) { return x ? cell(i, x[0], x[1]) : ''; }).join('');
    rowsXml.push('<row r="' + rowN + '"' + (ht ? ' ht="' + ht + '" customHeight="1"' : '') + '>' + xml + '</row>');
    return rowN;
  };
  // כמה שורות תצוגה תופס טקסט בעמודה ברוחב נתון
  var textRows = function (txt, width) { return String(txt).split('\n').reduce(function (a, x) { return a + Math.max(1, Math.ceil(x.length / width)); }, 0); };
  // סגנונות: 1 כותרת, 2 תווית, 3 כותרת טבלה, 4 טקסט, 5 כמות, 6 כסף, 7 תווית סיכום, 8 סכום, 10 הערה, 11 שם פריט
  var t = addRow([[order.site + ' - הזמנה ' + order.id + (order.test ? ' (בדיקה)' : ''), 1]], 26);
  merges.push('A' + t + ':I' + t);
  order.info.forEach(function (kv) {
    var n = addRow([[kv[0], 2], [kv[1], 0]]);
    merges.push('B' + n + ':I' + n);
  });
  if (order.note) {
    var nn = addRow([['הערות להזמנה', 2], [order.note, 4]], Math.min(400, textRows(order.note, 120) * 15 + 6));
    merges.push('B' + nn + ':I' + nn);
  }
  addRow([]);
  addRow(['תמונה', 'קוד', 'מק"ט', 'פריט', 'צבע', 'פירוט', 'כמות', 'מחיר יחידה', 'סה"כ'].map(function (h) { return [h, 3]; }), 22);
  lines.forEach(function (l) {
    var detail = [l.desc !== l.name ? l.desc : '', l.gift ? 'במתנה: ' + l.gift : ''].filter(String).join('\n');
    var h = Math.max(textRows(l.name, 28), textRows(detail, 42), textRows(l.sku, 20));
    var n = addRow([['', 4], [l.code, 4], [l.sku, 4], [l.name, 11], [l.color, 4], [detail, 4], [l.qty, 5], [l.price, 6], [l.subtotal, 6]],
      Math.min(400, Math.max(56, h * 15 + 6)));
    if (thumbs[l.img]) {
      var mi = media.indexOf(l.img);
      if (mi < 0) { media.push(l.img); mi = media.length - 1; }
      anchors.push({ row: n - 1, k: 0, media: mi });
    }
  });
  addRow([]);
  addRow([null, null, null, null, null, null, null, ['סה"כ הזמנה:', 7], [round2_(order.total), 8]]);
  var nt = addRow([[PRICE_NOTE, 10]]);
  merges.push('A' + nt + ':I' + nt);

  var widths = [14, 9, 24, 34, 12, 50, 8, 13, 13];
  var sheet = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="' + NS + '" xmlns:r="' + NSR + '"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' +
    '<sheetViews><sheetView rightToLeft="1" workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/>' +
    '<cols>' + widths.map(function (w, i) { return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>'; }).join('') + '</cols>' +
    '<sheetData>' + rowsXml.join('') + '</sheetData>' +
    '<mergeCells count="' + merges.length + '">' + merges.map(function (m) { return '<mergeCell ref="' + m + '"/>'; }).join('') + '</mergeCells>' +
    '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>' +
    '<pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/>' +
    (anchors.length ? '<drawing r:id="rId1"/>' : '') + '</worksheet>';

  var font = function (b, i, sz, color) { return '<font>' + (b ? '<b/>' : '') + (i ? '<i/>' : '') + '<sz val="' + sz + '"/><color rgb="' + color + '"/><name val="Arial"/></font>'; };
  var xf = function (numFmt, fontId, fillId, borderId, align) {
    return '<xf numFmtId="' + numFmt + '" fontId="' + fontId + '" fillId="' + fillId + '" borderId="' + borderId + '" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">' +
      (align ? '<alignment ' + align + '/>' : '') + '</xf>';
  };
  var R = 'horizontal="right" vertical="center"';
  var styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="' + NS + '">' +
    '<numFmts count="2"><numFmt numFmtId="164" formatCode="&quot;₪&quot;#,##0"/><numFmt numFmtId="165" formatCode="&quot;₪&quot;#,##0.00"/></numFmts>' +
    '<fonts count="8">' + font(0, 0, 11, 'FF2F3A26') + font(1, 0, 11, 'FF6E6A5E') + font(1, 0, 11, 'FFFFFFFF') + font(1, 0, 15, 'FF5C6B3A') +
    font(1, 0, 11, 'FFB23A2E') + font(0, 1, 11, 'FF6E6A5E') + font(1, 0, 11, 'FF2F3A26') + font(1, 0, 11, 'FF5C6B3A') + '</fonts>' +
    '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FF5C6B3A"/><bgColor indexed="64"/></patternFill></fill></fills>' +
    '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>' +
    '<border><left/><right/><top/><bottom style="thin"><color rgb="FFE6DDC8"/></bottom><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="17">' +
    xf(0, 0, 0, 0, R) + xf(0, 3, 0, 0, R) + xf(0, 1, 0, 0, R) + xf(0, 2, 2, 0, R) +
    xf(0, 0, 0, 1, R + ' wrapText="1"') + xf(0, 0, 0, 1, 'horizontal="center" vertical="center"') + xf(164, 0, 0, 1, R) +
    xf(0, 6, 0, 0, R) + xf(164, 6, 0, 0, R) + xf(164, 4, 0, 0, R) + xf(0, 5, 0, 0, R) + xf(0, 6, 0, 1, R + ' wrapText="1"') + xf(164, 7, 0, 0, R) +
    xf(165, 0, 0, 1, R) + xf(165, 6, 0, 0, R) + xf(165, 4, 0, 0, R) + xf(165, 7, 0, 0, R) +
    '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

  var rel = function (id, type, target) { return '<Relationship Id="' + id + '" Type="' + NSR + '/' + type + '" Target="' + target + '"/>'; };
  var rels = function (inner) { return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + inner + '</Relationships>'; };
  var CT = 'application/vnd.openxmlformats-officedocument.';
  var parts = [
    { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      '<Default Extension="jpeg" ContentType="image/jpeg"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="' + CT + 'spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="' + CT + 'spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="' + CT + 'spreadsheetml.styles+xml"/>' +
      (anchors.length ? '<Override PartName="/xl/drawings/drawing1.xml" ContentType="' + CT + 'drawing+xml"/>' : '') + '</Types>' },
    { name: '_rels/.rels', data: rels(rel('rId1', 'officeDocument', 'xl/workbook.xml')) },
    { name: 'xl/workbook.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="' + NS + '" xmlns:r="' + NSR + '">' +
      '<sheets><sheet name="הזמנה" sheetId="1" r:id="rId1"/></sheets></workbook>' },
    { name: 'xl/_rels/workbook.xml.rels', data: rels(rel('rId1', 'worksheet', 'worksheets/sheet1.xml') + rel('rId2', 'styles', 'styles.xml')) },
    { name: 'xl/styles.xml', data: styles },
    { name: 'xl/worksheets/sheet1.xml', data: sheet }
  ];
  if (anchors.length) {
    var EMU = 9525, W = 64, H = 48;
    var drawing = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="' + NSR + '">' +
      anchors.map(function (a, i) {
        return '<xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>' + (4 + a.k * (W + 4)) * EMU + '</xdr:colOff><xdr:row>' + a.row + '</xdr:row><xdr:rowOff>' + 7 * EMU + '</xdr:rowOff></xdr:from>' +
          '<xdr:ext cx="' + W * EMU + '" cy="' + H * EMU + '"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="' + (i + 2) + '" name="Picture ' + (i + 1) + '"/>' +
          '<xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rIdImg' + (a.media + 1) + '"/>' +
          '<a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + W * EMU + '" cy="' + H * EMU + '"/></a:xfrm>' +
          '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>';
      }).join('') + '</xdr:wsDr>';
    parts.push({ name: 'xl/worksheets/_rels/sheet1.xml.rels', data: rels(rel('rId1', 'drawing', '../drawings/drawing1.xml')) });
    parts.push({ name: 'xl/drawings/drawing1.xml', data: drawing });
    parts.push({ name: 'xl/drawings/_rels/drawing1.xml.rels', data: rels(media.map(function (m, i) { return rel('rIdImg' + (i + 1), 'image', '../media/image' + (i + 1) + '.jpeg'); }).join('')) });
    media.forEach(function (m, i) { parts.push({ name: 'xl/media/image' + (i + 1) + '.jpeg', data: thumbs[m] }); });
  }
  return parts;
}

// =====================================================================
// מסכי ניהול - כל פעולה נבדקת כאן בשרת מול אסימון כניסה
// הסיסמה נשמרת במאפייני הסקריפט (ADMIN_PASSWORD), לא בקוד.
// =====================================================================
function adminLogin_(p) {
  var cache = CacheService.getScriptCache();
  var fails = Number(cache.get('login-fails') || 0);
  if (fails >= 10) return { ok: false, error: 'יותר מדי ניסיונות כניסה. נסו שוב בעוד 10 דקות.' };
  var pass = PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD');
  if (!pass) return { ok: false, error: 'לא הוגדרה סיסמה (ADMIN_PASSWORD במאפייני הסקריפט).' };
  var name = String(p.name || '').trim().slice(0, 40);
  if (name.length < 2) return { ok: false, error: 'נא לכתוב שם' };
  if (String(p.password || '') !== pass) {
    cache.put('login-fails', String(fails + 1), 600);
    Utilities.sleep(800);
    return { ok: false, error: 'סיסמה שגויה' };
  }
  var token = Utilities.getUuid();
  cache.put('adm-' + token, name, 8 * 3600);
  return { ok: true, token: token, name: name };
}

// מחזיר את שם העובד, או זורק שגיאה אם האסימון לא תקף
function adminName_(p) {
  var name = p.token ? CacheService.getScriptCache().get('adm-' + p.token) : null;
  if (!name) { var e = new Error('נדרשת כניסה מחדש'); e.auth = true; throw e; }
  return name;
}

function cellVal_(v) { return v instanceof Date ? fmtDate_(v) : v; }

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) return { ok: false, code: 'busy', error: 'המערכת עמוסה, נסו שוב בעוד רגע.' };
  try { return fn(); } finally { SpreadsheetApp.flush(); lock.releaseLock(); }
}

function yn_(v) { return v ? 'כן' : 'לא'; }

function adminData_(p) {
  var name = adminName_(p), s = getSettings_();
  var pm = productMap_(readTable_(SH.PRODUCTS)), items = itemsByOrder_(pm);
  var o = readTable_(SH.ORDERS), oc = o.col, lg = readTable_(SH.LOG), lc = lg.col;
  var orders = o.rows.filter(function (r) { return r[oc['מספר הזמנה']]; }).map(function (r) {
    var id = String(r[oc['מספר הזמנה']]);
    return { id: id, test: id.indexOf('TEST-') === 0, date: cellVal_(r[oc['תאריך']]), name: String(r[oc['שם מלא']]), address: String(r[oc['כתובת']]),
      town: String(r[oc['ישוב']]), phone: normPhone_(r[oc['טלפון']]), note: String(r[oc['הערות להזמנה']] || ''), total: Number(r[oc['סה"כ']]) || 0,
      status: String(r[oc['סטטוס']] || ''), mail: String(r[oc['סטטוס מייל']] || ''), excel: String(r[oc['קובץ Excel']] || ''),
      staffNotes: String(r[oc['הערות צוות']] || ''), lines: items[id] || [] };
  }).reverse();
  var log = lg.rows.filter(function (r) { return r[lc['מזהה']]; }).slice(-1000).map(function (r) {
    return { date: cellVal_(r[lc['תאריך']]), who: String(r[lc['מי']]), id: String(r[lc['מזהה']]), code: String(r[lc['קוד']]), field: String(r[lc['שדה']]),
      from: r[lc['ערך ישן']], to: r[lc['ערך חדש']] };
  }).reverse();
  return { ok: true, name: name, products: productList_(pm), orders: orders, log: log,
    statuses: STATUS_LIST,
    settings: { open: isYes_(s['פתוח להזמנות']), testCode: !!String(s['קוד בדיקה'] || '').trim(), recipients: /@/.test(String(s['נמעני מייל צוות'] || '')) },
    mail: { remaining: MailApp.getRemainingDailyQuota(), sentToday: mailCountToday_() }, time: fmtDate_(now_()) };
}

function logRow_(lg, who, P, field, from, to) {
  return rowFor_(lg, { 'תאריך': now_(), 'מי': textCell_(who), 'מזהה': P.id, 'קוד': P.code, 'שדה': field, 'ערך ישן': from, 'ערך חדש': to });
}

// עדכון מחיר. p.old = המחיר שהוצג במסך: אם מישהו אחר שינה אותו בינתיים, העדכון נדחה.
function setPrice_(p) {
  var who = adminName_(p);
  var price = typeof p.price === 'number' ? round2_(p.price) : NaN;
  if (!(price > 0 && price <= 1000000)) return { ok: false, error: 'מחיר לא תקין' };
  return withLock_(function () {
    var t = readTable_(SH.PRODUCTS), P = getP_(productMap_(t), String(p.id || ''));
    if (!P) return { ok: false, error: 'מוצר לא נמצא' };
    if (Number(p.old) !== P.price) return { ok: false, code: 'changed', price: P.price, error: 'המחיר השתנה בינתיים ל-' + money_(P.price) + '. יש לבדוק ולנסות שוב.' };
    if (P.price === price) return { ok: true, id: P.id, price: price, unchanged: true };
    var lg = readTable_(SH.LOG);
    appendRows_(lg, [logRow_(lg, who, P, 'מחיר', P.price, price)]);
    t.sheet.getRange(P.i + 2, t.col['מחיר'] + 1).setValue(price);
    return { ok: true, id: P.id, price: price };
  });
}

// מתגי "במלאי" / "מוצג", למוצר אחד או לרבים. אם מזהה אחד לא נמצא - שום דבר לא מתעדכן.
function setFlags_(p) {
  var who = adminName_(p);
  var key = p.field === 'inStock' || p.field === 'shown' ? p.field : '', field = key === 'inStock' ? 'במלאי' : 'מוצג';
  if (!key || typeof p.value !== 'boolean') return { ok: false, error: 'פעולה לא תקינה' };
  if (!Array.isArray(p.ids) || !p.ids.length || p.ids.length > 1000) return { ok: false, error: 'לא נבחרו מוצרים' };
  return withLock_(function () {
    var t = readTable_(SH.PRODUCTS), pm = productMap_(t), seen = {}, change = [];
    for (var i = 0; i < p.ids.length; i++) {
      var id = String(p.ids[i]), P = getP_(pm, id);
      if (!P) return { ok: false, error: 'מוצר לא נמצא: ' + id + '. שום דבר לא עודכן.' };
      if (seen[id]) continue;
      seen[id] = true;
      if (P[key] !== p.value) change.push(P);
    }
    var lg = readTable_(SH.LOG);
    appendRows_(lg, change.map(function (P) { return logRow_(lg, who, P, field, yn_(!p.value), yn_(p.value)); }));
    change.forEach(function (P) { t.sheet.getRange(P.i + 2, t.col[field] + 1).setValue(yn_(p.value)); });
    return { ok: true, changed: change.length };
  });
}

// שינוי סטטוס הזמנה. אין מלאי שמושפע, ולכן אפשר לעבור מכל סטטוס לכל סטטוס (גם להחזיר הזמנה שבוטלה).
// כל שינוי נרשם ביומן השינויים: מי, מתי, מאיזה סטטוס ולאיזה.
function setOrderStatus_(p) {
  var who = adminName_(p), status = String(p.status || '');
  if (STATUS_LIST.indexOf(status) < 0) return { ok: false, error: 'סטטוס לא מוכר' };
  return withLock_(function () {
    var f = findOrder_(p.orderId);
    if (!f) return { ok: false, error: 'הזמנה לא נמצאה' };
    var from = String(f.row[f.c['סטטוס']] || '');
    if (from === status) return { ok: true, status: status, unchanged: true };
    var lg = readTable_(SH.LOG);
    appendRows_(lg, [logRow_(lg, who, { id: String(p.orderId), code: '' }, 'סטטוס הזמנה', from, status)]);
    setOrderField_(f, 'סטטוס', status);
    var note = cleanText_(p.note, 300), prev = String(f.row[f.c['הערות צוות']] || '');
    if (note) setOrderField_(f, 'הערות צוות', textCell_((prev ? prev + ' | ' : '') + status + ' (' + who + '): ' + note));
    var it = readTable_(SH.ITEMS), ic = it.col;
    it.rows.forEach(function (r, i) {
      if (String(r[ic['מספר הזמנה']]) === String(p.orderId)) it.sheet.getRange(i + 2, ic['סטטוס הזמנה'] + 1).setValue(status);
    });
    return { ok: true, status: status };
  });
}

function resendEmail_(p) {
  var who = adminName_(p);
  if (!findOrder_(p.orderId)) return { ok: false, error: 'הזמנה לא נמצאה' };
  if (!claimMail_(p.orderId)) return { ok: false, error: 'המייל של ההזמנה הזו נשלח ממש עכשיו. נסו שוב בעוד דקה.' };
  try {
    var res = sendEmailForOrder_(p.orderId, 'שליחה חוזרת - ' + who);
    return { ok: res.ok, error: res.error || '', attached: !!res.attached };
  } finally { releaseMail_(p.orderId); }
}

// =====================================================================
// נקודות כניסה
// =====================================================================
function doGet(e) {
  var action = (e && e.parameter && e.parameter.action) || 'catalog';
  try {
    if (action === 'catalog') return json_(getCatalog_());
    return json_({ ok: false, error: 'פעולה לא מוכרת: ' + action });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  }
}

function doPost(e) {
  try {
    var p = parsePostBody(e);
    var actions = { submitOrder: submitOrder_, sendOrderEmail: sendOrderEmail_, adminLogin: adminLogin_, adminData: adminData_,
      setPrice: setPrice_, setFlags: setFlags_, setOrderStatus: setOrderStatus_, resendEmail: resendEmail_ };
    var fn = getP_(actions, String(p.action || ''));
    return json_(fn ? fn(p) : { ok: false, error: 'פעולה לא מוכרת: ' + (p.action || '') });
  } catch (err) {
    if (err && err.auth) return json_({ ok: false, code: 'auth', error: err.message });
    return json_({ ok: false, code: 'error', error: 'שגיאת שרת: ' + String(err && err.message || err) });
  }
}

/**
 * קריאת גוף הבקשה. עוקף את מגבלת 8190 התווים של e.parameter - לא להסיר.
 * תומך גם ב-JSON (נשלח כ-Content-Type: text/plain כדי שהתשובה תהיה קריאה בדפדפן)
 * וגם בטופס רגיל (key=value&...).
 */
function parsePostBody(e) {
  var p = {};
  if (e && e.parameter) {
    for (var k in e.parameter) { p[k] = e.parameter[k]; }
  }
  if (e && e.postData && e.postData.contents) {
    var body = e.postData.contents;
    var trimmed = body.replace(/^\s+/, '');
    if (trimmed.charAt(0) === '{') {
      var obj = JSON.parse(trimmed);
      for (var j in obj) { p[j] = obj[j]; }
      return p;
    }
    body.split('&').forEach(function (pair) {
      var idx = pair.indexOf('=');
      if (idx > 0) {
        try {
          var key = decodeURIComponent(pair.substring(0, idx).replace(/\+/g, ' '));
          var val = decodeURIComponent(pair.substring(idx + 1).replace(/\+/g, ' '));
          p[key] = val;
        } catch (ex) {}
      }
    });
  }
  return p;
}
