/**
 * QR VOTE SCANNER – BACKEND (Google Apps Script, gắn vào Google Sheet)
 * Giáo xứ Bình Thới – Xứ đoàn Thánh Pascal – "Mỗi lớp học là một hang đá" 2026
 *
 * - PIN KHÔNG nằm trong code. Đặt ở: Cài đặt dự án > Thuộc tính tập lệnh > khóa "PIN".
 * - Mọi lượt ghi (quét, sửa, hủy, nhập file) chạy trong LockService => xử lý lần lượt.
 * - Lần đầu: chạy hàm setup() trong trình soạn thảo Apps Script.
 */

const CFG = {
  TZ: 'Asia/Ho_Chi_Minh',
  TIME_FMT: 'HH:mm dd/MM/yyyy',
  SHEET_TICKETS: 'Tất cả phiếu',
  SHEET_CODES: 'Mã vote',
  SHEET_CLASSES: 'Lớp',
  SHEET_HISTORY: 'Lịch sử',
  LOCK_WAIT_MS: 25000,
  MAX_PIN_FAILS: 30,          // sai quá số lần này trong 5 phút => tạm khóa
  PIN_FAIL_WINDOW_S: 300,
  CACHE_TTL_S: 21600          // 6 giờ (tối đa của CacheService)
};

const STATUS_UNUSED = 'Chưa dùng';
const STATUS_USED = 'Đã dùng';
const SRC_ONLINE = 'Online';
const SRC_OFFLINE = 'Offline';

const H = {
  STT: 'STT', SERI: 'Số seri', STATUS: 'Trạng thái', LO: 'Lô', TIME: 'Thời điểm dùng',
  VOTE: 'Bình chọn cho', LOP: 'Lớp', USER: 'Người quét', SRC: 'Nguồn',
  ON_VOTE: 'Online - Bình chọn cho', ON_TIME: 'Online - Thời điểm'
};
const TICKET_HEADERS = [H.STT, H.SERI, H.STATUS, H.LO, H.TIME, H.VOTE, H.LOP, H.USER, H.SRC, H.ON_VOTE, H.ON_TIME];
const CODE_HEADERS = ['Mã vote', 'Số seri', 'Ngày nạp', 'Nguồn nạp'];
const CLASS_HEADERS = ['Lớp', 'Tên hang đá'];
const HISTORY_HEADERS = ['Thời gian', 'Người', 'Thao tác', 'Số seri', 'Giá trị cũ', 'Giá trị mới', 'Ghi chú', 'Mã yêu cầu'];

const ACT_SCAN = 'Quét giấy';
const ACT_EDIT = 'Sửa lớp';
const ACT_CANCEL = 'Hủy phiếu giấy';
const ACT_BAD_CODE = 'Mã không tồn tại';
const ACT_IMPORT_ONLINE = 'Nhập online';
const ACT_IMPORT_KEEP = 'Nhập online - giữ giấy';
const ACT_IMPORT_CODES = 'Nạp bảng ghép';

const DEFAULT_CLASSES = [
  ['Tiền Khai tâm', 'Bêlem Ánh Sao'],
  ['Khai tâm 1', 'Hang Đá Belem - Những Bàn Tay Nhỏ Đón Chúa'],
  ['Khai tâm 2', 'Ngôi Lời Nhập Thể'],
  ['Rước lễ 1', 'Món Quà Dâng Chúa Hài Đồng'],
  ['Rước lễ 2', 'Vinh Danh Thiên Chúa'],
  ['Rước lễ 3', 'Ánh Sáng Trần Gian'],
  ['Thêm sức 1', 'Máng Cỏ Tâm Hồn - Vui Mừng Mong Chúa Đến'],
  ['Thêm sức 2', 'Bình An Dưới Thế'],
  ['Thêm sức 3', 'Hang Đá "Ánh Sáng Bê-Lem"'],
  ['Bao đồng 1', 'Sự Bình Yên Thiêng Liêng'],
  ['Bao đồng 2', 'Nơi Chúa Ngự Đến'],
  ['Bao đồng 3', '⭐️Mái Ấm Belem⭐️'],
  ['Hiệp sĩ 1', 'FIAT - Ánh Sao Của Lời Xin Vâng']
];

/* ============================ SETUP (chọn hàm này rồi bấm Chạy) ============================ */

/** Chạy 1 lần (hoặc chạy lại an toàn): tạo sheet, tiêu đề, danh sách lớp. Không xóa dữ liệu. */
function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Script này không gắn với Google Sheet nào.');
  const tickets = ensureSheet_(ss, CFG.SHEET_TICKETS, TICKET_HEADERS);
  ensureSheet_(ss, CFG.SHEET_CODES, CODE_HEADERS);
  const classes = ensureSheet_(ss, CFG.SHEET_CLASSES, CLASS_HEADERS);
  ensureSheet_(ss, CFG.SHEET_HISTORY, HISTORY_HEADERS);

  if (classes.getLastRow() < 2) {
    classes.getRange(2, 1, DEFAULT_CLASSES.length, 2).setValues(DEFAULT_CLASSES);
  }

  // Phiếu đã "Đã dùng" mà chưa có Nguồn (nạp tay từ Excel online) => đánh dấu Online
  const hm = headerMap_(tickets);
  const n = tickets.getLastRow() - 1;
  if (n > 0) {
    const data = tickets.getRange(2, 1, n, hm.lastCol).getValues();
    const classInfo = loadClasses_(ss);
    data.forEach(r => {
      r[hm.col[H.SERI]] = normSeri_(r[hm.col[H.SERI]]);
      if (str_(r[hm.col[H.STATUS]]) === STATUS_USED && !str_(r[hm.col[H.SRC]])) {
        r[hm.col[H.SRC]] = SRC_ONLINE;
        r[hm.col[H.LOP]] = lopOfHang_(classInfo, r[hm.col[H.VOTE]]);
      }
    });
    tickets.getRange(2, 1, n, hm.lastCol).setValues(data);
  }
  clearCaches();
  Logger.log('Setup xong trên Sheet "' + ss.getName() + '". Nhớ đặt PIN trong Script Properties (khóa PIN).');
}

/* ============================ ĐIỂM VÀO ============================ */

function doGet() {
  return ContentService.createTextOutput('QR Vote Scanner API đang chạy.');
}

function doPost(e) {
  let out;
  try {
    const body = (e && e.postData && e.postData.contents) || '{}';
    out = handle_(JSON.parse(body));
  } catch (ex) {
    out = {
      ok: false,
      code: (ex && ex.appCode) || 'SERVER_ERROR',
      error: (ex && ex.appCode) ? ex.message : ('Lỗi máy chủ: ' + (ex && ex.message ? ex.message : ex))
    };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function handle_(req) {
  checkPin_(req.pin);
  const user = cleanText_(req.user, 40);
  if (!user) throw appErr_('NO_USER', 'Thiếu tên người quét.');
  const requestId = cleanText_(req.requestId, 64);

  switch (req.action) {
    case 'login':        return login_();
    case 'scan':         return idempotent_(requestId, () => scan_(req, user, requestId), req.retry);
    case 'edit':         return idempotent_(requestId, () => edit_(req, user, requestId));
    case 'cancel':       return idempotent_(requestId, () => cancel_(req, user, requestId));
    case 'lookup':       return lookup_(req);
    case 'recent':       return recent_(req, user);
    case 'stats':        return stats_();
    case 'importOnline': return importOnline_(req, user);
    case 'importCodes':  return importCodes_(req, user);
    case 'export':       return export_();
    default: throw appErr_('BAD_ACTION', 'Yêu cầu không hợp lệ.');
  }
}

/* ============================ BẢO TRÌ ============================ */

/** Xóa cache (chạy khi sửa tay sheet "Mã vote" hoặc sắp xếp lại sheet phiếu). */
function clearCaches() {
  const c = CacheService.getScriptCache();
  c.remove('seriIndex');
  cacheRemoveBig_(c, 'codeMap');
}

/** Trigger đơn giản: khi ai đó sửa tay Sheet thì xóa cache để server đọc lại. */
function onEdit(e) {
  try {
    const name = e && e.range && e.range.getSheet().getName();
    if (name === CFG.SHEET_CODES || name === CFG.SHEET_TICKETS) clearCaches();
  } catch (ex) { /* bỏ qua */ }
}

function ensureSheet_(ss, name, headers) {
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  const lastCol = Math.max(sh.getLastColumn(), 1);
  const current = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(v => str_(v));
  if (current.every(v => v === '')) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
  } else {
    const missing = headers.filter(h => current.indexOf(h) < 0);
    if (missing.length) {
      const start = current.filter(v => v !== '').length + 1;
      sh.getRange(1, start, 1, missing.length).setValues([missing]);
    }
  }
  sh.setFrozenRows(1);
  // Định dạng văn bản cho mọi cột => giữ số 0 đầu seri, giờ không bị đổi thành ngày
  sh.getRange(1, 1, sh.getMaxRows(), Math.max(sh.getLastColumn(), headers.length)).setNumberFormat('@');
  return sh;
}

/* ============================ XÁC THỰC ============================ */

function checkPin_(pin) {
  const real = PropertiesService.getScriptProperties().getProperty('PIN');
  if (!real) throw appErr_('NO_PIN', 'Máy chủ chưa đặt PIN (Script Properties > PIN).');
  const cache = CacheService.getScriptCache();
  const fails = Number(cache.get('pinFails') || 0);
  if (fails >= CFG.MAX_PIN_FAILS) throw appErr_('LOCKED', 'Nhập sai PIN quá nhiều lần. Thử lại sau 5 phút.');
  if (String(pin || '') !== real) {
    cache.put('pinFails', String(fails + 1), CFG.PIN_FAIL_WINDOW_S);
    throw appErr_('BAD_PIN', 'Sai mã PIN.');
  }
}

/* ============================ NGHIỆP VỤ ============================ */

function login_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return { ok: true, classes: loadClasses_(ss).list, serverTime: now_() };
}

/** Quét 1 phiếu giấy cho lớp đang chọn. */
function scan_(req, user, requestId) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const classInfo = loadClasses_(ss);
  const cls = classInfo.byLop[norm_(req.lop)];
  if (!cls) throw appErr_('BAD_CLASS', 'Lớp không hợp lệ: ' + req.lop);
  const code = normCode_(req.code);

  return withLock_(() => {
    // Gửi lại (retry) sau mất mạng mà cache đã hết: tìm trong lịch sử theo mã yêu cầu
    if (req.retry && requestId) {
      const prev = findHistoryByRequest_(ss, requestId);
      if (prev) {
        const t = findTicket_(ss, prev.seri);
        return { ok: true, status: 'OK', replay: true, ticket: t ? view_(t) : null };
      }
    }

    if (!/^[A-Z0-9]{3,12}$/.test(code)) {
      return { ok: true, status: 'NOT_FOUND', code: code };
    }
    const seri = lookupCode_(ss, code);
    if (!seri) {
      appendHistory_(ss, [[now_(), user, ACT_BAD_CODE, '', '', '', 'Mã: ' + code + ' | Lớp: ' + cls.lop, requestId]]);
      return { ok: true, status: 'NOT_FOUND', code: code };
    }
    const t = findTicket_(ss, seri);
    if (!t) return { ok: true, status: 'SERI_MISSING', seri: seri };

    const c = t.col, r = t.values;
    if (str_(r[c[H.SRC]]) === SRC_OFFLINE) {
      return { ok: true, status: 'ALREADY', ticket: view_(t), sameClass: norm_(r[c[H.LOP]]) === norm_(cls.lop) };
    }

    const oldDesc = describe_(t);
    const overrode = str_(r[c[H.STATUS]]) === STATUS_USED;
    const onlineVote = overrode ? str_(r[c[H.VOTE]]) : '';
    if (overrode) {
      r[c[H.ON_VOTE]] = str_(r[c[H.VOTE]]);
      r[c[H.ON_TIME]] = cellStr_(r[c[H.TIME]]);
    }
    const time = now_();
    r[c[H.STATUS]] = STATUS_USED;
    r[c[H.TIME]] = time;
    r[c[H.VOTE]] = cls.hangDa;
    r[c[H.LOP]] = cls.lop;
    r[c[H.USER]] = user;
    r[c[H.SRC]] = SRC_OFFLINE;
    writeTicket_(t);
    appendHistory_(ss, [[time, user, ACT_SCAN, seri, oldDesc, describe_(t),
      overrode ? 'Ghi đè bình chọn online: ' + onlineVote : '', requestId]]);
    return { ok: true, status: 'OK', ticket: view_(t), overrodeOnline: overrode, onlineVote: onlineVote };
  });
}

/** Đổi lớp cho phiếu giấy đã quét. */
function edit_(req, user, requestId) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const classInfo = loadClasses_(ss);
  const cls = classInfo.byLop[norm_(req.lop)];
  if (!cls) throw appErr_('BAD_CLASS', 'Lớp không hợp lệ: ' + req.lop);
  return withLock_(() => {
    const t = resolveTicket_(ss, req);
    const c = t.col, r = t.values;
    if (str_(r[c[H.SRC]]) !== SRC_OFFLINE) throw appErr_('NOT_PAPER', 'Phiếu này chưa được quét giấy nên không sửa được.');
    if (norm_(r[c[H.LOP]]) === norm_(cls.lop)) return { ok: true, status: 'NO_CHANGE', ticket: view_(t) };
    const oldDesc = describe_(t);
    r[c[H.VOTE]] = cls.hangDa;
    r[c[H.LOP]] = cls.lop;
    writeTicket_(t);
    appendHistory_(ss, [[now_(), user, ACT_EDIT, t.seri, oldDesc, describe_(t), '', requestId]]);
    return { ok: true, status: 'OK', ticket: view_(t) };
  });
}

/** Hủy phiếu giấy. Nếu phiếu giấy từng ghi đè online => khôi phục lựa chọn online. */
function cancel_(req, user, requestId) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const classInfo = loadClasses_(ss);
  return withLock_(() => {
    const t = resolveTicket_(ss, req);
    const c = t.col, r = t.values;
    if (str_(r[c[H.SRC]]) !== SRC_OFFLINE) throw appErr_('NOT_PAPER', 'Phiếu này chưa được quét giấy nên không hủy được.');
    const oldDesc = describe_(t);
    const onVote = str_(r[c[H.ON_VOTE]]);
    const restored = !!onVote;
    if (restored) {
      r[c[H.STATUS]] = STATUS_USED;
      r[c[H.TIME]] = cellStr_(r[c[H.ON_TIME]]);
      r[c[H.VOTE]] = onVote;
      r[c[H.LOP]] = lopOfHang_(classInfo, onVote);
      r[c[H.SRC]] = SRC_ONLINE;
    } else {
      r[c[H.STATUS]] = STATUS_UNUSED;
      r[c[H.TIME]] = '';
      r[c[H.VOTE]] = '';
      r[c[H.LOP]] = '';
      r[c[H.SRC]] = '';
    }
    r[c[H.USER]] = '';
    r[c[H.ON_VOTE]] = '';
    r[c[H.ON_TIME]] = '';
    writeTicket_(t);
    appendHistory_(ss, [[now_(), user, ACT_CANCEL, t.seri, oldDesc, describe_(t),
      restored ? 'Khôi phục bình chọn online: ' + onVote : '', requestId]]);
    return { ok: true, status: 'OK', ticket: view_(t), restoredOnline: restored };
  });
}

function lookup_(req) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let seri = '';
  if (req.code) {
    seri = lookupCode_(ss, normCode_(req.code));
    if (!seri) return { ok: true, status: 'NOT_FOUND' };
  } else {
    seri = normSeri_(req.seri);
  }
  const t = findTicket_(ss, seri);
  if (!t) return { ok: true, status: 'SERI_MISSING', seri: seri };
  return { ok: true, status: 'OK', ticket: view_(t), hasCode: !!seriHasCode_(ss, seri) };
}

/** Các thao tác gần đây (mặc định của chính người dùng). */
function recent_(req, user) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(CFG.SHEET_HISTORY);
  const last = sh.getLastRow();
  if (last < 2) return { ok: true, items: [] };
  const take = Math.min(last - 1, 500);
  const rows = sh.getRange(last - take + 1, 1, take, HISTORY_HEADERS.length).getValues();
  const limit = Math.min(Number(req.limit) || 30, 100);
  const acts = [ACT_SCAN, ACT_EDIT, ACT_CANCEL];
  const items = [];
  for (let i = rows.length - 1; i >= 0 && items.length < limit; i--) {
    const r = rows[i];
    if (acts.indexOf(str_(r[2])) < 0) continue;
    if (!req.all && str_(r[1]) !== user) continue;
    items.push({ time: cellStr_(r[0]), user: str_(r[1]), action: str_(r[2]), seri: normSeri_(r[3]), newValue: str_(r[5]), note: str_(r[6]) });
  }
  return { ok: true, items: items };
}

/** Bảng đếm theo lớp (gộp Offline + Online theo TÊN HANG ĐÁ). */
function stats_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const classInfo = loadClasses_(ss);
  const sh = ss.getSheetByName(CFG.SHEET_TICKETS);
  const hm = headerMap_(sh);
  const n = sh.getLastRow() - 1;
  const data = n > 0 ? sh.getRange(2, 1, n, hm.lastCol).getValues() : [];
  const c = hm.col;
  const rows = classInfo.list.map(x => ({ lop: x.lop, hangDa: x.hangDa, offline: 0, online: 0, total: 0 }));
  const byKey = {};
  rows.forEach(x => { byKey[norm_(x.hangDa)] = x; });
  const others = {};
  let used = 0, offline = 0, online = 0;
  data.forEach(r => {
    if (str_(r[c[H.STATUS]]) !== STATUS_USED) return;
    const vote = str_(r[c[H.VOTE]]);
    const isOff = str_(r[c[H.SRC]]) === SRC_OFFLINE;
    used++; if (isOff) offline++; else online++;
    let row = byKey[norm_(vote)];
    if (!row) {
      const k = norm_(vote) || '(trống)';
      row = others[k] || (others[k] = { lop: '(Không khớp lớp)', hangDa: vote || '(trống)', offline: 0, online: 0, total: 0 });
    }
    if (isOff) row.offline++; else row.online++;
    row.total++;
  });
  const all = rows.concat(Object.keys(others).map(k => others[k]));
  return {
    ok: true, rows: all, serverTime: now_(),
    totals: { tickets: data.length, used: used, offline: offline, online: online, unused: data.length - used, codes: codeCount_(ss) }
  };
}

/**
 * Nhập file online (xuất từ web bình chọn), ghép theo Số seri.
 * - Seri chưa có => thêm dòng mới (đây cũng là cách nạp danh sách 2.000 phiếu ban đầu).
 * - Phiếu đã quét giấy => GIỮ giấy, chỉ lưu lựa chọn online vào cột dự phòng + lịch sử.
 * req.rows = [{seri, trangThai, lo, thoiDiem, binhChonCho}], req.dryRun = true để xem trước.
 */
function importOnline_(req, user) {
  const rows = Array.isArray(req.rows) ? req.rows : [];
  if (!rows.length) throw appErr_('EMPTY', 'File không có dòng dữ liệu.');
  if (rows.length > 20000) throw appErr_('TOO_BIG', 'File quá lớn.');
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const classInfo = loadClasses_(ss);

  return withLock_(() => {
    const sh = ss.getSheetByName(CFG.SHEET_TICKETS);
    const hm = headerMap_(sh);
    const c = hm.col;
    const n = sh.getLastRow() - 1;
    const data = n > 0 ? sh.getRange(2, 1, n, hm.lastCol).getValues() : [];
    const index = {};
    data.forEach((r, i) => { const s = normSeri_(r[c[H.SERI]]); if (s) index[s] = i; });

    const rep = { added: 0, updated: 0, unchanged: 0, keptPaper: 0, reverted: 0, invalid: 0, duplicate: 0, unknownNames: [] };
    const unknown = {};
    const seen = {};
    const hist = [];
    const time = now_();

    rows.forEach(src => {
      const seri = normSeri_(src.seri);
      if (!/^\d{4,}$/.test(seri)) { rep.invalid++; return; }
      if (seen[seri]) { rep.duplicate++; return; }
      seen[seri] = true;

      let i = index[seri];
      if (i === undefined) {
        const nr = new Array(hm.lastCol).fill('');
        nr[c[H.STT]] = String(data.length + 1);
        nr[c[H.SERI]] = seri;
        nr[c[H.STATUS]] = STATUS_UNUSED;
        data.push(nr);
        i = index[seri] = data.length - 1;
        rep.added++;
      }
      const r = data[i];
      if (str_(src.lo) && !str_(r[c[H.LO]])) r[c[H.LO]] = str_(src.lo);

      const onUsed = norm_(src.trangThai) === norm_(STATUS_USED) && str_(src.binhChonCho) !== '';
      const onVote = onUsed ? str_(src.binhChonCho) : '';
      const onTime = onUsed ? cellStr_(src.thoiDiem) : '';
      if (onVote && !classInfo.byHang[norm_(onVote)]) unknown[onVote] = true;

      if (str_(r[c[H.SRC]]) === SRC_OFFLINE) {
        if (onVote) rep.keptPaper++;
        if (str_(r[c[H.ON_VOTE]]) !== onVote || cellStr_(r[c[H.ON_TIME]]) !== onTime) {
          r[c[H.ON_VOTE]] = onVote;
          r[c[H.ON_TIME]] = onTime;
          if (onVote) hist.push([time, user, ACT_IMPORT_KEEP, seri, '', 'Online: ' + onVote + ' (' + onTime + ')', 'Giữ kết quả giấy: ' + str_(r[c[H.LOP]]), '']);
        } else rep.unchanged++;
        return;
      }

      const oldDesc = describeRow_(r, c);
      if (onVote) {
        if (str_(r[c[H.STATUS]]) === STATUS_USED && str_(r[c[H.VOTE]]) === onVote && cellStr_(r[c[H.TIME]]) === onTime && str_(r[c[H.SRC]]) === SRC_ONLINE) {
          rep.unchanged++;
          return;
        }
        r[c[H.STATUS]] = STATUS_USED;
        r[c[H.TIME]] = onTime;
        r[c[H.VOTE]] = onVote;
        r[c[H.LOP]] = lopOfHang_(classInfo, onVote);
        r[c[H.USER]] = '';
        r[c[H.SRC]] = SRC_ONLINE;
        rep.updated++;
        hist.push([time, user, ACT_IMPORT_ONLINE, seri, oldDesc, describeRow_(r, c), '', '']);
      } else if (str_(r[c[H.STATUS]]) === STATUS_USED) {
        // File online mới nhất nói phiếu chưa dùng => trả về Chưa dùng
        r[c[H.STATUS]] = STATUS_UNUSED;
        r[c[H.TIME]] = ''; r[c[H.VOTE]] = ''; r[c[H.LOP]] = ''; r[c[H.USER]] = ''; r[c[H.SRC]] = '';
        rep.reverted++;
        hist.push([time, user, ACT_IMPORT_ONLINE, seri, oldDesc, describeRow_(r, c), 'File online ghi Chưa dùng', '']);
      } else {
        rep.unchanged++;
      }
    });

    rep.unknownNames = Object.keys(unknown);
    rep.totalAfter = data.length;
    if (req.dryRun) return { ok: true, dryRun: true, report: rep };

    if (data.length) {
      ensureRows_(sh, data.length + 1);
      // đảm bảo định dạng văn bản cho dòng mới
      sh.getRange(2, 1, data.length, hm.lastCol).setNumberFormat('@');
      sh.getRange(2, 1, data.length, hm.lastCol).setValues(data);
    }
    hist.push([time, user, ACT_IMPORT_ONLINE, '', '', '', 'Tổng kết: ' + JSON.stringify(rep), '']);
    appendHistory_(ss, hist);
    CacheService.getScriptCache().remove('seriIndex');
    return { ok: true, report: rep };
  });
}

/**
 * Nạp bảng ghép Mã vote – Số seri. Không bao giờ ghi đè mã đã có.
 * req.rows = [{code, seri}], req.source = tên file, req.dryRun = true để kiểm tra trước.
 */
function importCodes_(req, user) {
  const rows = Array.isArray(req.rows) ? req.rows : [];
  if (!rows.length) throw appErr_('EMPTY', 'File không có dòng dữ liệu.');
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return withLock_(() => {
    const sh = ss.getSheetByName(CFG.SHEET_CODES);
    const n = sh.getLastRow() - 1;
    const existing = n > 0 ? sh.getRange(2, 1, n, 2).getValues() : [];
    const codeToSeri = {}, seriToCode = {};
    existing.forEach(r => {
      const cd = normCode_(r[0]), s = normSeri_(r[1]);
      if (cd) codeToSeri[cd] = s;
      if (s) seriToCode[s] = cd;
    });
    const ticketIdx = buildSeriIndex_(ss);

    const rep = { total: rows.length, added: 0, same: 0, invalid: [], dupCodeInFile: [], dupSeriInFile: [], conflicts: [], notInTickets: [] };
    const inFileCode = {}, inFileSeri = {};
    const toAdd = [];
    const day = now_();
    const source = cleanText_(req.source, 80) || 'web';

    rows.forEach((src, k) => {
      const line = k + 2;
      const code = normCode_(src.code);
      const seri = normSeri_(src.seri);
      if (!/^[A-Z0-9]{3,12}$/.test(code) || !/^\d{4,}$/.test(seri)) { rep.invalid.push({ line: line, code: code, seri: seri }); return; }
      if (inFileCode[code]) { rep.dupCodeInFile.push({ line: line, code: code, seri: seri, firstLine: inFileCode[code] }); return; }
      if (inFileSeri[seri]) { rep.dupSeriInFile.push({ line: line, code: code, seri: seri, firstLine: inFileSeri[seri] }); return; }
      inFileCode[code] = line; inFileSeri[seri] = line;

      if (codeToSeri[code] !== undefined) {
        if (codeToSeri[code] === seri) { rep.same++; return; }
        rep.conflicts.push({ line: line, code: code, seri: seri, reason: 'Mã đã gắn với seri ' + codeToSeri[code] });
        return;
      }
      if (seriToCode[seri] && seriToCode[seri] !== code) {
        rep.conflicts.push({ line: line, code: code, seri: seri, reason: 'Seri đã có mã khác' });
        return;
      }
      if (!ticketIdx[seri]) rep.notInTickets.push(seri);
      toAdd.push([code, seri, day, source]);
    });
    rep.added = toAdd.length;
    if (req.dryRun) return { ok: true, dryRun: true, report: rep };

    if (toAdd.length) {
      const start = sh.getLastRow() + 1;
      ensureRows_(sh, start + toAdd.length - 1);
      sh.getRange(start, 1, toAdd.length, 4).setNumberFormat('@');
      sh.getRange(start, 1, toAdd.length, 4).setValues(toAdd);
    }
    appendHistory_(ss, [[day, user, ACT_IMPORT_CODES, '', '', '',
      'Nguồn: ' + source + ' | thêm ' + rep.added + ', trùng sẵn ' + rep.same + ', xung đột ' + rep.conflicts.length + ', lỗi ' + rep.invalid.length, '']]);
    cacheRemoveBig_(CacheService.getScriptCache(), 'codeMap');
    return { ok: true, report: rep };
  });
}

/** Dữ liệu để trình duyệt tạo file Excel. KHÔNG kèm bảng mã vote. */
function export_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const t = ss.getSheetByName(CFG.SHEET_TICKETS);
  const h = ss.getSheetByName(CFG.SHEET_HISTORY);
  const tv = t.getLastRow() > 0 ? t.getRange(1, 1, t.getLastRow(), t.getLastColumn()).getValues() : [];
  const hv = h.getLastRow() > 0 ? h.getRange(1, 1, h.getLastRow(), HISTORY_HEADERS.length).getValues() : [];
  const toStr = rows => rows.map(r => r.map(cellStr_));
  const tickets = toStr(tv);
  const seriCol = tickets.length ? tickets[0].indexOf(H.SERI) : -1;
  if (seriCol >= 0) for (let i = 1; i < tickets.length; i++) tickets[i][seriCol] = normSeri_(tickets[i][seriCol]);
  return { ok: true, tickets: tickets, history: toStr(hv), stats: stats_() };
}

/* ============================ TRUY CẬP DỮ LIỆU ============================ */

function headerMap_(sh) {
  const lastCol = sh.getLastColumn();
  const hdr = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(v => str_(v));
  const col = {};
  hdr.forEach((h, i) => { if (h && col[h] === undefined) col[h] = i; });
  const missing = TICKET_HEADERS.filter(x => col[x] === undefined);
  if (missing.length) throw appErr_('NO_SETUP', 'Sheet "' + sh.getName() + '" thiếu cột: ' + missing.join(', ') + '. Hãy chạy setup().');
  return { col: col, lastCol: lastCol };
}

function buildSeriIndex_(ss) {
  const sh = ss.getSheetByName(CFG.SHEET_TICKETS);
  const hm = headerMap_(sh);
  const n = sh.getLastRow() - 1;
  const idx = {};
  if (n > 0) {
    sh.getRange(2, hm.col[H.SERI] + 1, n, 1).getValues().forEach((r, i) => {
      const s = normSeri_(r[0]);
      if (s && !idx[s]) idx[s] = i + 2;
    });
  }
  CacheService.getScriptCache().put('seriIndex', JSON.stringify(idx), CFG.CACHE_TTL_S);
  return idx;
}

/** Tìm dòng phiếu theo seri (dùng cache vị trí dòng, kiểm tra lại seri trước khi dùng). */
function findTicket_(ss, seri) {
  seri = normSeri_(seri);
  if (!seri) return null;
  const sh = ss.getSheetByName(CFG.SHEET_TICKETS);
  const hm = headerMap_(sh);
  const cache = CacheService.getScriptCache();
  let idx = null;
  try { idx = JSON.parse(cache.get('seriIndex') || 'null'); } catch (e) { idx = null; }
  let rebuilt = false;
  while (true) {
    if (!idx) { idx = buildSeriIndex_(ss); rebuilt = true; }
    const rowNum = idx[seri];
    if (rowNum && rowNum <= sh.getLastRow()) {
      const values = sh.getRange(rowNum, 1, 1, hm.lastCol).getValues()[0];
      if (normSeri_(values[hm.col[H.SERI]]) === seri) {
        return { sh: sh, rowNum: rowNum, values: values, col: hm.col, lastCol: hm.lastCol, seri: seri };
      }
    }
    if (rebuilt) return null;
    idx = null; // cache cũ/sai => dựng lại 1 lần
  }
}

function resolveTicket_(ss, req) {
  let seri = normSeri_(req.seri);
  if (!seri && req.code) seri = lookupCode_(ss, normCode_(req.code));
  const t = seri ? findTicket_(ss, seri) : null;
  if (!t) throw appErr_('NOT_FOUND', 'Không tìm thấy phiếu.');
  return t;
}

function writeTicket_(t) {
  t.sh.getRange(t.rowNum, 1, 1, t.lastCol).setValues([t.values]);
}

function loadCodeMap_(ss) {
  const sh = ss.getSheetByName(CFG.SHEET_CODES);
  const n = sh.getLastRow() - 1;
  const map = {};
  if (n > 0) sh.getRange(2, 1, n, 2).getValues().forEach(r => {
    const cd = normCode_(r[0]);
    if (cd && map[cd] === undefined) map[cd] = normSeri_(r[1]);
  });
  cachePutBig_(CacheService.getScriptCache(), 'codeMap', JSON.stringify(map));
  return map;
}

/** Mã vote => seri. Đọc cache; nếu không thấy thì đọc lại Sheet trước khi kết luận "không tồn tại". */
function lookupCode_(ss, code) {
  if (!code) return '';
  const cache = CacheService.getScriptCache();
  let map = null;
  try { map = JSON.parse(cacheGetBig_(cache, 'codeMap') || 'null'); } catch (e) { map = null; }
  if (map && map[code]) return map[code];
  map = loadCodeMap_(ss);
  return map[code] || '';
}

function seriHasCode_(ss, seri) {
  const sh = ss.getSheetByName(CFG.SHEET_CODES);
  const n = sh.getLastRow() - 1;
  if (n < 1) return false;
  return sh.getRange(2, 2, n, 1).getValues().some(r => normSeri_(r[0]) === seri);
}

function codeCount_(ss) {
  return Math.max(ss.getSheetByName(CFG.SHEET_CODES).getLastRow() - 1, 0);
}

function loadClasses_(ss) {
  const sh = ss.getSheetByName(CFG.SHEET_CLASSES);
  if (!sh) throw appErr_('NO_SETUP', 'Thiếu sheet "' + CFG.SHEET_CLASSES + '". Hãy chạy setup().');
  const n = sh.getLastRow() - 1;
  const list = [], byLop = {}, byHang = {};
  if (n > 0) sh.getRange(2, 1, n, 2).getValues().forEach(r => {
    const lop = str_(r[0]), hangDa = str_(r[1]);
    if (!lop || !hangDa) return;
    const x = { lop: lop, hangDa: hangDa };
    list.push(x); byLop[norm_(lop)] = x; byHang[norm_(hangDa)] = x;
  });
  return { list: list, byLop: byLop, byHang: byHang };
}

function lopOfHang_(classInfo, hangDa) {
  const x = classInfo.byHang[norm_(hangDa)];
  return x ? x.lop : '';
}

function appendHistory_(ss, rows) {
  if (!rows.length) return;
  const sh = ss.getSheetByName(CFG.SHEET_HISTORY);
  const start = sh.getLastRow() + 1;
  ensureRows_(sh, start + rows.length - 1);
  sh.getRange(start, 1, rows.length, HISTORY_HEADERS.length).setValues(rows.map(r => r.map(v => v == null ? '' : String(v))));
}

function findHistoryByRequest_(ss, requestId) {
  const sh = ss.getSheetByName(CFG.SHEET_HISTORY);
  const last = sh.getLastRow();
  if (last < 2) return null;
  const rows = sh.getRange(2, 1, last - 1, HISTORY_HEADERS.length).getValues();
  for (let i = rows.length - 1; i >= 0; i--) {
    if (str_(rows[i][7]) === requestId && str_(rows[i][2]) === ACT_SCAN) return { seri: normSeri_(rows[i][3]) };
  }
  return null;
}

/* ============================ TIỆN ÍCH ============================ */

/** Sheet mới chỉ có 1.000 dòng: thêm dòng (giữ định dạng văn bản) trước khi ghi xa hơn. */
function ensureRows_(sh, lastNeededRow) {
  const max = sh.getMaxRows();
  if (lastNeededRow > max) {
    const add = Math.max(lastNeededRow - max, 500);
    sh.insertRowsAfter(max, add);
    sh.getRange(max + 1, 1, add, sh.getMaxColumns()).setNumberFormat('@');
  }
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(CFG.LOCK_WAIT_MS)) throw appErr_('BUSY', 'Máy chủ đang bận. Chưa lưu – hãy bấm Gửi lại.');
  try {
    return fn();
  } finally {
    SpreadsheetApp.flush();
    lock.releaseLock();
  }
}

/** Cùng mã yêu cầu => trả lại đúng kết quả cũ, không ghi lần hai. */
function idempotent_(requestId, fn) {
  const cache = CacheService.getScriptCache();
  if (requestId) {
    const hit = cache.get('req:' + requestId);
    if (hit) { const r = JSON.parse(hit); r.replay = true; return r; }
  }
  const res = fn();
  if (requestId && res && res.ok) cache.put('req:' + requestId, JSON.stringify(res), CFG.CACHE_TTL_S);
  return res;
}

function view_(t) {
  const c = t.col, r = t.values;
  return {
    seri: t.seri, status: str_(r[c[H.STATUS]]), lo: str_(r[c[H.LO]]), time: cellStr_(r[c[H.TIME]]),
    hangDa: str_(r[c[H.VOTE]]), lop: str_(r[c[H.LOP]]), user: str_(r[c[H.USER]]), source: str_(r[c[H.SRC]]),
    onlineVote: str_(r[c[H.ON_VOTE]]), onlineTime: cellStr_(r[c[H.ON_TIME]])
  };
}

function describe_(t) { return describeRow_(t.values, t.col); }

function describeRow_(r, c) {
  if (str_(r[c[H.STATUS]]) !== STATUS_USED) return STATUS_UNUSED;
  return '[' + (str_(r[c[H.SRC]]) || '?') + '] ' + (str_(r[c[H.LOP]]) || '?') + ' – ' + str_(r[c[H.VOTE]]) +
    ' (' + (str_(r[c[H.USER]]) || '-') + ', ' + cellStr_(r[c[H.TIME]]) + ')';
}

function now_() { return Utilities.formatDate(new Date(), CFG.TZ, CFG.TIME_FMT); }

function str_(v) { return v == null ? '' : String(v).trim(); }

function cellStr_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, CFG.TZ, CFG.TIME_FMT);
  return str_(v);
}

/** Chuẩn hóa để so tên (bỏ dấu cách thừa, bỏ biến thể emoji, không phân biệt hoa thường). */
function norm_(s) {
  return str_(s).normalize('NFC').replace(/[︎️]/g, '').replace(/\s+/g, ' ').toLowerCase();
}

/** Seri: luôn là chuỗi, đủ 4 chữ số (giữ số 0 đầu). */
function normSeri_(v) {
  if (v == null || v === '') return '';
  let s = typeof v === 'number' ? String(Math.round(v)) : String(v).trim();
  s = s.replace(/^'/, '');
  if (/^\d+$/.test(s) && s.length < 4) s = ('0000' + s).slice(-4);
  return s;
}

/** Mã vote: nhận cả link https://.../v/ABCDE hoặc mã gõ tay. */
function normCode_(v) {
  let s = str_(v);
  const m = s.match(/\/v\/([A-Za-z0-9]+)/i);
  if (m) s = m[1];
  return s.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function cleanText_(v, max) { return str_(v).replace(/[\u0000-\u001f]/g, '').slice(0, max); }

function appErr_(code, msg) { const e = new Error(msg); e.appCode = code; return e; }

function cachePutBig_(cache, key, value) {
  const size = 90000;
  const parts = Math.ceil(value.length / size) || 1;
  const obj = {};
  for (let i = 0; i < parts; i++) obj[key + ':' + i] = value.substr(i * size, size);
  obj[key + ':n'] = String(parts);
  cache.putAll(obj, CFG.CACHE_TTL_S);
}

function cacheGetBig_(cache, key) {
  const n = Number(cache.get(key + ':n') || 0);
  if (!n) return null;
  const keys = [];
  for (let i = 0; i < n; i++) keys.push(key + ':' + i);
  const got = cache.getAll(keys);
  let out = '';
  for (let i = 0; i < n; i++) { if (got[keys[i]] == null) return null; out += got[keys[i]]; }
  return out;
}

function cacheRemoveBig_(cache, key) {
  const n = Number(cache.get(key + ':n') || 0);
  const keys = [key + ':n'];
  for (let i = 0; i < Math.max(n, 1); i++) keys.push(key + ':' + i);
  cache.removeAll(keys);
}
