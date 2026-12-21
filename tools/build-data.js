// ייבוא חד-פעמי: יוצר את data/products.json (73 מוצרים) מקטלוג חי קיים, בקריאה בלבד.
// הרצה: node build-data.js <כתובת שרת המקור>
// אחרי שהגיליון החדש באוויר הוא מקור האמת, ולא מריצים את זה שוב.
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => 'OD' + (a + i));
const GROUPS = [
  ['סטים לפינת אוכל', [...range(1, 4), ...range(23, 30), ...range(58, 59)]],
  ['שולחן עגול וכורסאות', range(5, 22)],
  ['פינות ישיבה', range(31, 57)],
  ['שולחנות נפתחים', range(61, 62)],
  ['ביתנים', ['OD60']],
  ['עציצים וצמחייה', range(63, 73)]
];

(async () => {
  const src = process.argv[2];
  if (!src) throw new Error('חסרה כתובת שרת המקור');
  const res = await fetch(src + '?action=catalog', { signal: AbortSignal.timeout(40000) });
  const live = await res.json();
  if (!live.ok) throw new Error(live.error);
  const byId = Object.fromEntries(live.products.map(p => [p.id, p]));
  const out = [];
  GROUPS.forEach(([group, ids]) => ids.forEach(id => {
    const p = byId[id];
    if (!p) throw new Error('חסר במקור: ' + id);
    out.push({ id, group, code: p.code, sku: p.sku, name: p.name, desc: p.desc, color: p.color || '',
      price: p.price, gift: p.gift || '', img: p.img, order: out.length + 1 });
  }));

  // בדיקות
  const errs = [];
  const want = new Set(range(1, 73));
  if (out.length !== 73 || new Set(out.map(p => p.id)).size !== 73 || out.some(p => !want.has(p.id))) errs.push('לא בדיוק OD1-OD73');
  out.forEach(p => {
    if (!(p.price > 0)) errs.push(p.id + ': מחיר לא תקין');
    ['code', 'sku', 'name', 'desc', 'img'].forEach(k => { if (!p[k]) errs.push(p.id + ': חסר ' + k); });
    if (!fs.existsSync(path.join(ROOT, 'pic', p.img))) errs.push(p.id + ': חסרה תמונה');
    if (!fs.existsSync(path.join(ROOT, 'pic/thumbs', p.img.replace(/\.\w+$/, '.jpg')))) errs.push(p.id + ': חסרה תמונה מוקטנת');
    if (/[\u2010-\u2015\u05BE\uFFFD]/.test(JSON.stringify(p))) errs.push(p.id + ': מקף ארוך או תו שבור');
  });
  if (errs.length) { console.error(errs.join('\n')); process.exit(1); }
  fs.writeFileSync(path.join(ROOT, 'data/products.json'), JSON.stringify({ products: out }, null, 1) + '\n');

  // דף סקירה מקומי (לא עולה ל-GitHub)
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const html = `<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>סקירת מוצרים</title>
<style>body{font-family:Arial,sans-serif;background:#F7F3EA;color:#2F3A26;margin:0;padding:20px}h1,h2{color:#3F4A27}h2{margin:28px 0 10px;border-bottom:2px solid #C9A45C;padding-bottom:6px}
.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px}.c{background:#fff;border:1px solid #E6DDC8;border-radius:12px;overflow:hidden}.c img{width:100%;aspect-ratio:4/3;object-fit:cover;display:block}
.b{padding:10px;font-size:14px;line-height:1.45}.m{color:#6E6A5E;font-size:13px}.p{font-size:18px;font-weight:bold;color:#3F4A27}.gift{color:#C0663F;font-weight:bold}</style>
<h1>סקירת מוצרים - ${out.length} מוצרים</h1><p>${GROUPS.map(([g, i]) => `${g}: ${i.length}`).join(' | ')} | עם מתנה: ${out.filter(p => p.gift).length}</p>
${GROUPS.map(([g, ids]) => `<h2>${g} (${ids.length})</h2><div class="g">${out.filter(p => p.group === g).map(p => `<div class="c"><img src="../pic/${p.img}" alt="" loading="lazy"><div class="b"><b>${p.code} - ${esc(p.name)}</b><div>${esc(p.desc)}</div>${p.color ? `<div>צבע: ${esc(p.color)}</div>` : ''}<div class="m">מק"ט: <span dir="ltr">${esc(p.sku)}</span></div>${p.gift ? `<div class="gift">מתנה: ${esc(p.gift)}</div>` : ''}<div class="p">₪${p.price.toLocaleString('en-US')}</div></div></div>`).join('')}</div>`).join('')}</html>`;
  fs.writeFileSync(path.join(ROOT, 'data/review.html'), html);
  console.log('נוצרו', out.length, 'מוצרים.', GROUPS.map(([g, i]) => g + ': ' + i.length).join(', '), '| עם מתנה:', out.filter(p => p.gift).length);
})().catch(e => { console.error(e.message); process.exit(1); });
