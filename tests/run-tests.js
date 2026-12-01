// Chạy: node tests/run-tests.js
// Kiểm thử logic Code.gs trên Google Sheet GIẢ LẬP. Dùng mã vote GIẢ (TSTxx), không dùng mã thật.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { makeEnv } = require('./gas-mock');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8');
const TEST_PIN = 'pin-gia-de-test';

function load() {
  const env = makeEnv();
  const ctx = vm.createContext(Object.assign({ console }, env));
  vm.runInContext(SRC, ctx, { filename: 'Code.gs' });
  return ctx;
}
function call(ctx, body) {
  const res = ctx.doPost({ postData: { contents: JSON.stringify(body) } });
  return JSON.parse(res.content);
}

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  OK   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (extra !== undefined ? ' => ' + JSON.stringify(extra) : '')); }
}

const fakeCode = i => 'TST' + String(i).padStart(2, '0');           // TST01..TST99
const seri4 = i => String(i).padStart(4, '0');
const TIME_RE = /^\d{2}:\d{2} \d{2}\/\d{2}\/\d{4}$/;

function ticketRow(ctx, seri) {
  const sh = ctx._ss.getSheetByName('Tất cả phiếu');
  const hdr = sh.cells[0];
  const row = sh.cells.find((r, i) => i > 0 && r[1] === seri);
  const o = {}; hdr.forEach((h, i) => { o[h] = row ? row[i] : undefined; });
  return o;
}
function historyCount(ctx, act) {
  const sh = ctx._ss.getSheetByName('Lịch sử');
  return sh.cells.slice(1).filter(r => !act || r[2] === act).length;
}

console.log('\n== 1. Setup & PIN ==');
const ctx = load();
ctx.setup();
check('Tạo 4 sheet', ['Tất cả phiếu', 'Mã vote', 'Lớp', 'Lịch sử'].every(n => ctx._ss.getSheetByName(n)));
let r = call(ctx, { action: 'login', pin: 'x', user: 'A' });
check('Chưa đặt PIN => NO_PIN', !r.ok && r.code === 'NO_PIN', r);
ctx._props.PIN = TEST_PIN;
r = call(ctx, { action: 'login', pin: 'sai', user: 'A' });
check('Sai PIN => BAD_PIN', !r.ok && r.code === 'BAD_PIN', r);
r = call(ctx, { action: 'login', pin: TEST_PIN, user: '' });
check('Thiếu tên => NO_USER', !r.ok && r.code === 'NO_USER', r);
r = call(ctx, { action: 'login', pin: TEST_PIN, user: 'An' });
check('Đăng nhập đúng => 13 lớp', r.ok && r.classes.length === 13, r);
const base = { pin: TEST_PIN, user: 'An' };

console.log('\n== 2. Nhập file online (2.000 phiếu, 3 phiếu đã vote online) ==');
const onlineRows = [];
for (let i = 1; i <= 2000; i++) onlineRows.push({ seri: seri4(i), trangThai: 'Chưa dùng', lo: i <= 1000 ? 'Đợt 1' : 'Đợt 2', thoiDiem: '', binhChonCho: '' });
onlineRows[32].trangThai = 'Đã dùng'; onlineRows[32].binhChonCho = 'Nơi Chúa Ngự Đến'; onlineRows[32].thoiDiem = '16:23 29/11/2026'; // 0033
onlineRows[34].trangThai = 'Đã dùng'; onlineRows[34].binhChonCho = 'Bình An Dưới Thế'; onlineRows[34].thoiDiem = '13:06 29/11/2026'; // 0035
onlineRows[99].trangThai = 'Đã dùng'; onlineRows[99].binhChonCho = '⭐Mái Ấm Belem⭐'; onlineRows[99].thoiDiem = '18:53 29/11/2026'; // 0100 (không có FE0F)
r = call(ctx, Object.assign({ action: 'importOnline', rows: onlineRows, dryRun: true }, base));
check('Xem trước: thêm 2000, không ghi', r.ok && r.dryRun && r.report.added === 2000 && ctx._ss.getSheetByName('Tất cả phiếu').getLastRow() === 1, r.report);
r = call(ctx, Object.assign({ action: 'importOnline', rows: onlineRows }, base));
check('Nhập thật: thêm 2000, cập nhật 3 online', r.ok && r.report.added === 2000 && r.report.updated === 3, r.report);
check('Sheet tự thêm dòng (>1000)', ctx._ss.getSheetByName('Tất cả phiếu').getLastRow() === 2001);
check('Giữ số 0 đầu seri', ticketRow(ctx, '0001')['Số seri'] === '0001');
check('Tên ⭐ không FE0F vẫn khớp lớp Bao đồng 3', ticketRow(ctx, '0100')['Lớp'] === 'Bao đồng 3', ticketRow(ctx, '0100'));
check('Không có tên lạ', r.report.unknownNames.length === 0, r.report.unknownNames);
r = call(ctx, Object.assign({ action: 'importOnline', rows: onlineRows }, base));
check('Nhập lại cùng file: không đổi gì', r.ok && r.report.added === 0 && r.report.updated === 0, r.report);

console.log('\n== 3. Nạp bảng ghép mã (kiểm tra trùng/xung đột) ==');
const codeRows = [];
for (let i = 33; i <= 40; i++) codeRows.push({ code: fakeCode(i), seri: seri4(i) });
const badRows = codeRows.concat([
  { code: fakeCode(33), seri: '0099' },   // trùng mã trong file
  { code: 'TSTZZ', seri: '0034' },        // trùng seri trong file
  { code: 'AB', seri: '0050' },           // mã sai định dạng
  { code: 'TSTNE', seri: '9999' }         // seri không có trong danh sách phiếu
]);
r = call(ctx, Object.assign({ action: 'importCodes', rows: badRows, dryRun: true }, base));
const rp = r.report;
check('Phát hiện mã trùng trong file', rp.dupCodeInFile.length === 1, rp);
check('Phát hiện seri trùng trong file', rp.dupSeriInFile.length === 1, rp);
check('Phát hiện mã sai định dạng', rp.invalid.length === 1, rp);
check('Cảnh báo seri không có trong Excel', rp.notInTickets.length === 1 && rp.notInTickets[0] === '9999', rp);
r = call(ctx, Object.assign({ action: 'importCodes', rows: codeRows, source: 'test' }, base));
check('Nạp 8 mã', r.ok && r.report.added === 8, r.report);
r = call(ctx, Object.assign({ action: 'importCodes', rows: codeRows.concat([{ code: fakeCode(41), seri: '0041' }]) }, base));
check('Nạp bổ sung: 8 trùng sẵn bỏ qua, thêm 1 mới', r.ok && r.report.same === 8 && r.report.added === 1, r.report);
r = call(ctx, Object.assign({ action: 'importCodes', rows: [{ code: fakeCode(33), seri: '0500' }, { code: 'TSTXX', seri: '0034' }] }, base));
check('Xung đột với mã đã có => không ghi đè', r.ok && r.report.conflicts.length === 2 && r.report.added === 0, r.report);

console.log('\n== 4. Quét phiếu ==');
r = call(ctx, Object.assign({ action: 'scan', code: 'https://giaoxubinhthoi.click/v/' + fakeCode(34), lop: 'Bao đồng 3', requestId: 'req-1' }, base));
check('Quét hợp lệ (link QR) => OK', r.ok && r.status === 'OK' && r.ticket.seri === '0034', r);
let t = ticketRow(ctx, '0034');
check('Ghi Đã dùng / hang đá / Offline / người quét', t['Trạng thái'] === 'Đã dùng' && t['Bình chọn cho'] === '⭐️Mái Ấm Belem⭐️' && t['Nguồn'] === 'Offline' && t['Người quét'] === 'An' && t['Lớp'] === 'Bao đồng 3', t);
check('Giờ dạng HH:mm dd/MM/yyyy', TIME_RE.test(t['Thời điểm dùng']), t['Thời điểm dùng']);

const h0 = historyCount(ctx, 'Quét giấy');
r = call(ctx, Object.assign({ action: 'scan', code: fakeCode(34), lop: 'Bao đồng 3', requestId: 'req-1' }, base));
check('Gửi lại cùng mã yêu cầu => trả kết quả cũ, không ghi thêm', r.ok && r.status === 'OK' && r.replay && historyCount(ctx, 'Quét giấy') === h0, r);
ctx._cache.clear();
r = call(ctx, Object.assign({ action: 'scan', code: fakeCode(34), lop: 'Bao đồng 3', requestId: 'req-1', retry: true }, base));
check('Gửi lại sau khi cache hết (tìm trong lịch sử) => không tính trùng', r.ok && r.status === 'OK' && r.replay && historyCount(ctx, 'Quét giấy') === h0, r);

r = call(ctx, Object.assign({ action: 'scan', code: fakeCode(34), lop: 'Rước lễ 1', requestId: 'req-2' }, { pin: TEST_PIN, user: 'Bình' }));
check('Quét lần hai => ALREADY, báo lớp/người/giờ cũ, không ghi đè', r.ok && r.status === 'ALREADY' && r.ticket.lop === 'Bao đồng 3' && r.ticket.user === 'An' && TIME_RE.test(r.ticket.time), r);
check('Dữ liệu không đổi sau quét trùng', ticketRow(ctx, '0034')['Lớp'] === 'Bao đồng 3');

r = call(ctx, Object.assign({ action: 'scan', code: 'ZZZZZ', lop: 'Bao đồng 3', requestId: 'req-3' }, base));
check('Mã không tồn tại => NOT_FOUND', r.ok && r.status === 'NOT_FOUND', r);
r = call(ctx, Object.assign({ action: 'scan', code: fakeCode(36).toLowerCase() + ' ', lop: 'bao đồng 3', requestId: 'req-4' }, base));
check('Mã gõ tay chữ thường + khoảng trắng vẫn nhận', r.ok && r.status === 'OK' && r.ticket.seri === '0036', r);
r = call(ctx, Object.assign({ action: 'scan', code: fakeCode(37), lop: 'Lớp ma', requestId: 'req-5' }, base));
check('Lớp không hợp lệ => lỗi', !r.ok && r.code === 'BAD_CLASS', r);

console.log('\n== 5. Ưu tiên giấy hơn online ==');
r = call(ctx, Object.assign({ action: 'scan', code: fakeCode(33), lop: 'Hiệp sĩ 1', requestId: 'req-6' }, base));
t = ticketRow(ctx, '0033');
check('Đã vote online rồi quét giấy => ghi theo giấy', r.status === 'OK' && r.overrodeOnline && t['Lớp'] === 'Hiệp sĩ 1' && t['Nguồn'] === 'Offline', t);
check('Lưu lựa chọn online cũ', t['Online - Bình chọn cho'] === 'Nơi Chúa Ngự Đến' && t['Online - Thời điểm'] === '16:23 29/11/2026', t);
const changedOnline = onlineRows.map(x => Object.assign({}, x));
changedOnline[37] = { seri: '0038', trangThai: 'Đã dùng', lo: 'Đợt 1', thoiDiem: '09:00 30/11/2026', binhChonCho: 'Vinh Danh Thiên Chúa' };
changedOnline[35] = { seri: '0036', trangThai: 'Đã dùng', lo: 'Đợt 1', thoiDiem: '10:00 30/11/2026', binhChonCho: 'Ngôi Lời Nhập Thể' };
r = call(ctx, Object.assign({ action: 'importOnline', rows: changedOnline }, base));
check('Quét giấy rồi nhập online => giữ giấy', r.ok && ticketRow(ctx, '0036')['Lớp'] === 'Bao đồng 3' && ticketRow(ctx, '0036')['Nguồn'] === 'Offline', ticketRow(ctx, '0036'));
check('... và lưu lựa chọn online vào cột dự phòng', ticketRow(ctx, '0036')['Online - Bình chọn cho'] === 'Ngôi Lời Nhập Thể');
check('Phiếu chưa quét giấy => cập nhật theo online', ticketRow(ctx, '0038')['Nguồn'] === 'Online' && ticketRow(ctx, '0038')['Lớp'] === 'Rước lễ 2', ticketRow(ctx, '0038'));

console.log('\n== 6. Sửa & hủy ==');
r = call(ctx, Object.assign({ action: 'edit', seri: '0034', lop: 'Khai tâm 2', requestId: 'req-7' }, { pin: TEST_PIN, user: 'Cường' }));
t = ticketRow(ctx, '0034');
check('Sửa lớp => đổi lớp + hang đá', r.ok && t['Lớp'] === 'Khai tâm 2' && t['Bình chọn cho'] === 'Ngôi Lời Nhập Thể', t);
const lastHist = ctx._ss.getSheetByName('Lịch sử').cells.slice(-1)[0];
check('Lịch sử lưu người sửa, giá trị cũ và mới', lastHist[1] === 'Cường' && lastHist[2] === 'Sửa lớp' && /Bao đồng 3/.test(lastHist[4]) && /Khai tâm 2/.test(lastHist[5]), lastHist);
r = call(ctx, Object.assign({ action: 'edit', seri: '0039', lop: 'Khai tâm 2', requestId: 'req-8' }, base));
check('Sửa phiếu chưa quét => lỗi', !r.ok && r.code === 'NOT_PAPER', r);
r = call(ctx, Object.assign({ action: 'cancel', seri: '0033', requestId: 'req-9' }, base));
t = ticketRow(ctx, '0033');
check('Hủy phiếu giấy từng ghi đè online => khôi phục online', r.ok && r.restoredOnline && t['Nguồn'] === 'Online' && t['Bình chọn cho'] === 'Nơi Chúa Ngự Đến' && t['Thời điểm dùng'] === '16:23 29/11/2026' && t['Lớp'] === 'Bao đồng 2', t);
r = call(ctx, Object.assign({ action: 'cancel', seri: '0034', requestId: 'req-10' }, base));
t = ticketRow(ctx, '0034');
check('Hủy phiếu giấy thường => Chưa dùng', r.ok && !r.restoredOnline && t['Trạng thái'] === 'Chưa dùng' && t['Nguồn'] === '' && t['Bình chọn cho'] === '', t);
r = call(ctx, Object.assign({ action: 'scan', code: fakeCode(34), lop: 'Rước lễ 3', requestId: 'req-11' }, base));
check('Sau khi hủy có thể quét lại', r.ok && r.status === 'OK' && ticketRow(ctx, '0034')['Lớp'] === 'Rước lễ 3', r);

console.log('\n== 7. Khác ==');
ctx._setLocked(true);
r = call(ctx, Object.assign({ action: 'scan', code: fakeCode(35), lop: 'Rước lễ 3', requestId: 'req-12' }, base));
check('Máy chủ bận (khóa) => BUSY, không báo thành công', !r.ok && r.code === 'BUSY', r);
ctx._setLocked(false);
r = call(ctx, Object.assign({ action: 'scan', code: fakeCode(35), lop: 'Rước lễ 3', requestId: 'req-12', retry: true }, base));
check('Gửi lại sau BUSY => OK', r.ok && r.status === 'OK', r);

// Sắp xếp lại sheet bằng tay => cache vị trí dòng sai => phải tự dựng lại
const tsh = ctx._ss.getSheetByName('Tất cả phiếu');
const body = tsh.cells.slice(1).reverse(); tsh.cells = [tsh.cells[0]].concat(body);
r = call(ctx, Object.assign({ action: 'scan', code: fakeCode(37), lop: 'Thêm sức 1', requestId: 'req-13' }, base));
check('Sheet bị sắp xếp lại vẫn ghi đúng dòng', r.ok && ticketRow(ctx, '0037')['Lớp'] === 'Thêm sức 1' && ticketRow(ctx, '0040')['Lớp'] === '', ticketRow(ctx, '0037'));

r = call(ctx, Object.assign({ action: 'lookup', code: fakeCode(37) }, base));
check('Tra cứu theo mã', r.ok && r.ticket.seri === '0037', r);
r = call(ctx, Object.assign({ action: 'recent' }, base));
check('Danh sách gần đây của người dùng', r.ok && r.items.length > 0 && r.items.every(x => x.user === 'An'), r.items.length);

r = call(ctx, Object.assign({ action: 'stats' }, base));
const sumOff = r.rows.reduce((a, x) => a + x.offline, 0), sumOn = r.rows.reduce((a, x) => a + x.online, 0);
check('Thống kê: tổng theo lớp = tổng toàn bộ', sumOff === r.totals.offline && sumOn === r.totals.online && r.totals.used === sumOff + sumOn, r.totals);

r = call(ctx, Object.assign({ action: 'export' }, base));
const js = JSON.stringify(r);
check('Xuất dữ liệu có phiếu + lịch sử', r.ok && r.tickets.length === 2001 && r.history.length > 1);
check('Xuất dữ liệu KHÔNG chứa bảng mã vote (cột Mã vote)', !r.tickets[0].includes('Mã vote'));
check('Seri xuất ra vẫn giữ số 0', r.tickets.some(x => x[1] === '0001'));

console.log('\n== 8. Mô phỏng 5 người quét xen kẽ (tuần tự qua khóa) ==');
const ctx2 = load();
ctx2.setup(); ctx2._props.PIN = TEST_PIN;
const rows2 = []; for (let i = 1; i <= 300; i++) rows2.push({ seri: seri4(i), trangThai: 'Chưa dùng', lo: 'Đợt 1', thoiDiem: '', binhChonCho: '' });
call(ctx2, { action: 'importOnline', rows: rows2, pin: TEST_PIN, user: 'admin' });
const codes2 = []; for (let i = 1; i <= 300; i++) codes2.push({ code: 'S' + String(i).padStart(4, '0'), seri: seri4(i) });
call(ctx2, { action: 'importCodes', rows: codes2, pin: TEST_PIN, user: 'admin' });
const lops = ['Tiền Khai tâm', 'Khai tâm 1', 'Rước lễ 2', 'Bao đồng 3', 'Hiệp sĩ 1'];
let seed = 7; const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
const scanned = new Set(); let okCount = 0, already = 0, reqN = 0;
for (let k = 0; k < 400; k++) {
  const u = rnd(5); const idx = 1 + rnd(250);
  const res = call(ctx2, { action: 'scan', code: 'S' + String(idx).padStart(4, '0'), lop: lops[u], requestId: 'r' + (reqN++), pin: TEST_PIN, user: 'Máy ' + (u + 1) });
  if (res.status === 'OK') okCount++; else if (res.status === 'ALREADY') already++;
  scanned.add(idx);
  if (rnd(10) === 0) call(ctx2, { action: 'scan', code: 'S' + String(idx).padStart(4, '0'), lop: lops[u], requestId: 'r' + (reqN - 1), retry: true, pin: TEST_PIN, user: 'Máy ' + (u + 1) });
}
const st = call(ctx2, { action: 'stats', pin: TEST_PIN, user: 'admin' });
check('Số phiếu Offline = số mã khác nhau đã quét', st.totals.offline === scanned.size && okCount === scanned.size, { offline: st.totals.offline, unique: scanned.size, okCount, already });
check('Số dòng lịch sử "Quét giấy" = số phiếu OK (gửi lại không tính trùng)', historyCount(ctx2, 'Quét giấy') === okCount);

console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
