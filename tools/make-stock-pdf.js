// יוצר PDF של המוצרים בלי מחירים, לעדכון מלאי (קיים / חסר) מול הספק.
// קורא את הקטלוג החי מהשרת (קריאה בלבד). שימוש: node tools/make-stock-pdf.js <קובץ פלט>
const fs = require('fs'), path = require('path'), pw = require('playwright-core');
const API = 'https://script.google.com/macros/s/AKfycbzuf0socF3IEXbq2PIhm6Whwm0rLijmownd4RsasUCyjKcY9IEyZPlwnWmD4Q39LEYGog/exec';
const ROOT = path.join(__dirname, '..');
const out = process.argv[2];
if (!out) { console.error('חסר נתיב לקובץ הפלט'); process.exit(1); }

const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const dataUri = (f, mime) => 'data:' + mime + ';base64,' + fs.readFileSync(f).toString('base64');

(async () => {
  const j = await (await fetch(API + '?action=catalog')).json();
  if (!j.ok) throw new Error('הקטלוג לא נטען');
  const products = j.products.slice().sort((a, b) => (a.order || 0) - (b.order || 0));
  const groups = [];
  products.forEach(p => { let g = groups.find(x => x.name === p.group); if (!g) groups.push(g = { name: p.group, items: [] }); g.items.push(p); });
  const now = new Date(), date = now.toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem' });
  const logo = dataUri(path.join(ROOT, 'pic', 'logo-contrast.png'), 'image/png');

  const rows = g => g.items.map(p => {
    const th = path.join(ROOT, 'pic', 'thumbs', p.id + '.jpg');
    const img = fs.existsSync(th) ? '<img src="' + dataUri(th, 'image/jpeg') + '">' : '';
    // פירוט מהתיאור (למשל צבע רגליים), בלי לחזור על השם או על המתנה
    let rest = String(p.desc || '');
    if (rest.indexOf(p.name) === 0) rest = rest.slice(p.name.length);
    rest = rest.replace(/^[\s,+\-]+/, '').trim();
    if (p.gift && rest.indexOf(p.gift) >= 0) rest = '';
    const plain = s => String(s).replace(/['׳"״`]/g, '');
    const showColor = p.color && plain(rest).indexOf(plain(p.color)) < 0;
    const restHtml = esc(rest).replace(/\(([A-Za-z]{2}-\d{2})\)/g, '<bdi style="white-space:nowrap">($1)</bdi>');
    return '<tr><td class="im">' + img + '</td><td class="cd">' + esc(p.code) + '</td>' +
      '<td class="nm"><b>' + esc(p.name) + '</b>' + (rest ? '<div class="sm">' + restHtml + '</div>' : '') +
      (showColor ? '<div class="sm">צבע: ' + esc(p.color) + '</div>' : '') +
      (p.gift ? '<div class="sm">כולל במתנה: ' + esc(p.gift) + '</div>' : '') + '</td>' +
      '<td class="sku">' + esc(p.sku).split(' / ').join('<br>') + '</td>' +
      '<td class="bx"><span></span></td><td class="bx"><span></span></td><td class="nt"></td></tr>';
  }).join('');

  const html = '<!DOCTYPE html><html lang="he" dir="rtl"><head><meta charset="utf-8"><style>' +
    '@page{size:A4;margin:12mm 10mm 14mm}*{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#222;margin:0;font-size:10.5px}' +
    '.hd{display:flex;align-items:center;justify-content:space-between;border-bottom:2px solid #333;padding-bottom:6px;margin-bottom:8px}' +
    '.hd img{height:34px}.hd h1{font-size:17px;margin:0}.hd .dt{font-size:11px;color:#555}' +
    '.ins{background:#f3f3f3;border-radius:6px;padding:6px 9px;margin-bottom:8px;font-size:11px}' +
    '.fill{display:flex;gap:24px;margin-bottom:10px;font-size:11px}.fill span{flex:1;border-bottom:1px solid #999;padding-bottom:12px}' +
    'h2{font-size:13px;margin:10px 0 4px;padding:3px 6px;background:#333;color:#fff;border-radius:4px;break-after:avoid}' +
    'table{width:100%;border-collapse:collapse;table-layout:fixed}thead{display:table-header-group}tr{break-inside:avoid}' +
    'th{background:#e8e8e8;font-size:10px;padding:4px 3px;border:1px solid #bbb}td{border:1px solid #bbb;padding:3px 4px;vertical-align:middle}' +
    '.im{width:58px;text-align:center}.im img{max-width:52px;max-height:40px}.cd{width:40px;text-align:center;font-weight:bold}' +
    '.sku{width:88px;font-size:9.5px;direction:ltr;text-align:right}.bx{width:38px;text-align:center}' +
    '.bx span{display:inline-block;width:15px;height:15px;border:1.5px solid #444;border-radius:2px}.nt{width:110px}' +
    '.sm{font-size:9.5px;color:#555;margin-top:1px}' +
    '</style></head><body>' +
    '<div class="hd"><div><h1>עדכון מלאי - ריהוט גן ומרפסת</h1><div class="dt">תאריך הפקה: ' + esc(date) + ' | ' + products.length + ' מוצרים</div></div><img src="' + logo + '"></div>' +
    '<div class="ins">נא לסמן V בעמודה <b>קיים</b> או <b>חסר</b> לכל מוצר. אם רק חלק מהסט חסר, נא לציין בהערות איזה מק"ט חסר וממתי צפוי להגיע.</div>' +
    '<div class="fill"><span>מילא/ה:</span><span>תאריך:</span></div>' +
    groups.map(g => '<h2>' + esc(g.name) + ' (' + g.items.length + ')</h2><table><thead><tr><th class="im">תמונה</th><th class="cd">קוד</th><th>מוצר</th><th class="sku">מק"ט</th><th class="bx">קיים</th><th class="bx">חסר</th><th class="nt">הערות</th></tr></thead><tbody>' + rows(g) + '</tbody></table>').join('') +
    '</body></html>';

  const browser = await pw.chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
  const page = await browser.newPage();
  await page.setContent(html, { waitUntil: 'load' });
  if (process.env.SHOT) { await page.setViewportSize({ width: 794, height: 1123 }); await page.screenshot({ path: process.env.SHOT }); }
  await page.pdf({ path: out, format: 'A4', printBackground: true, displayHeaderFooter: true,
    headerTemplate: '<span></span>',
    footerTemplate: '<div style="font-size:9px;width:100%;text-align:center;color:#666">עמוד <span class="pageNumber"></span> מתוך <span class="totalPages"></span></div>',
    margin: { top: '12mm', bottom: '14mm', left: '10mm', right: '10mm' } });
  await browser.close();
  console.log('נוצר:', out, '| מוצרים:', products.length, '| קבוצות:', groups.map(g => g.name + ' ' + g.items.length).join(', '));
})().catch(e => { console.error(e); process.exit(1); });
