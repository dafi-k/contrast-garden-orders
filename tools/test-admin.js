// בדיקת מסך הניהול: admin.html בדפדפן, מול קוד השרת האמיתי בהדמיה של Google (בלי לגעת בשרת החי).
// הרצה: node test-admin.js            (Chrome)
//        BROWSER=webkit node test-admin.js   (Safari / WebKit)
const http = require('http'), fs = require('fs'), path = require('path');
const pw = require('playwright-core');
const { makeEnv, newReq, checker } = require('./mock-gas');
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
fs.mkdirSync(OUT, { recursive: true });
const ok = checker();
const WEBKIT = process.env.BROWSER === 'webkit';
const TAG = WEBKIT ? '[webkit] ' : '';

const TYPES = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

// ---------- נתונים ----------
const env = makeEnv();
env.ctx.setSetting_('פתוח להזמנות', 'כן');
env.props.ADMIN_PASSWORD = 'סוד-123';
const CUST = (x = {}) => ({ name: 'רות לוי', address: 'הגפן 3', town: 'חיפה', phone: '0521234567', note: '', ...x });
const order = (lines, c = {}, testCode = '') => env.post({ action: 'submitOrder', customer: CUST(c), lines, requestId: newReq(), testCode });
// הזמנה אחת שהמייל שלה לא נשלח (אין נמענים), ואז נמענים + הזמנות שהמייל שלהן יצא
const o1 = order([{ id: 'OD1', qty: 2 }, { id: 'OD31', qty: 1 }], { name: 'משה כהן', note: 'לתאם בערב\nקומה 3' }).orderId;
env.post({ action: 'sendOrderEmail', orderId: o1, phone: '0521234567' });
env.ctx.setSetting_('נמעני מייל צוות', 'staff@example.com');
const o2 = order([{ id: 'OD1', qty: 1 }]).orderId;
env.post({ action: 'sendOrderEmail', orderId: o2, phone: '0521234567' });
const o3 = order([{ id: 'OD63', qty: 3 }], {}, env.ctx.getSettings_()['קוד בדיקה']).orderId;
env.post({ action: 'sendOrderEmail', orderId: o3, phone: '0521234567' });
const P = id => env.T('מוצרים').find(r => r['מזהה'] === id);
const O = id => env.T('הזמנות').find(r => r['מספר הזמנה'] === id);

let offline = false;
async function attachApi(page) {
  await page.route(/script\.google\.com/, async route => {
    if (offline) return route.abort('internetdisconnected');
    const req = route.request();
    const out = req.method() === 'GET' ? JSON.parse(env.ctx.doGet({ parameter: Object.fromEntries(new URL(req.url()).searchParams) }).s)
      : JSON.parse(env.ctx.doPost({ postData: { contents: req.postData() } }).s);
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(out) });
  });
}
async function layout(page, label) {
  const r = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const small = [...document.querySelectorAll('body *')].filter(el => el.offsetParent && [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(el).fontSize) < 12).map(el => el.textContent.trim().slice(0, 20));
    return { overflow: document.documentElement.scrollWidth > vw + 1, small };
  });
  ok(!r.overflow, `${label}: אין גלילה אופקית של הדף`);
  ok(!r.small.length, `${label}: אין טקסט קטן מ-12px` + (r.small.length ? ' -> ' + r.small.slice(0, 4).join(' | ') : ''));
}
const shot = (page, name) => page.waitForTimeout(300).then(() => page.screenshot({ path: path.join(OUT, (WEBKIT ? 'wk-' : '') + 'admin-' + name + '.png'), fullPage: true }));
const rows = page => page.locator('#view tbody tr:not(:has(.empty))').count();
const settle = page => page.waitForFunction(() => document.querySelector('#refreshBtn').textContent === 'רענון');

(async () => {
  await new Promise(r => server.listen(0, r));
  const browser = WEBKIT ? await pw.webkit.launch() : await pw.chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'he-IL' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await attachApi(page);
  await page.goto(`http://localhost:${server.address().port}/admin.html`);

  // ----- כניסה -----
  await page.fill('#lName', 'דנה'); await page.fill('#lPass', 'לא נכון'); await page.click('#lBtn');
  await page.waitForFunction(() => document.querySelector('#lErr').textContent.length > 0);
  ok((await page.locator('#lErr').innerText()).includes('סיסמה שגויה') && await page.locator('#appView.hidden').count() === 1, `${TAG}סיסמה שגויה: נשארים במסך הכניסה`);
  await page.fill('#lPass', 'סוד-123'); await page.click('#lBtn');
  await page.waitForSelector('.order');
  ok(await page.evaluate(() => !!sessionStorage.getItem('gm-admin-token') && !sessionStorage.getItem('mh-admin-token')), `${TAG}כניסה תקינה, נשמרת בשם gm- בלבד`);

  // ----- הזמנות -----
  ok(await page.locator('.order').count() === 3, `${TAG}הזמנות: 3 הזמנות מוצגות`);
  const kp = await page.locator('#kpis').innerText();
  ok(/2\s*הזמנות חדשות/.test(kp) && /1\s*מיילים שלא נשלחו/.test(kp), `${TAG}מדדים: 2 הזמנות חדשות (בלי בדיקה), מייל אחד שלא נשלח`);
  const c1 = page.locator(`.order[data-order="${o1}"]`);
  ok((await c1.innerText()).includes('לתאם בערב') && (await c1.locator('.mailbad').count()) === 1, `${TAG}הזמנה: הערות הלקוח וסימון "מייל לא נשלח"`);
  await shot(page, 'orders');
  await layout(page, `${TAG}[1280px] הזמנות`);
  await c1.locator('[data-resend]').first().click();
  await page.waitForFunction(id => !document.querySelector(`.order[data-order="${id}"] .mailbad`), o1);
  ok(/^נשלח/.test(O(o1)['סטטוס מייל']) && env.mails.length === 3, `${TAG}"שלח שוב": המייל נשלח והסימון נעלם`);

  // שינוי סטטוס: שולמה
  await c1.locator('select').selectOption('שולמה');
  await page.waitForSelector('.modal');
  await page.fill('#mNote', 'קבלה 5521');
  await page.click('#mOk'); await page.waitForSelector('.modal', { state: 'detached' }); await settle(page);
  ok(O(o1)['סטטוס'] === 'שולמה' && /שולמה \(דנה\): קבלה 5521/.test(O(o1)['הערות צוות']), `${TAG}סטטוס "שולמה" עם הערת צוות נשמר בגיליון`);
  // "חזרה" בחלון מחזיר את הבחירה
  await c1.locator('select').selectOption('בוטלה');
  await page.click('.modal [data-mclose]');
  ok(await c1.locator('select').inputValue() === 'שולמה' && O(o1)['סטטוס'] === 'שולמה', `${TAG}"חזרה" בחלון: שום דבר לא משתנה`);
  for (const s of ['נשלחה לספק', 'סופקה']) {
    await page.locator(`.order[data-order="${o1}"] select`).selectOption(s);
    await page.click('#mOk'); await page.waitForSelector('.modal', { state: 'detached' }); await settle(page);
  }
  ok(O(o1)['סטטוס'] === 'סופקה' && env.T('פריטי הזמנה').filter(r => r['מספר הזמנה'] === o1).every(r => r['סטטוס הזמנה'] === 'סופקה'), `${TAG}נשלחה לספק ואז סופקה: מתעדכן גם בפריטי ההזמנה`);
  // ביטול והחזרה
  await page.locator(`.order[data-order="${o2}"] select`).selectOption('בוטלה');
  ok((await page.locator('.modal').innerText()).includes('אפשר להחזיר'), `${TAG}ביטול: הסבר בחלון`);
  await page.click('#mOk'); await page.waitForSelector('.modal', { state: 'detached' }); await settle(page);
  ok(O(o2)['סטטוס'] === 'בוטלה' && await page.locator(`.order.cancelled[data-order="${o2}"]`).count() === 1, `${TAG}הזמנה בוטלה ומוצגת כמבוטלת`);
  await page.locator(`.order[data-order="${o2}"] select`).selectOption('חדשה');
  await page.click('#mOk'); await page.waitForSelector('.modal', { state: 'detached' }); await settle(page);
  ok(O(o2)['סטטוס'] === 'חדשה', `${TAG}הזמנה שבוטלה הוחזרה ל"חדשה"`);
  await page.click('.chip[data-ost="test"]');
  ok(await page.locator('.order').count() === 1 && await page.locator('.order .p-test').count() === 1, `${TAG}סינון: הזמנות בדיקה`);
  await page.click('.chip[data-ost=""]');
  await page.fill('[data-f="oq"]', 'משה');
  ok(await page.locator('.order').count() === 1, `${TAG}חיפוש הזמנה לפי שם`);
  await page.fill('[data-f="oq"]', '');

  // ----- ריכוז כמויות -----
  await page.click('.tab[data-tab="totals"]');
  // ברירת מחדל: חדשה + שולמה + נשלחה לספק. o1 סופקה, o2 חדשה (OD1 x1), o3 בדיקה
  ok(await rows(page) === 1 && (await page.locator('#view tbody').innerText()).includes('OD1'), `${TAG}ריכוז: ברירת מחדל בלי "סופקה" ובלי בדיקה`);
  await page.check('[data-tot="סופקה"]');
  const t1 = await page.locator('#view tfoot').innerText();
  ok(await rows(page) === 2 && /\b4\b/.test(t1), `${TAG}ריכוז: סימון "סופקה" מוסיף את ההזמנה שסופקה (4 יחידות)`);
  await page.check('#incTest');
  ok(await rows(page) === 3, `${TAG}ריכוז: "כולל הזמנות בדיקה"`);
  await shot(page, 'totals');
  await page.uncheck('#incTest'); await page.uncheck('[data-tot="סופקה"]'); await page.uncheck('[data-tot="חדשה"]');
  ok(await rows(page) === 0, `${TAG}ריכוז: רק "שולמה" - אין כרגע`);

  // ----- מוצרים -----
  await page.click('.tab[data-tab="products"]');
  ok(await rows(page) === 73, `${TAG}מוצרים: 73`);
  await page.fill('[data-f="q"]', 'elda');
  ok(await rows(page) === 12, `${TAG}חיפוש "elda" (אותיות קטנות) מוצא 12 סטים`);
  await page.fill('[data-f="q"]', '150-04412');
  ok(await rows(page) === 10, `${TAG}חיפוש מק"ט 150-04412 מוצא 10 סטים`);
  await page.fill('[data-f="q"]', 'ELDA');
  await page.check('#selAll');
  await page.click('[data-bulk="inStock:0"]');
  ok((await page.locator('.modal li').count()) === 12, `${TAG}עדכון מרוכז: החלון מפרט את 12 הסטים`);
  await shot(page, 'bulk');
  await page.click('#mOk'); await page.waitForSelector('.modal', { state: 'detached' }); await settle(page);
  const elda = env.T('מוצרים').filter(r => /ELDA/.test(r['שם']));
  ok(elda.length === 12 && elda.every(r => r['במלאי'] === 'לא') && env.get('catalog').products.filter(p => !p.inStock).length === 12, `${TAG}12 הסטים סומנו "לא במלאי" בגיליון ובאתר`);
  ok(env.T('יומן שינויים').filter(r => r['שדה'] === 'במלאי' && r['מי'] === 'דנה').length === 12, `${TAG}12 שורות ביומן`);
  await page.fill('[data-f="q"]', '');
  ok(await page.locator('#selAll:not(:checked)').count() === 1 && (await page.locator('.bulk').innerText()).includes('סמנו'), `${TAG}אחרי העדכון הסימון מתנקה`);

  // מחיר
  await page.click('[data-price="OD2"]');
  await page.fill('#mPrice', 'abc'); await page.click('#mOk');
  ok((await page.locator('#mErr').innerText()).includes('לא תקין') && P('OD2')['מחיר'] === 1920, `${TAG}מחיר לא תקין: הודעה, לא נשמר`);
  await page.fill('#mPrice', '2,050.5'); await page.click('#mOk');
  await page.waitForSelector('.modal', { state: 'detached' }); await settle(page);
  ok(P('OD2')['מחיר'] === 2050.5 && env.get('catalog').products.find(p => p.id === 'OD2').price === 2050.5, `${TAG}שינוי מחיר נשמר ונכנס לאתר`);
  // מחיר שמישהו אחר שינה בינתיים
  env.setProduct('OD3', 'מחיר', 9999);
  await page.click('[data-price="OD3"]'); await page.fill('#mPrice', '2600'); await page.click('#mOk');
  await page.waitForFunction(() => document.querySelector('#mErr') && document.querySelector('#mErr').textContent.includes('השתנה'));
  ok(P('OD3')['מחיר'] === 9999, `${TAG}מחיר שהשתנה בינתיים: העדכון נדחה עם הסבר`);
  await page.keyboard.press('Escape');

  // מתגים בודדים
  await page.click('[data-flag="shown"][data-id="OD5"]'); await settle(page);
  ok(P('OD5')['מוצג'] === 'לא' && !env.get('catalog').products.some(p => p.id === 'OD5'), `${TAG}"מוסתר": המוצר נעלם מהאתר`);
  await page.click('[data-flag="inStock"][data-id="OD31"]'); await settle(page);
  ok(P('OD31')['במלאי'] === 'כן', `${TAG}מתג "במלאי" מחזיר מוצר למלאי`);
  await page.click('.chip[data-pst="hidden"]');
  ok(await rows(page) === 1, `${TAG}סינון "לא מוצג"`);
  await page.click('.chip[data-pst="all"]');
  await shot(page, 'products');
  await layout(page, `${TAG}[1280px] מוצרים`);

  // ----- יומן -----
  await page.click('.tab[data-tab="log"]');
  const logTxt = await page.locator('#view').innerText();
  ok(logTxt.includes('סטטוס הזמנה') && logTxt.includes('מחיר') && logTxt.includes('₪2,050.5') && logTxt.includes('מוצג'), `${TAG}יומן: סטטוסים, מחירים ומתגים`);
  await page.click('.chip[data-lf="מחיר"]');
  ok(await rows(page) === 1, `${TAG}יומן: סינון לפי מחיר`);
  await shot(page, 'log');

  // ----- טאבלט -----
  await page.setViewportSize({ width: 768, height: 1024 });
  for (const t of ['orders', 'products', 'totals', 'log']) { await page.click(`.tab[data-tab="${t}"]`); await layout(page, `${TAG}[768px] ${t}`); }

  // ----- אין חיבור / כניסה פגה -----
  await page.click('.tab[data-tab="products"]');
  offline = true;
  await page.click('[data-flag="inStock"][data-id="OD1"]');
  await page.waitForSelector('.toast.bad');
  ok((await page.locator('.toast').innerText()).includes('שום דבר לא השתנה') && P('OD1')['במלאי'] === 'כן', `${TAG}אין חיבור: הודעה ברורה, שום דבר לא השתנה`);
  offline = false;
  Object.keys(env.cache).filter(k => k.startsWith('adm-')).forEach(k => delete env.cache[k]);
  await page.click('#refreshBtn');
  await page.waitForSelector('#loginView:not(.hidden)');
  ok((await page.locator('#lErr').innerText()).includes('להיכנס מחדש'), `${TAG}כניסה שפגה: חוזרים למסך הכניסה עם הסבר`);

  ok(!errors.length, `${TAG}אין שגיאות JavaScript` + (errors.length ? ' -> ' + errors[0] : ''));
  const html = fs.readFileSync(path.join(ROOT, 'admin.html'), 'utf8');
  ok(!/[\u2013\u2014]/.test(html) && !/מבואות|צימר|תקציב|mh-admin/.test(html) && !/סוד|password\s*=/.test(html), 'admin.html: אין מקף ארוך, שאריות מהאתר הקודם או סיסמה');

  await browser.close(); server.close();
  ok.done();
})().catch(e => { console.error(e); process.exit(1); });
