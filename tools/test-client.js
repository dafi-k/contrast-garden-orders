// בדיקת צד הלקוח: האתר האמיתי בדפדפן, מול קוד השרת האמיתי בהדמיה של Google (בלי לגעת בשרת החי).
// הרצה: node test-client.js            (Chrome)
//        BROWSER=webkit node test-client.js   (Safari / WebKit)
const http = require('http'), fs = require('fs'), path = require('path');
const pw = require('playwright-core');
const { makeEnv, checker } = require('./mock-gas');
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
fs.mkdirSync(OUT, { recursive: true });
const ok = checker();
const P = require('../data/products.json').products;
const price = id => P.find(p => p.id === id).price;
const WEBKIT = process.env.BROWSER === 'webkit';
const TAG = WEBKIT ? '[webkit] ' : '';
// חלקים שאפשר להריץ במקביל: PART=375 / 768 / 1280 / edge (ברירת מחדל: הכל)
const PART = process.env.PART || 'all';
const WIDTHS = PART === 'all' ? [375, 768, 1280] : PART === 'edge' ? [] : [Number(PART)];

// ---------- אתר מקומי ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

// ---------- שרת Google מדומה ----------
let env, hooks = {};
function freshEnv(open = true) {
  env = makeEnv();
  env.ctx.setSetting_('פתוח להזמנות', open ? 'כן' : 'לא');
  env.ctx.setSetting_('נמעני מייל צוות', 'staff@example.com');
  hooks = {};
}
async function attachApi(page) {
  await page.route(/script\.google\.com/, async route => {
    const req = route.request();
    if (hooks.gate) await hooks.gate;
    if (hooks.offline) return route.abort('internetdisconnected');
    let out;
    if (req.method() === 'GET') {
      const q = Object.fromEntries(new URL(req.url()).searchParams);
      out = JSON.parse(env.ctx.doGet({ parameter: q }).s);
    } else {
      const body = req.postData();
      const b = JSON.parse(body);
      if (b.action === 'submitOrder' && hooks.beforeSubmit) hooks.beforeSubmit(b);
      out = JSON.parse(env.ctx.doPost({ postData: { contents: body } }).s);
      if (b.action === 'submitOrder' && hooks.dropAnswer) { hooks.dropAnswer--; return route.abort('connectionreset'); }
    }
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(out) });
  });
}

async function layout(page, label) {
  const r = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const tiny = [...document.querySelectorAll('button')].filter(b => b.offsetParent && !b.classList.contains('linkbtn'))
      .filter(b => { const x = b.getBoundingClientRect(); return x.height < 36 || x.width < 36; }).map(b => b.textContent.trim().slice(0, 15) || b.getAttribute('aria-label'));
    const small = [...document.querySelectorAll('body *')].filter(el => el.offsetParent && [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(el).fontSize) < 12).map(el => el.textContent.trim().slice(0, 20));
    return { overflow: document.documentElement.scrollWidth > vw + 1, tiny, small };
  });
  ok(!r.overflow, `${label}: אין גלילה אופקית`);
  ok(!r.tiny.length, `${label}: כפתורים לפחות 36px` + (r.tiny.length ? ' -> ' + r.tiny.slice(0, 4).join(' | ') : ''));
  ok(!r.small.length, `${label}: אין טקסט קטן מ-12px` + (r.small.length ? ' -> ' + r.small.slice(0, 4).join(' | ') : ''));
}
const shot = (page, name, full) => page.waitForTimeout(500).then(() => page.screenshot({ path: path.join(OUT, (WEBKIT ? 'wk-' : '') + name + '.png'), fullPage: !!full }));
const bodyText = page => page.evaluate(() => document.body.innerText);
const ordersCount = () => env.T('הזמנות').length;

async function newPage(browser, width, url = '/') {
  const ctx = await browser.newContext({ viewport: { width, height: width < 500 ? 812 : width < 1000 ? 1024 : 900 }, deviceScaleFactor: 2, isMobile: !WEBKIT && width < 1000, hasTouch: width < 1000, locale: 'he-IL' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await attachApi(page);
  await page.goto('http://localhost:' + server.address().port + url);
  return { ctx, page, errors };
}
const waitLive = page => page.waitForFunction(() => document.querySelector('#livePill').textContent.includes('מעודכנים'), null, { timeout: 15000 });

async function fillCustomer(page, x = {}) {
  await page.fill('#f-name', x.name ?? 'נועה כהן');
  await page.fill('#f-phone', x.phone ?? '+972 52-123-4567');
  await page.fill('#f-address', x.address ?? 'הדקל 12');
  await page.fill('#f-town', x.town ?? 'רמת גן');
  await page.fill('#f-note', x.note ?? '');
}

(async () => {
  await new Promise(r => server.listen(0, r));
  const browser = WEBKIT ? await pw.webkit.launch() : await pw.chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });

  // ===== 1. זרימה מלאה בשלושה רוחבים =====
  for (const width of WIDTHS) {
    const W = `${TAG}[${width}px]`;
    freshEnv();
    env.setProduct('OD5', 'מוצג', 'לא');
    env.setProduct('OD6', 'במלאי', 'לא');
    let release; hooks.gate = new Promise(r => { release = r; });
    const { ctx, page, errors } = await newPage(browser, width);
    await page.evaluate(() => localStorage.setItem('mh-orders-v1', '{"keep":1}')); // שמירה של האתר הישן - לא נוגעים

    await page.waitForSelector('.card');
    ok(await page.locator('.add-btn:not([disabled])').count() === 0, `${W} לפני שהשרת ענה: אי אפשר להוסיף לעגלה`);
    release(); hooks.gate = null;
    await waitLive(page);
    ok(await page.locator('.card').count() === 72 && await page.locator('.card[data-id="OD5"]').count() === 0, `${W} קטלוג: 72 מוצרים, OD5 ("לא מוצג") לא מופיע`);
    ok(await page.locator('.grp').count() === 6 && await page.locator('.tab').count() === 7, `${W} 6 קבוצות + טאב "הכל"`);
    const od6 = page.locator('.card[data-id="OD6"]');
    ok(await od6.locator('.badge-out').count() === 1 && await od6.locator('.add-btn').isDisabled(), `${W} "לא במלאי" מוצג כ"אזל מהמלאי" ואי אפשר להוסיף`);
    const t = await bodyText(page);
    ok(t.includes('המחירים כוללים מע"מ ואינם כוללים משלוח והרכבה'), `${W} נוסח המשלוח מופיע בקטלוג`);
    ok(!/תקציב|יתרה/.test(t), `${W} אין תקציב`);
    ok(await page.locator('.card[data-id="OD7"] .desc').innerText().then(s => s.includes('COBRA')), `${W} התיאור המלא מוצג`);
    await shot(page, `${width}-1-catalog`);
    await layout(page, `${W} קטלוג`);

    // הוספה לעגלה
    await page.click('.card[data-id="OD1"] [data-add]');
    await page.click('.card[data-id="OD1"] [data-inc]');
    await page.click('.tab[data-tab="סטים לפינת אוכל"]');
    ok(await page.locator('.card').count() === 14, `${W} טאב קבוצה מסנן (14 סטים)`);
    await page.click('.card[data-id="OD23"] [data-add]');
    const total = price('OD1') * 2 + price('OD23');
    ok((await page.locator('#cb-total').innerText()).replace(/\D/g, '') === String(total), `${W} פס תחתון: סה"כ ${total}`);
    ok((await page.locator('.tab.active .cnt').innerText()) === '3', `${W} מונה על הטאב`);

    // עגלה
    await page.click('#toCart');
    ok(await page.locator('#cartLines .line').count() === 2, `${W} עגלה: 2 שורות`);
    await page.click('#cartLines [data-linc="OD23"]');
    await page.click('#cartLines [data-ldec="OD23"]');
    await shot(page, `${width}-2-cart`, true);
    await layout(page, `${W} עגלה`);

    // פרטים
    await page.click('#toDetails');
    await page.click('#toSummary');
    ok(await page.locator('#custForm .inp.invalid').count() === 4, `${W} 4 שדות חובה מסומנים, הערות לא חובה`);
    await fillCustomer(page, { phone: '03-5551234' });
    await page.click('#toSummary');
    ok(await page.locator('#f-phone.invalid').count() === 1, `${W} טלפון קווי נדחה`);
    await fillCustomer(page, { note: '=SUM(1,2)\nלהתקשר לפני' });
    await shot(page, `${width}-3-details`, true);
    await layout(page, `${W} פרטים`);
    await page.click('#toSummary');
    ok(await page.locator('#s4.active').count() === 1, `${W} נייד עם +972 מתקבל`);
    ok((await page.locator('#custBox').innerText()).includes('להתקשר לפני'), `${W} סיכום: ההערה מוצגת`);

    // שינוי מחיר רגע לפני השליחה
    env.setProduct('OD23', 'מחיר', price('OD23') + 100);
    await page.click('#sendBtn');
    await page.waitForSelector('#probBanner');
    ok(ordersCount() === 0 && await page.locator('#sendBtn').isDisabled(), `${W} מחיר שהשתנה: ההזמנה לא נשלחה, צריך לאשר`);
    ok((await page.locator('#probBanner').innerText()).includes('OD23'), `${W} רואים איזה מחיר השתנה`);
    await shot(page, `${width}-4-price-changed`, true);
    await page.click('[data-accept]');
    ok(!(await page.locator('#sendBtn').isDisabled()), `${W} אחרי אישור אפשר לשלוח`);
    await shot(page, `${width}-4-summary`, true);
    await layout(page, `${W} סיכום`);

    await page.click('#sendBtn');
    await page.waitForSelector('#s5.active', { timeout: 15000 });
    const o = env.T('הזמנות')[0];
    ok(ordersCount() === 1 && o['סה"כ'] === total + 100 && o['טלפון'] === '0521234567', `${W} ההזמנה נשמרה עם המחיר המעודכן`);
    ok(o['הערות להזמנה'] === '=SUM(1,2)\nלהתקשר לפני', `${W} ההערה נשמרה כטקסט, עם מעבר שורה`);
    ok(/^GM-\d{6}-001$/.test(await page.locator('#okId').innerText()), `${W} מסך אישור: מספר הזמנה`);
    const ok5 = await bodyText(page);
    ok(ok5.includes('עותק ההזמנה יימסר לאחר התשלום בקופה') && ok5.includes('משלוח והרכבה בתיאום עם נציג'), `${W} מסך אישור: נוסח הקופה והמשלוח`);
    await page.waitForFunction(() => true);
    await page.waitForTimeout(300);
    ok(env.mails.length === 1 && env.mails[0].to === 'staff@example.com', `${W} נשלח מייל לצוות`);
    const ls = await page.evaluate(() => ({ cart: localStorage.getItem('gm-order-v1'), old: localStorage.getItem('mh-orders-v1') }));
    ok(ls.cart === null, `${W} העגלה והפרטים נמחקו מהמכשיר`);
    ok(ls.old === '{"keep":1}', `${W} השמירה של האתר הישן לא נגעה`);
    await shot(page, `${width}-5-done`, true);
    await layout(page, `${W} אישור`);
    await page.reload(); await waitLive(page);
    ok(await page.locator('#s1.active').count() === 1 && (await page.locator('#cb-count').innerText()) === 'העגלה ריקה', `${W} אחרי רענון: עגלה ריקה`);
    ok(!errors.length, `${W} אין שגיאות JavaScript` + (errors.length ? ' -> ' + errors[0] : ''));
    await ctx.close();
  }

  if (PART !== 'all' && PART !== 'edge') { await browser.close(); server.close(); return ok.done(); }
  // ===== 2. מקרי קצה (טלפון) =====
  const W = TAG + '[375px]';
  const toSummary = async (page, ids = ['OD1']) => {
    for (const id of ids) await page.click(`.card[data-id="${id}"] [data-add]`);
    await page.click('#toCart'); await page.click('#toDetails');
    await fillCustomer(page); await page.click('#toSummary');
  };

  // שמירה בדפדפן אחרי רענון באמצע
  freshEnv();
  let { ctx, page } = await newPage(browser, 375);
  await waitLive(page);
  await toSummary(page, ['OD1', 'OD31']);
  await page.reload(); await waitLive(page);
  ok(await page.locator('#s4.active').count() === 1 && await page.locator('#sumLines .line').count() === 2, `${W} רענון באמצע: חוזרים לסיכום עם העגלה והפרטים`);

  // פריט שאזל בזמן השליחה (בין הבדיקה המוקדמת לשליחה)
  hooks.beforeSubmit = () => { env.setProduct('OD31', 'במלאי', 'לא'); hooks.beforeSubmit = null; };
  await page.click('#sendBtn');
  await page.waitForFunction(() => document.querySelector('#sumBanner').innerText.includes('לא נשלחה'));
  const ban = await page.locator('#sumBanner').innerText();
  ok(ordersCount() === 0 && ban.includes('OD31') && ban.includes('SORENTO'), `${W} פריט שאזל בשרת: שום דבר לא נשמר, והפריט מצוין בשם`);
  ok(await page.locator('#sendBtn').isDisabled() && await page.locator('#sumLines .line.bad').count() === 1, `${W} השורה מסומנת באדום והשליחה חסומה`);
  await shot(page, '375-6-unavailable', true);
  await page.click('#s4 [data-go="2"]');
  await page.click('#cartLines [data-rm="OD31"]');
  await page.click('#toDetails'); await page.click('#toSummary');

  // ניתוק: השרת שמר אבל התשובה לא הגיעה, ואז שליחה חוזרת
  hooks.dropAnswer = 1;
  await page.click('#sendBtn');
  await page.waitForFunction(() => document.querySelector('#sumBanner').innerText.includes('לא התקבלה תשובה'));
  ok(ordersCount() === 1, `${W} ניתוק: ההזמנה נשמרה בשרת והאתר מציג "לא התקבלה תשובה"`);
  await page.click('#sendBtn');
  await page.waitForSelector('#s5.active');
  ok(ordersCount() === 1 && env.T('פריטי הזמנה').length === 1, `${W} שליחה חוזרת אחרי ניתוק: אין הזמנה כפולה`);
  await ctx.close();

  // הזמנה שנייה מאותו טלפון
  ({ ctx, page } = await newPage(browser, 375));
  await waitLive(page);
  await toSummary(page, ['OD2']);
  await page.click('#sendBtn'); await page.waitForSelector('#s5.active');
  ok(ordersCount() === 2, `${W} אותו טלפון: הזמנה נוספת נשמרת`);
  await ctx.close();

  // פריט שהוסתר בזמן שהוא בעגלה
  freshEnv();
  ({ ctx, page } = await newPage(browser, 375));
  await waitLive(page);
  await page.click('.card[data-id="OD1"] [data-add]'); await page.click('.card[data-id="OD2"] [data-add]');
  env.setProduct('OD2', 'מוצג', 'לא');
  await page.evaluate(() => loadLive());
  await page.waitForFunction(() => document.querySelector('#cb-count').innerText === 'פריט אחד');
  await page.click('#toCart');
  ok((await page.locator('#cartBanner').innerText()).includes('הוסרו מהעגלה'), `${W} פריט שהוסתר יוצא מהעגלה, והלקוח רואה איזה`);
  await ctx.close();

  // אין חיבור
  freshEnv(); hooks.offline = true;
  ({ ctx, page } = await newPage(browser, 375));
  await page.waitForFunction(() => document.querySelector('#livePill').textContent.includes('אין חיבור'), null, { timeout: 25000 });
  ok(await page.locator('.add-btn:not([disabled])').count() === 0 && (await bodyText(page)).includes('נסו שוב'), `${W} אין חיבור: הודעה ברורה, אי אפשר להוסיף`);
  hooks.offline = false;
  await page.click('[data-retry]'); await waitLive(page);
  ok(await page.locator('.add-btn:not([disabled])').count() > 0, `${W} "נסו שוב" מחזיר את האתר לפעולה`);
  await ctx.close();

  // אתר סגור, ואז הזמנת בדיקה עם קוד
  freshEnv(false);
  ({ ctx, page } = await newPage(browser, 375));
  await waitLive(page);
  ok((await bodyText(page)).includes('שליחת הזמנות סגורה'), `${W} אתר סגור: הודעה בקטלוג`);
  await toSummary(page);
  ok(await page.locator('#sendBtn').isDisabled(), `${W} אתר סגור: אי אפשר לשלוח`);
  await ctx.close();
  const code = env.ctx.getSettings_()['קוד בדיקה'];
  ({ ctx, page } = await newPage(browser, 375, '/?test=' + code));
  await waitLive(page);
  await toSummary(page);
  await page.click('#sendBtn'); await page.waitForSelector('#s5.active');
  ok(/^TEST-/.test(await page.locator('#okId').innerText()) && await page.locator('#okTest:not(.hidden)').count() === 1, `${W} קוד בדיקה: הזמנת TEST`);
  await page.click('#newOrder');
  ok(await page.evaluate(() => sessionStorage.getItem('gm-test')) === null, `${W} "הזמנה חדשה" מבטל מצב בדיקה`);
  await ctx.close();

  // התחלה מחדש
  freshEnv();
  ({ ctx, page } = await newPage(browser, 375));
  await waitLive(page);
  await page.click('.card[data-id="OD1"] [data-add]');
  await page.click('#restartBtn');
  await page.click('[data-reset]');
  ok((await page.locator('#cb-count').innerText()) === 'העגלה ריקה' && await page.evaluate(() => localStorage.getItem('gm-order-v1')) === null, `${W} התחלה מחדש מנקה את המכשיר`);
  await ctx.close();

  // ===== 3. טקסטים בקובץ =====
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  ok(!/[\u2013\u2014]/.test(html), 'index.html: אין מקף ארוך');
  ok(!/מבואות|צימר|תקציב|mh-/.test(html), 'index.html: אין שאריות מהאתר הקודם');

  await browser.close();
  server.close();
  ok.done();
})().catch(e => { console.error(e); process.exit(1); });
