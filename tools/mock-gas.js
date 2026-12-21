// הדמיה של שירותי Google Apps Script (גיליון, נעילה, מייל, Drive) להרצת apps-script.js מקומית
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..');

function makeEnv(opts = {}) {
  const sheets = {};
  // כמו בגיליון אמיתי: בעמודה עם פורמט טקסט (@) הערך נשמר כמו שהוא. בעמודה רגילה גרש בהתחלה = טקסט,
  // וטקסט שנראה כמו מספר / תאריך / נוסחה מומר.
  const convert = (v, isText) => {
    if (v === undefined || v === null) return '';
    if (typeof v !== 'string') return isText && typeof v === 'number' ? String(v) : v;
    if (isText) return v;
    if (v[0] === "'") return v.slice(1);
    if (v[0] === '=' || v[0] === '+') return '#ERROR!';
    if (/^\d+(\.\d+)?$/.test(v)) return Number(v);
    if (/^\d{1,2}[-/.]\d{1,2}([-/.]\d{2,4})?$/.test(v)) return new Date(2026, 0, 1);
    return v;
  };
  const mkSheet = name => {
    const data = [], fmt = {}; // fmt['r,c'] = פורמט
    let maxRows = opts.maxRows || 1000;
    const width = () => Math.max(0, ...data.map(r => r ? r.length : 0));
    const put = (r, c, v) => {
      if (r >= maxRows) throw new Error(`הטווח מחוץ לגיליון (שורה ${r + 1} מתוך ${maxRows})`);
      while (data.length <= r) data.push([]);
      const conv = convert(v, fmt[r + ',' + c] === '@');
      data[r][c] = conv;
    };
    const sh = {
      name, data, fmt,
      getLastRow: () => data.length, getLastColumn: width,
      getMaxRows: () => maxRows, getMaxColumns: () => 26,
      insertRowsAfter: (r, n) => { maxRows += n; }, insertColumnAfter() {},
      getDataRange: () => ({ getValues: () => { const w = width(); return data.map(r => Array.from({ length: w }, (_, i) => r[i] ?? '')); } }),
      getRange: (a, b, c = 1, d = 1) => {
        const r0 = a - 1, c0 = b - 1;
        if (r0 + c > maxRows) throw new Error(`הטווח מחוץ לגיליון (עד שורה ${r0 + c} מתוך ${maxRows})`);
        const R = {
          setValues(v) {
            if (v.length !== c || v.some(x => x.length !== d)) throw new Error('גודל הנתונים לא תואם לטווח');
            for (let i = 0; i < c; i++) for (let j = 0; j < d; j++) put(r0 + i, c0 + j, v[i][j]);
            return R;
          },
          setValue(v) { if (opts.failOn && opts.failOn(name, v)) throw new Error('תקלת כתיבה מדומה'); put(r0, c0, v); return R; },
          getValues: () => Array.from({ length: c }, (_, i) => Array.from({ length: d }, (_, j) => (data[r0 + i] || [])[c0 + j] ?? '')),
          setNumberFormat(f) { for (let i = 0; i < c; i++) for (let j = 0; j < d; j++) fmt[(r0 + i) + ',' + (c0 + j)] = f; return R; },
          setBackground: () => R, setFontColor: () => R, setFontWeight: () => R
        };
        if (opts.failOn) { const sv = R.setValues; R.setValues = v => { if (opts.failOn(name, v)) throw new Error('תקלת כתיבה מדומה'); return sv(v); }; }
        return R;
      },
      appendRow: r => { const n = data.length; r.forEach((v, i) => put(n, i, v)); },
      setRightToLeft() {}, setFrozenRows() {}
    };
    sheets[name] = sh;
    return sh;
  };
  const ss = {
    getId: () => 'SHEET1', getSheetByName: n => sheets[n] || null, insertSheet: mkSheet,
    getSheets: () => Object.values(sheets), deleteSheet: s => delete sheets[s.name], setSpreadsheetLocale() {}
  };
  mkSheet('גיליון1');

  const props = {}, cache = {}, mails = [], files = {}, fetches = [], triggers = [], logs = [];
  let lockBusy = false;
  const mkBlob = (b, t, n) => {
    const o = { bytes: b, type: t, name: n,
      setDataFromString(s) { o.bytes = Buffer.from(s, 'utf8'); return o; },
      setContentType(x) { o.type = x; return o; }, setName(x) { o.name = x; return o; }, getBytes: () => o.bytes, getName: () => o.name };
    return o;
  };
  const site = url => { // קבצים מהאתר הציבורי נקראים מהתיקייה המקומית
    fetches.push(url);
    const f = path.join(ROOT, decodeURIComponent(url.replace('https://dafi-k.github.io/contrast-garden-orders/', '')));
    const ok = !opts.noFetch && fs.existsSync(f);
    return { getResponseCode: () => ok ? 200 : 404, getContent: () => ok ? fs.readFileSync(f) : null, getContentText: () => ok ? fs.readFileSync(f, 'utf8') : '' };
  };
  const folder = {
    getId: () => 'FOLDER1',
    createFile: b => { const id = 'FILE_' + 'x'.repeat(30) + Object.keys(files).length; files[id] = b; return { getId: () => id, getUrl: () => `https://drive.google.com/file/d/${id}/view`, getBlob: () => b }; }
  };
  const ctx = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ss, openById: () => ss, flush() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = String(v); } }) },
    LockService: { getScriptLock: () => ({ tryLock: () => { if (lockBusy) return false; lockBusy = true; return true; }, releaseLock: () => { lockBusy = false; } }) },
    Utilities: {
      formatDate: (d, tz, f) => {
        const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map(x => [x.type, x.value]));
        return f.replace('yyyy', p.year).replace('yy', p.year.slice(2)).replace('MM', p.month).replace('dd', p.day).replace('HH', p.hour).replace('mm', p.minute);
      },
      newBlob: mkBlob, getUuid: () => crypto.randomUUID(), sleep() {},
      // zip: "בלוב" עם רשימת הקבצים. openXlsx למטה מרכיב ממנו קובץ אמיתי
      zip: (blobs, name) => { const z = mkBlob(null, 'application/zip', name); z.entries = blobs; return z; }
    },
    UrlFetchApp: { fetchAll: reqs => reqs.map(r => site(r.url)), fetch: url => site(url) },
    ScriptApp: {
      getProjectTriggers: () => triggers.slice(), deleteTrigger: t => triggers.splice(triggers.indexOf(t), 1),
      newTrigger: fn => ({ timeBased: () => ({ everyMinutes: m => ({ create: () => { triggers.push({ m, getHandlerFunction: () => fn }); } }) }) })
    },
    MailApp: { getRemainingDailyQuota: () => opts.quota ?? 1500, sendEmail: o => { if (opts.mailThrows) throw new Error(opts.mailThrows); mails.push(o); } },
    DriveApp: { createFolder: () => folder, getFolderById: () => folder, getFileById: id => { if (!files[id]) throw new Error('file not found'); return { getBlob: () => files[id] }; } },
    CacheService: { getScriptCache: () => ({ get: k => cache[k] ?? null, put: (k, v) => { cache[k] = v; }, remove: k => { delete cache[k]; } }) },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'x@example.com' }) },
    Logger: { log: m => logs.push(String(m)) },
    ContentService: { createTextOutput: s => ({ s, setMimeType() { return this; } }), MimeType: { JSON: 'json' } }
  };
  vm.createContext(ctx);
  vm.runInContext('var Date = __D;', Object.assign(ctx, { __D: Date })); // אותו Date, כדי ש-instanceof יעבוד
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'apps-script.js'), 'utf8'), ctx);
  if (!opts.noSetup) ctx.setupSheet();

  // ---------- קיצורים לבדיקות ----------
  const T = n => { const d = sheets[n].data; return d.slice(1).map(r => Object.fromEntries(d[0].map((h, i) => [h, r[i] ?? '']))); };
  const setCell = (n, key, keyVal, field, v) => { const d = sheets[n].data, k = d[0].indexOf(key); d.slice(1).find(r => String(r[k]) === String(keyVal))[d[0].indexOf(field)] = v; };
  return { ctx, sheets, mails, files, fetches, triggers, cache, props, logs, opts, T, setCell,
    setProduct: (id, field, v) => setCell('מוצרים', 'מזהה', id, field, v),
    setLockBusy: v => { lockBusy = v; },
    post: body => JSON.parse(ctx.doPost({ postData: { contents: typeof body === 'string' ? body : JSON.stringify(body) } }).s),
    get: action => JSON.parse(ctx.doGet({ parameter: action ? { action } : {} }).s) };
}

// zip מדומה -> קובץ xlsx אמיתי -> ExcelJS
async function openXlsx(blob) {
  const JSZip = require('jszip'), ExcelJS = require('exceljs');
  const z = new JSZip();
  blob.entries.forEach(b => z.file(b.name, b.bytes));
  const buf = await z.generateAsync({ type: 'nodebuffer' });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  return { wb, ws: wb.worksheets[0], buf };
}
const newReq = () => crypto.randomUUID();
function checker() {
  let n = 0, fails = 0;
  const ok = (c, m) => { n++; if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
  ok.done = () => { console.log(fails ? `\n${fails} מתוך ${n} נכשלו` : `\nכל ${n} הבדיקות עברו`); process.exit(fails ? 1 : 0); };
  return ok;
}
module.exports = { makeEnv, openXlsx, newReq, checker };
