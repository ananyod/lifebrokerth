/**
 * LifeBrokerTH: รับข้อมูลฟอร์มขอใบเสนอเบี้ย → บันทึกลง Google Sheet → แจ้งเตือนเข้า LINE ของเจ้าของ OA
 *
 * ติดตั้ง (ทำครั้งเดียว)
 * 1) สร้าง Google Sheet ใหม่ เช่น "LifeBrokerTH ลูกค้า" → เมนู ส่วนขยาย (Extensions) → Apps Script
 * 2) ลบโค้ดเดิม วางโค้ดไฟล์นี้ทั้งหมด → บันทึก
 * 3) LINE: เข้า https://developers.line.biz → เลือก Provider → Channel ของ LINE OA (เปิดใช้ Messaging API ใน LINE OA Manager ก่อน)
 *    - แท็บ Messaging API → Channel access token (long-lived) → Issue → คัดลอก
 *    - แท็บ Basic settings → "Your user ID" (ขึ้นต้นด้วย U...) → คัดลอก
 *    - บัญชี LINE ส่วนตัวของคุณต้องแอดเพื่อน OA นี้ไว้ ไม่งั้นส่งข้อความหาไม่ได้
 * 4) ใน Apps Script: ⚙ Project Settings → Script Properties → เพิ่ม
 *      LINE_TOKEN   = Channel access token
 *      LINE_USER_ID = User ID (U...)
 *    (อย่าใส่ token ไว้ในโค้ดหรือในหน้าเว็บ)
 * 5) เลือกฟังก์ชัน testSetup → Run → อนุญาตสิทธิ์ → ควรเห็นแถวทดสอบใน Sheet และข้อความใน LINE
 * 6) Deploy → New deployment → ประเภท Web app
 *      Execute as: Me   ·   Who has access: Anyone
 *    → คัดลอก Web app URL (ลงท้าย /exec) ส่งให้ผู้ช่วยใส่ในเว็บ (ค่า ENDPOINT)
 * แก้โค้ดภายหลัง: Deploy → Manage deployments → แก้ไข → Version: New version (URL เดิมใช้ต่อได้)
 */

const SHEET_NAME = 'คำขอใบเสนอเบี้ย';
const JOIN_SHEET = 'ผู้สนใจร่วมทีม';   // มาจากหน้า join/ แยกจากรายชื่อลูกค้า
const JOIN_HEADERS = ['เวลาที่ส่ง', 'ชื่อ', 'เบอร์โทร', 'LINE ID', 'จังหวัด', 'ตอนนี้ทำ', 'ใบอนุญาต', 'ผลจากเกม',
  'ยินยอม PDPA', 'หน้าเว็บ', 'สถานะ', 'นัดคุย', 'บันทึก'];
const HEADERS = ['เวลาที่ส่ง', 'ชื่อ', 'เพศ', 'วันเกิด', 'อายุ', 'อาชีพ', 'สนใจ', 'งบต่อปี',
  'เบอร์โทร', 'LINE ID', 'ข้อความ', 'ยินยอม PDPA', 'หน้าเว็บ', 'สถานะ'];

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const d = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (d.website) return json_({ ok: true });                 // กับดักบอท (ช่องซ่อน)
    if (d.type === 'join') return join_(d);
    const need = ['name', 'gender', 'dob', 'job', 'interest'];
    if (need.some(k => !String(d[k] || '').trim()) || (!d.phone && !d.line) || d.pdpa !== true) {
      return json_({ ok: false, error: 'missing' });
    }
    const row = [new Date(), t(d.name), t(d.gender), t(d.dob), t(d.age), t(d.job), t(d.interest),
      t(d.budget) || 'ยังไม่แน่ใจ', t(d.phone), t(d.line), t(d.msg), 'ยินยอม', t(d.page), 'ใหม่'];
    sheet_().appendRow(row.map((v, i) => i === 0 ? v : "'" + v));   // ' นำหน้า: เก็บเป็นข้อความ กันสูตร/เลข 0 หาย

    notify_([
      '🔔 มีคำขอใบเสนอเบี้ยใหม่',
      'ชื่อ: ' + t(d.name) + ' (' + t(d.gender) + ', ' + t(d.age) + ' ปี)',
      'วันเกิด: ' + t(d.dob) + ' (พ.ศ.)',
      'อาชีพ: ' + t(d.job),
      'สนใจ: ' + t(d.interest),
      'งบ/ปี: ' + (t(d.budget) || 'ยังไม่แน่ใจ'),
      'โทร: ' + (t(d.phone) || '-') + ' · LINE: ' + (t(d.line) || '-'),
      t(d.msg) ? 'ข้อความ: ' + t(d.msg) : ''
    ].filter(Boolean).join('\n'));

    return json_({ ok: true });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'server' });
  } finally {
    lock.releaseLock();
  }
}

const t = v => String(v == null ? '' : v).trim().slice(0, 500);

/** ผู้สนใจร่วมทีม → แท็บแยก + แจ้งเตือน LINE */
function join_(d) {
  if (!t(d.name) || (!t(d.phone) && !t(d.line)) || d.pdpa !== true) return json_({ ok: false, error: 'missing' });
  const row = [new Date(), t(d.name), t(d.phone), t(d.line), t(d.province), t(d.now), t(d.licence), t(d.result),
    'ยินยอม', t(d.page), 'ใหม่', '', ''];
  sheet_(JOIN_SHEET, JOIN_HEADERS).appendRow(row.map((v, i) => i === 0 || v === '' ? v : "'" + v));
  notify_([
    '🙋 มีคนสนใจร่วมทีม',
    'ชื่อ: ' + t(d.name),
    'โทร: ' + (t(d.phone) || '-') + ' · LINE: ' + (t(d.line) || '-'),
    'จังหวัด: ' + (t(d.province) || '-'),
    'ตอนนี้ทำ: ' + (t(d.now) || '-'),
    'ใบอนุญาต: ' + (t(d.licence) || '-'),
    t(d.result) ? 'ผลจากเกม: ' + t(d.result) : ''
  ].filter(Boolean).join('\n'));
  return json_({ ok: true });
}

function doGet() {
  return json_({ ok: true, service: 'LifeBrokerTH form' });
}

function sheet_(name, headers) {
  name = name || SHEET_NAME;
  headers = headers || HEADERS;
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(name) || ss.insertSheet(name);
  if (sh.getLastRow() === 0) {
    sh.appendRow(headers);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  }
  return sh;
}

function notify_(text) {
  const p = PropertiesService.getScriptProperties();
  const token = p.getProperty('LINE_TOKEN');
  const to = p.getProperty('LINE_USER_ID');
  if (!token || !to) { console.warn('ยังไม่ได้ตั้ง LINE_TOKEN / LINE_USER_ID'); return; }
  const res = UrlFetchApp.fetch('https://api.line.me/v2/bot/message/push', {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + token },
    payload: JSON.stringify({ to: to, messages: [{ type: 'text', text: text.slice(0, 4900) }] }),
    muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) console.error('LINE push failed', res.getResponseCode(), res.getContentText());
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/** กด Run ฟังก์ชันนี้เพื่อทดสอบหลังตั้งค่า (ลบแถวทดสอบออกได้ภายหลัง) */
function testSetup() {
  const r = doPost({ postData: { contents: JSON.stringify({
    name: 'ทดสอบระบบ', gender: 'ชาย', dob: '01/01/2533', age: 36, job: 'ทดสอบ',
    interest: 'สุขภาพ', budget: '', phone: '0000000000', line: '', msg: 'แถวทดสอบ', pdpa: true, page: 'test'
  }) } });
  console.log(r.getContent());
}
