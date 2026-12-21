// בדיקות מייל, Excel וגיבוי אוטומטי. הרצה: node test-mail.js
const fs = require('fs'), path = require('path');
const { makeEnv, openXlsx, newReq, checker } = require('./mock-gas');
const ok = checker();
const NOTE = 'המחירים כוללים מע"מ ואינם כוללים משלוח והרכבה. משלוח והרכבה בתיאום עם נציג.';
const open = (opts) => { const e = makeEnv(opts); e.ctx.setSetting_('פתוח להזמנות', 'כן'); e.ctx.setSetting_('נמעני מייל צוות', 'one@example.com, two@example.com'); return e; };
const order = (e, lines, c = {}, x = {}) => e.post({ action: 'submitOrder', lines, requestId: newReq(), customer: { name: 'רות <לוי>', address: 'הגפן 3', town: 'חיפה', phone: '0521234567', ...c }, ...x });
const mail = (e, id, phone = '0521234567') => e.post({ action: 'sendOrderEmail', orderId: id, phone });
const status = (e, id) => e.T('הזמנות').find(r => r['מספר הזמנה'] === id)['סטטוס מייל'];
const cells = ws => { const out = []; ws.eachRow(r => r.eachCell(c => out.push(c.value && c.value.richText ? c.value.richText.map(x => x.text).join('') : c.value))); return out; };

(async () => {
  let e = open();
  const longNote = '=להתקשר לפני\nקומה 3 בלי מעלית. ' + 'פרטים נוספים '.repeat(30);
  let r = order(e, [{ id: 'OD23', qty: 2 }, { id: 'OD5', qty: 1 }, { id: 'OD14', qty: 1 }], { note: longNote });
  ok(!mail(e, r.orderId, '0500000000').ok && !e.mails.length, 'בקשת מייל עם טלפון לא תואם נדחית');
  let m = mail(e, r.orderId);
  ok(m.ok && m.emailed && e.mails.length === 1, 'המייל נשלח');
  const M = e.mails[0], H = M.htmlBody;
  ok(M.to === 'one@example.com,two@example.com' && !M.cc && !M.bcc, 'שני נמענים מההגדרות, בלי עותק ללקוח');
  ok(M.subject.includes(r.orderId) && M.name === 'קטלוג הזמנות ריהוט גן ומרפסת', 'נושא ושם שולח');
  ok(Object.keys(M.inlineImages).length === 3 && Object.keys(M.inlineImages).every(k => H.includes('cid:' + k)) && !/src="http/.test(H), '3 תמונות בתוך המייל, בלי קישורים חיצוניים');
  ok(H.includes('רות &lt;לוי&gt;') && !H.includes('<לוי>'), 'טקסט מהלקוח לא נכנס כקוד');
  ok(H.includes('0521234567') && H.includes('הגפן 3') && H.includes('חיפה'), 'פרטי הלקוח במייל');
  ok(H.includes('הערות להזמנה') && H.includes('=להתקשר לפני<br>קומה 3'), 'הערות להזמנה במייל');
  ok(H.includes('במתנה:</b> שמשייה ROMA') && H.includes('ברגלי מתכת') && H.includes('ברגלי פלסטיק'), 'מתנה ותיאור מלא (סוג הרגל) במייל');
  ok(H.includes(NOTE.replace(/"/g, '&quot;')) && H.includes('₪13,440'), 'נוסח המשלוח וסה"כ');
  ok(/^נשלח \d\d\/\d\d\/\d{4} \d\d:\d\d$/.test(status(e, r.orderId)), 'סטטוס מייל: ' + status(e, r.orderId));

  // Excel
  const X = M.attachments[0], { ws, wb, buf } = await openXlsx(X), C = cells(ws), O = e.T('הזמנות')[0];
  ok(M.attachments.length === 1 && /\.xlsx$/.test(X.name) && !/[<>:]/.test(X.name) && X.type.includes('spreadsheetml'), 'Excel מצורף: ' + X.name);
  ok(ws.getImages().length === 3 && wb.model.media.length === 3 && ws.views[0].rightToLeft, 'Excel נפתח תקין, 3 תמונות, מימין לשמאל');
  ok(C.includes(13440) && C.includes(11200) && C.includes('OD23') && C.includes(NOTE), 'Excel: סכומים, קודים ונוסח המשלוח');
  ok(C.some(v => /במתנה: שמשייה ROMA/.test(v)) && C.includes(O['הערות להזמנה']) && C.includes('0521234567'), 'Excel: מתנה, הערות וטלפון');
  let noteRow; ws.eachRow(x => { if (x.getCell(1).value === 'הערות להזמנה') noteRow = x; });
  ok(noteRow.height > 60 && noteRow.getCell(2).alignment.wrapText, 'Excel: הערה ארוכה נשברת לשורות והשורה גבוהה');
  ok(/^https:\/\/drive/.test(O['קובץ Excel']), 'קובץ ה-Excel נשמר ב-Drive ומקושר בגיליון');
  fs.mkdirSync(path.join(__dirname, 'shots'), { recursive: true });
  fs.writeFileSync(path.join(__dirname, 'shots', 'order-sample.xlsx'), buf);
  fs.writeFileSync(path.join(__dirname, 'shots', 'mail-sample.html'), '<meta charset="utf-8">' + H.replace(/cid:(img\d+)/g, (x, k) => 'data:image/jpeg;base64,' + M.inlineImages[k].bytes.toString('base64')));

  // אין שליחה כפולה
  m = mail(e, r.orderId);
  ok(m.emailed && m.already && e.mails.length === 1, 'בקשה חוזרת לא שולחת מייל שני');
  r = order(e, [{ id: 'OD1', qty: 1 }]);
  e.cache['mailclaim-' + r.orderId] = '1';
  ok(mail(e, r.orderId).pending && e.mails.length === 1, 'שליחה מקבילה: לא נשלח פעמיים');
  delete e.cache['mailclaim-' + r.orderId];
  mail(e, r.orderId);
  ok(!e.mails[1].htmlBody.includes('הערות להזמנה') && !cells((await openXlsx(e.mails[1].attachments[0])).ws).includes('הערות להזמנה'), 'הזמנה בלי הערה: אין שורת הערות במייל וב-Excel');
  ok(Object.keys(e.cache).every(k => !/^mailclaim/.test(k)), 'התפיסה משתחררת אחרי השליחה');

  // כשלים
  e.opts.mailThrows = 'תקלה';
  r = order(e, [{ id: 'OD1', qty: 1 }]);
  m = mail(e, r.orderId);
  ok(m.ok && !m.emailed && status(e, r.orderId) === 'לא נשלח: תקלה' && e.T('הזמנות').length === 3, 'כשל במייל לא מבטל את ההזמנה');
  e.opts.mailThrows = '';
  e.props.ADMIN_PASSWORD = 'p';
  const token = e.post({ action: 'adminLogin', name: 'דנה', password: 'p' }).token;
  let q = e.post({ action: 'resendEmail', token, orderId: r.orderId });
  ok(q.ok && q.attached && /שליחה חוזרת - דנה/.test(status(e, r.orderId)) && Object.keys(e.files).length === 3, '"שלח שוב" עובד, עם אותו קובץ Excel');
  e.opts.quota = 1;
  r = order(e, [{ id: 'OD1', qty: 1 }]); mail(e, r.orderId);
  ok(/מכסת/.test(status(e, r.orderId)), 'מכסה יומית נגמרה: נרשם בסטטוס');
  e.opts.quota = 1500; e.ctx.setSetting_('נמעני מייל צוות', '');
  mail(e, r.orderId);
  ok(/אין נמענים/.test(status(e, r.orderId)), 'אין נמענים: נרשם בסטטוס');
  e.opts.noFetch = true; e.ctx.setSetting_('נמעני מייל צוות', 'one@example.com');
  r = order(e, [{ id: 'OD9', qty: 1 }]); mail(e, r.orderId);
  ok(/^נשלח/.test(status(e, r.orderId)) && !e.mails.at(-1).inlineImages && e.mails.at(-1).attachments.length === 1, 'תמונות לא נטענו: המייל וה-Excel נשלחים בלעדיהן');

  // הזמנת בדיקה
  e = open(); const code = e.ctx.getSettings_()['קוד בדיקה'];
  r = order(e, [{ id: 'OD1', qty: 1 }], {}, { testCode: code }); mail(e, r.orderId);
  ok(e.mails[0].subject.startsWith('[בדיקה]') && e.mails[0].htmlBody.includes('הזמנת בדיקה'), 'הזמנת TEST מסומנת במייל');

  // גיבוי אוטומטי
  e = open();
  const old = order(e, [{ id: 'OD1', qty: 1 }]).orderId;
  e.setCell('הזמנות', 'מספר הזמנה', old, 'תאריך', new Date(Date.now() - 3600e3));
  e.ctx.installMailWatchdog(); e.ctx.installMailWatchdog();
  ok(e.triggers.length === 1 && e.triggers[0].m === 1, 'טריגר אחד בלבד, כל דקה, גם אחרי התקנה חוזרת');
  e.props.WATCHDOG_SINCE = String(Date.now() - 600e3);
  const id = order(e, [{ id: 'OD1', qty: 1 }]).orderId, can = order(e, [{ id: 'OD1', qty: 1 }]).orderId;
  e.ctx.mailWatchdog();
  ok(!e.mails.length && status(e, id) === 'ממתין', 'גיבוי: פחות מ-2 דקות, עדיין מחכה');
  [id, can].forEach(x => e.setCell('הזמנות', 'מספר הזמנה', x, 'תאריך', new Date(Date.now() - 150e3)));
  e.setCell('הזמנות', 'מספר הזמנה', can, 'סטטוס', 'בוטלה');
  e.ctx.mailWatchdog(); e.ctx.mailWatchdog();
  ok(e.mails.length === 1 && e.mails[0].subject.includes(id) && e.mails[0].attachments.length === 1 && /גיבוי אוטומטי/.test(status(e, id)), 'גיבוי אחרי 2 דקות: מייל אחד עם Excel');
  ok(status(e, old) === 'ממתין' && status(e, can) === 'ממתין', 'גיבוי: לא נוגע בהזמנה שלפני ההתקנה או בהזמנה שבוטלה');
  ok.done();
})().catch(x => { console.error(x); process.exit(1); });
