// בדיקות קוד השרת: הקמה, קטלוג, שליחת הזמנה, ניהול. הרצה: node test-server.js
const { makeEnv, newReq, checker } = require('./mock-gas');
const P = require('../data/products.json').products;
const ok = checker();
const CUST = (x = {}) => ({ name: 'רות לוי', address: 'הגפן 3', town: 'חיפה', phone: '052-1234567', note: '', ...x });
const order = (env, lines, x = {}) => env.post({ action: 'submitOrder', customer: CUST(x.customer), lines, requestId: x.requestId || newReq(), testCode: x.testCode || '', ...(x.body || {}) });
const open = (opts) => { const e = makeEnv(opts); e.ctx.setSetting_('פתוח להזמנות', 'כן'); return e; };
const price = id => P.find(p => p.id === id).price;

// ---------- הקמה ----------
let env = makeEnv();
let rows = env.T('מוצרים');
ok(rows.length === 73, 'הקמה: יובאו 73 מוצרים');
ok(P.every(p => { const r = rows.find(x => x['מזהה'] === p.id); return r && r['מחיר'] === p.price && r['מתנה'] === p.gift && r['מק"ט'] === p.sku && r['תיאור מורחב'] === p.desc && r['קבוצה'] === p.group && r['במלאי'] === 'כן' && r['מוצג'] === 'כן'; }), 'הקמה: מחיר, מתנה, מק"ט, תיאור וקבוצה זהים למקור, הכל "במלאי" ו"מוצג"');
ok(!env.sheets['גיליון1'] && Object.keys(env.sheets).length === 5, 'הקמה: 5 לשוניות, הגיליון הריק נמחק');
env.setProduct('OD1', 'מחיר', 1); env.ctx.setSetting_('קוד בדיקה', ''); env.ctx.setSetting_('נמעני מייל צוות', 'a@b.co');
env.ctx.setupSheet();
rows = env.T('מוצרים');
ok(rows.length === 73 && rows[0]['מחיר'] === 1, 'הקמה חוזרת: לא משכפלת ולא דורסת מחיר שעודכן');
ok(env.ctx.getSettings_()['קוד בדיקה'] === '' && env.ctx.getSettings_()['נמעני מייל צוות'] === 'a@b.co', 'הקמה חוזרת: לא מחזירה קוד בדיקה שנמחק ולא נוגעת בנמענים');
{ const e = makeEnv({ noFetch: true, noSetup: true }); let msg = ''; try { e.ctx.setupSheet(); } catch (x) { msg = x.message; }
  e.opts.noFetch = false; e.ctx.setupSheet();
  ok(/לא נטענה/.test(msg) && e.T('מוצרים').length === 73 && /^test\d{6}$/.test(e.ctx.getSettings_()['קוד בדיקה']), 'הקמה כשהאתר עוד לא באוויר: שגיאה ברורה, והרצה חוזרת משלימה'); }

// ---------- קטלוג ----------
env = open();
let cat = env.get('catalog');
ok(cat.ok && cat.open && cat.products.length === 73 && cat.products[0].inStock === true, 'קטלוג: 73 מוצרים');
env.setProduct('OD5', 'מוצג', 'לא'); env.setProduct('OD6', 'במלאי', 'לא'); env.setProduct('OD7', 'מחיר', '');
cat = env.get('catalog');
const ids = cat.products.map(p => p.id);
ok(!ids.includes('OD5'), '"לא מוצג" לא מופיע בקטלוג');
ok(cat.products.find(p => p.id === 'OD6').inStock === false, '"לא במלאי" מופיע ומסומן');
ok(!ids.includes('OD7'), 'מוצר בלי מחיר לא מוצג');
ok(!/נמעני|@|קוד בדיקה/.test(JSON.stringify(cat)), 'הקטלוג לא חושף הגדרות');

// ---------- הזמנה ----------
env = open();
let r = order(env, [{ id: 'OD1', qty: 2, price: 1 }, { id: 'OD23', qty: 1, subtotal: 5 }], { body: { total: 3 } });
const want = price('OD1') * 2 + price('OD23');
ok(r.ok && r.total === want && env.T('הזמנות')[0]['סה"כ'] === want, `מחיר מזויף מהאתר לא משפיע (סה"כ ${want})`);
ok(/^GM-\d{6}-001$/.test(r.orderId), 'מספר הזמנה: ' + r.orderId);
let o = env.T('הזמנות')[0], it = env.T('פריטי הזמנה');
ok(o['טלפון'] === '0521234567' && o['תאריך'] instanceof Date && o['סטטוס'] === 'חדשה' && o['סטטוס מייל'] === 'ממתין', 'גיליון: טלפון עם 0, תאריך ושעה, חדשה, ממתין');
ok(it.length === 2 && it[0]['כמות'] === 2 && it[0]['סה"כ שורה'] === price('OD1') * 2 && /שמשייה/.test(it[1]['מתנה']) && it[0]['מק"ט'] === P[0].sku, 'גיליון: פריטים, כמויות, מתנה ומק"ט');
ok(o['הערות להזמנה'] === '', 'הזמנה בלי הערה נשלחת כרגיל');
r = order(env, [{ id: 'OD2', qty: 1 }]);
ok(r.ok && /-002$/.test(r.orderId) && env.T('הזמנות').length === 2, 'אותו טלפון: הזמנה שנייה נשמרת');

// פריט לא זמין
const before = JSON.stringify([env.T('הזמנות').length, env.T('פריטי הזמנה').length, env.props.ORDER_SEQ]);
const same = () => JSON.stringify([env.T('הזמנות').length, env.T('פריטי הזמנה').length, env.props.ORDER_SEQ]) === before;
env.setProduct('OD31', 'במלאי', 'לא');
r = order(env, [{ id: 'OD1', qty: 1 }, { id: 'OD31', qty: 1 }]);
ok(!r.ok && r.code === 'unavailable' && r.items.length === 1 && r.items[0].name.includes('SORENTO') && r.items[0].reason === 'out' && same(), '"לא במלאי" בזמן השליחה: כל ההזמנה נחסמת, הפריט מצוין בשם, שום דבר לא נשמר');
env.setProduct('OD32', 'מוצג', 'לא');
r = order(env, [{ id: 'OD32', qty: 1 }]);
ok(r.code === 'unavailable' && r.items[0].reason === 'hidden' && same(), '"לא מוצג": נחסם');
ok(order(env, [{ id: 'constructor', qty: 1 }]).code === 'unavailable' && order(env, [{ id: 'XX9', qty: 1 }]).code === 'unavailable' && same(), 'מזהה לא קיים: נחסם');

// אותו מזהה בקשה
const req = newReq();
const a = order(env, [{ id: 'OD3', qty: 1 }], { requestId: req });
env.ctx.setSetting_('פתוח להזמנות', 'לא');
const b = order(env, [{ id: 'OD3', qty: 1 }], { requestId: req });
ok(a.ok && b.ok && b.already && a.orderId === b.orderId && b.total === a.total && b.lines.length === 1 && b.customer.phone === '0521234567' && env.T('הזמנות').filter(x => x['מזהה בקשה'] === req).length === 1, 'שליחה חוזרת עם אותו מזהה: אותה הזמנה, בלי כפילות');
env.ctx.setSetting_('פתוח להזמנות', 'כן');
ok(order(env, [{ id: 'OD3', qty: 1 }], { requestId: 'x' }).code === 'invalid', 'בלי מזהה בקשה תקין: נדחה');

// מחיקת שורה לא יוצרת מספר כפול
const last = env.T('הזמנות').at(-1)['מספר הזמנה'];
env.sheets['הזמנות'].data.pop();
r = order(env, [{ id: 'OD1', qty: 1 }]);
ok(r.ok && r.orderId !== last, `אחרי מחיקת ${last} המספר הבא הוא ${r.orderId}`);
env.props.ORDER_SEQ = '0';
const r2 = order(env, [{ id: 'OD1', qty: 1 }]);
ok(Number(r2.orderId.split('-')[2]) === Number(r.orderId.split('-')[2]) + 1, 'גם אם המונה אופס: ממשיכים מהמספר הגבוה בגיליון');
env.props.ORDER_SEQ = '999';
ok(/-1000$/.test(order(env, [{ id: 'OD1', qty: 1 }]).orderId), 'מעל 999 הזמנות: המספר ממשיך ל-1000');

// טקסט מסוכן
r = order(env, [{ id: 'OD1', qty: 1 }], { customer: { name: '=HYPERLINK("x")', address: '12-5', town: '+1', note: '=1+1\nשורה שנייה' } });
o = env.T('הזמנות').at(-1);
ok(o['שם מלא'] === '=HYPERLINK("x")' && o['כתובת'] === '12-5' && o['ישוב'] === '+1', 'טקסט שנראה כנוסחה או כתאריך נשמר כטקסט');
ok(o['הערות להזמנה'] === '=1+1\nשורה שנייה', 'הערה: נשמרת כטקסט, עם מעבר שורה');
ok(order(env, [{ id: 'OD1', qty: 1 }], { customer: { note: 'א'.repeat(900) } }).customer.note.length === 500, 'הערה ארוכה נחתכת ל-500 תווים');

// ולידציה
const badCust = (x, re) => { const q = order(env, [{ id: 'OD1', qty: 1 }], { customer: x }); return q.code === 'invalid' && re.test(q.error); };
ok(badCust({ name: '' }, /שם/) && badCust({ address: ' ' }, /כתובת/) && badCust({ town: '' }, /ישוב/), 'שדות חובה: שם, כתובת, ישוב');
ok(['03-1234567', '05212345', '', '1521234567', '05212345678'].every(p => badCust({ phone: p }, /טלפון/)), 'טלפון לא תקין נדחה');
ok(['+972-52-1234567', '972521234567', '052 123 4567'].every(p => order(env, [{ id: 'OD1', qty: 1 }], { customer: { phone: p } }).customer.phone === '0521234567'), 'טלפון עם 972+ או רווחים מתקבל');
ok([0, -1, 1.5, 1000, '2', null].every(q => order(env, [{ id: 'OD1', qty: q }]).code === 'invalid') && order(env, []).code === 'invalid', 'כמות לא תקינה ועגלה ריקה נדחות');
r = order(env, [{ id: 'OD1', qty: 1 }, { id: 'OD1', qty: 2 }]);
ok(r.lines.length === 1 && r.lines[0].qty === 3, 'אותו מוצר בשתי שורות מתאחד');

// סגור / בדיקה / עומס
env.ctx.setSetting_('פתוח להזמנות', 'לא');
ok(order(env, [{ id: 'OD1', qty: 1 }]).code === 'closed', 'אתר סגור: הזמנה רגילה נדחית');
const code = env.ctx.getSettings_()['קוד בדיקה'];
r = order(env, [{ id: 'OD1', qty: 1 }], { testCode: code });
ok(r.ok && r.test && /^TEST-/.test(r.orderId) && env.T('הזמנות').at(-1)['הערות צוות'] === 'הזמנת בדיקה', 'אתר סגור + קוד בדיקה: הזמנת TEST');
env.ctx.setSetting_('קוד בדיקה', '');
ok(order(env, [{ id: 'OD1', qty: 1 }], { testCode: '' }).code === 'closed', 'קוד בדיקה ריק לא פותח את האתר');
env.ctx.setSetting_('פתוח להזמנות', 'כן'); env.setLockBusy(true);
ok(order(env, [{ id: 'OD1', qty: 1 }]).code === 'busy', 'נעילה תפוסה: "המערכת עמוסה"');
env.setLockBusy(false);

// תקלה באמצע הכתיבה
{ let on = true; const e = open({ failOn: (n, v) => on && n === 'הזמנות' && Array.isArray(v) && /^GM-/.test(String(v[0][0])) });
  const q = newReq(), x = order(e, [{ id: 'OD1', qty: 1 }], { requestId: q }); on = false;
  const y = order(e, [{ id: 'OD1', qty: 1 }], { requestId: q });
  ok(!x.ok && y.ok && !y.already && e.T('הזמנות').length === 1 && x.orderId !== y.orderId, 'תקלה באמצע הכתיבה: אין הזמנה חלקית, ושליחה חוזרת מצליחה'); }

// הגיליון מתמלא
{ const e = open({ maxRows: 80 }); let all = true;
  for (let i = 0; i < 30; i++) all = all && order(e, P.slice(0, 5).map(p => ({ id: p.id, qty: 1 }))).ok;
  ok(all && e.T('פריטי הזמנה').length === 150 && e.T('פריטי הזמנה').at(-1)['מק"ט'] === P[4].sku, 'הלשונית מתמלאת: נוספות שורות לבד והפורמט נשמר'); }

// ---------- ניהול ----------
env = open(); env.props.ADMIN_PASSWORD = 'סוד-123';
const acts = [{ action: 'adminData' }, { action: 'setPrice', id: 'OD1', price: 5, old: 1920 }, { action: 'setFlags', ids: ['OD1'], field: 'inStock', value: false }, { action: 'setOrderStatus', orderId: 'x', status: 'שולמה' }, { action: 'resendEmail', orderId: 'x' }];
ok(acts.every(x => env.post(x).code === 'auth' && env.post({ ...x, token: 'זיוף' }).code === 'auth') && env.T('מוצרים')[0]['מחיר'] === 1920, 'כל פעולת ניהול בלי כניסה נדחית');
ok(!env.post({ action: 'adminLogin', name: 'דנה', password: 'לא' }).ok, 'סיסמה שגויה נדחית');
const token = env.post({ action: 'adminLogin', name: 'דנה', password: 'סוד-123' }).token;
const adm = x => env.post({ token, ...x });
ok(!!token && adm({ action: 'adminData' }).products.length === 73, 'כניסה תקינה, 73 מוצרים');

r = adm({ action: 'setPrice', id: 'OD1', price: 1990.5, old: 1920 });
let log = env.T('יומן שינויים');
ok(r.ok && env.get('catalog').products.find(p => p.id === 'OD1').price === 1990.5, 'שינוי מחיר נכנס מיד לקטלוג');
ok(log.length === 1 && log[0]['מי'] === 'דנה' && log[0]['ערך ישן'] === 1920 && log[0]['ערך חדש'] === 1990.5 && log[0]['תאריך'] instanceof Date, 'יומן: מי, מתי, מחיר ישן, מחיר חדש');
r = adm({ action: 'setPrice', id: 'OD1', price: 2000, old: 1920 });
ok(!r.ok && r.code === 'changed' && r.price === 1990.5, 'מחיר שמישהו אחר שינה בינתיים: העדכון נדחה');
ok([0, -5, 'abc', null, 1e9].every(x => !adm({ action: 'setPrice', id: 'OD1', price: x, old: 1990.5 }).ok) && env.T('יומן שינויים').length === 1, 'מחיר לא תקין נדחה ולא נרשם');

const elda = P.filter(p => /ELDA/.test(p.name)).map(p => p.id);
r = adm({ action: 'setFlags', ids: elda, field: 'inStock', value: false });
ok(r.ok && r.changed === elda.length && env.get('catalog').products.filter(p => !p.inStock).length === elda.length && env.T('יומן שינויים').length === 1 + elda.length, `עדכון מרוכז: ${elda.length} סטים עם ELDA סומנו "לא במלאי" ונרשמו ביומן`);
ok(adm({ action: 'setFlags', ids: elda, field: 'inStock', value: false }).changed === 0 && env.T('יומן שינויים').length === 1 + elda.length, 'סימון חוזר לא נרשם שוב');
ok(!adm({ action: 'setFlags', ids: ['OD1', 'אין'], field: 'shown', value: false }).ok && env.get('catalog').products.length === 73, 'מזהה שגוי ברשימה: שום דבר לא מתעדכן');
ok(!adm({ action: 'setFlags', ids: ['OD1'], field: 'מחיר', value: true }).ok && !adm({ action: 'setFlags', ids: ['OD1'], field: 'shown', value: 'כן' }).ok, 'שדה או ערך לא תקינים נדחים');
adm({ action: 'setFlags', ids: ['OD2'], field: 'shown', value: false });
ok(env.get('catalog').products.length === 72 && adm({ action: 'adminData' }).products.length === 73, '"לא מוצג": נעלם מהאתר, נשאר בניהול');

const oid = order(env, [{ id: 'OD1', qty: 2 }], { customer: { note: 'לתאם בערב' } }).orderId;
const st = () => [env.T('הזמנות')[0]['סטטוס'], env.T('פריטי הזמנה')[0]['סטטוס הזמנה']].join();
let good = true; const logBefore = env.T('יומן שינויים').length;
['שולמה', 'נשלחה לספק', 'סופקה', 'בוטלה', 'חדשה'].forEach(s => { good = good && adm({ action: 'setOrderStatus', orderId: oid, status: s, note: s === 'בוטלה' ? 'הלקוח ביטל' : '' }).ok && st() === s + ',' + s; });
ok(good, 'חמשת הסטטוסים: מתעדכנים בהזמנה ובפריטים, ואפשר להחזיר הזמנה שבוטלה');
{ const L = env.T('יומן שינויים').slice(logBefore);
  ok(L.length === 5 && L[0]['מזהה'] === oid && L[0]['שדה'] === 'סטטוס הזמנה' && L[0]['ערך ישן'] === 'חדשה' && L[0]['ערך חדש'] === 'שולמה' && L[0]['מי'] === 'דנה'
    && L[4]['ערך ישן'] === 'בוטלה' && L[4]['ערך חדש'] === 'חדשה', 'כל שינוי סטטוס נרשם ביומן: מי, מאיזה סטטוס ולאיזה');
  adm({ action: 'setOrderStatus', orderId: oid, status: 'חדשה' });
  ok(env.T('יומן שינויים').length === logBefore + 5, 'אותו סטטוס שוב: לא נרשם ביומן');
  ok(!adm({ action: 'setOrderStatus', orderId: oid, status: 'אושרה' }).ok, 'הסטטוס הישן "אושרה" כבר לא מתקבל');
  const dd = adm({ action: 'adminData' });
  ok(dd.statuses.join() === 'חדשה,שולמה,נשלחה לספק,סופקה,בוטלה' && dd.log[0].field === 'סטטוס הזמנה' && dd.log[0].id === oid, 'ניהול: רשימת הסטטוסים, והיומן כולל שינויי סטטוס'); }
ok(/בוטלה \(דנה\): הלקוח ביטל/.test(env.T('הזמנות')[0]['הערות צוות']) && !adm({ action: 'setOrderStatus', orderId: oid, status: 'אחר' }).ok, 'הערת צוות נשמרת, סטטוס לא מוכר נדחה');
let d = adm({ action: 'adminData' });
ok(d.orders[0].note === 'לתאם בערב' && d.orders[0].lines[0].price === 1990.5 && d.orders[0].lines[0].img === 'OD1.webp', 'ניהול: הערת הלקוח ופירוט ההזמנה');
adm({ action: 'setPrice', id: 'OD1', price: 3000, old: 1990.5 });
d = adm({ action: 'adminData' });
ok(d.orders[0].total === 3981 && d.orders[0].lines[0].price === 1990.5, 'שינוי מחיר לא משנה הזמנה קיימת');
ok(!/סוד-123/.test(JSON.stringify(d)), 'הסיסמה לא מוחזרת');
for (let i = 0; i < 10; i++) env.post({ action: 'adminLogin', name: 'דנה', password: 'x' });
ok(/10 דקות/.test(env.post({ action: 'adminLogin', name: 'דנה', password: 'סוד-123' }).error), 'אחרי 10 ניסיונות שגויים הכניסה נחסמת');
ok(!env.post({ action: 'constructor' }).ok && !env.post('{לא תקין').ok && !env.get('אחר').ok, 'פעולה לא מוכרת או בקשה פגומה: שגיאה מסודרת');
ok.done();
