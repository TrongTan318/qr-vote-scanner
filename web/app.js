/* QR Vote Scanner – Frontend (JavaScript thuần, không cần build) */
(function () {
  'use strict';

  const CFG = window.APP_CONFIG || {};
  const LS = {           // localStorage: chỉ lưu tiện ích trên máy này (KHÔNG lưu PIN)
    name: 'qrvote.name',
    cls: 'qrvote.class',
    queue: 'qrvote.queue',
    recent: 'qrvote.recent'
  };
  const SS_PIN = 'qrvote.pin'; // sessionStorage: tự xóa khi đóng tab

  const S = {
    user: '', pin: '', classes: [], cls: null,
    scanner: null, camOn: false,
    lastCam: { code: '', t: 0 },
    handled: new Map(),     // code -> thời điểm đã xử lý xong (chặn camera đọc lặp)
    inflight: new Set(),
    queue: [], recent: [],
    sendingQueue: false,
    audio: null
  };

  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ======================= LƯU TRỮ CỤC BỘ ======================= */
  function lsGet(k, def) { try { const v = localStorage.getItem(k); return v == null ? def : JSON.parse(v); } catch (e) { return def; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* bỏ qua */ } }
  function ssGet(k) { try { return sessionStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function ssSet(k, v) { try { if (v) sessionStorage.setItem(k, v); else sessionStorage.removeItem(k); } catch (e) { /* bỏ qua */ } }

  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  function normCode(v) {
    let s = String(v || '').trim();
    const m = s.match(/\/v\/([A-Za-z0-9]+)/i);
    if (m) s = m[1];
    return s.toUpperCase().replace(/[^A-Z0-9]/g, '');
  }
  function normSeri(v) {
    let s = String(v == null ? '' : v).trim().replace(/^'/, '');
    if (/^\d+$/.test(s) && s.length < 4) s = ('0000' + s).slice(-4);
    return s;
  }

  /* ======================= GỌI API ======================= */
  class ApiError extends Error { constructor(code, msg) { super(msg); this.code = code; } }
  class NetError extends Error {}

  async function api(action, payload, timeoutMs) {
    if (!CFG.API_URL || /DAN_URL/.test(CFG.API_URL)) throw new ApiError('NO_CONFIG', 'Chưa cấu hình API_URL trong config.js');
    const body = JSON.stringify(Object.assign({ action: action, pin: S.pin, user: S.user }, payload || {}));
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs || 20000);
    let text;
    try {
      // text/plain => không bị CORS preflight với Apps Script
      const res = await fetch(CFG.API_URL, { method: 'POST', body: body, headers: { 'Content-Type': 'text/plain;charset=utf-8' }, redirect: 'follow', signal: ctrl.signal });
      text = await res.text();
    } catch (e) {
      throw new NetError('Mất mạng hoặc máy chủ không phản hồi');
    } finally {
      clearTimeout(timer);
    }
    let data;
    try { data = JSON.parse(text); } catch (e) {
      throw new NetError('Máy chủ trả về dữ liệu lạ (kiểm tra lại bản triển khai Apps Script)');
    }
    setNet(true);
    if (!data.ok) {
      if (data.code === 'BAD_PIN' && action !== 'login') { logout('PIN không còn đúng, hãy đăng nhập lại.'); }
      throw new ApiError(data.code, data.error || 'Lỗi không rõ');
    }
    return data;
  }

  function setNet(ok) {
    const el = $('net-status');
    const online = ok && navigator.onLine;
    el.textContent = online ? '● Trực tuyến' : '● Mất mạng';
    el.className = 'net ' + (online ? 'net-ok' : 'net-bad');
  }

  /* ======================= ÂM BÁO / RUNG ======================= */
  function initAudio() {
    try { if (!S.audio) S.audio = new (window.AudioContext || window.webkitAudioContext)(); if (S.audio.state === 'suspended') S.audio.resume(); } catch (e) { S.audio = null; }
  }
  function tone(freq, ms, delay) {
    if (!S.audio) return;
    try {
      const t0 = S.audio.currentTime + (delay || 0) / 1000;
      const o = S.audio.createOscillator(), g = S.audio.createGain();
      o.frequency.value = freq; o.type = 'sine';
      g.gain.setValueAtTime(0.25, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + ms / 1000);
      o.connect(g); g.connect(S.audio.destination); o.start(t0); o.stop(t0 + ms / 1000 + 0.02);
    } catch (e) { /* bỏ qua */ }
  }
  function feedback(kind) {
    const vib = p => { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) { /* iPhone không hỗ trợ rung */ } };
    if (kind === 'ok') { tone(1250, 120); vib(80); }
    else if (kind === 'already') { tone(700, 120); tone(700, 120, 180); vib([80, 80, 80]); }
    else { tone(300, 450); vib([250, 100, 250]); }
  }

  function toast(msg, ms) {
    const el = $('toast');
    el.textContent = msg; el.classList.remove('hidden');
    clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.add('hidden'), ms || 2500);
  }

  /* ======================= ĐĂNG NHẬP ======================= */
  async function doLogin(e) {
    e.preventDefault();
    initAudio();
    const name = $('login-name').value.trim();
    const pin = $('login-pin').value.trim();
    $('login-error').textContent = '';
    if (!name || !pin) return;
    $('login-btn').disabled = true; $('login-btn').textContent = 'Đang kiểm tra…';
    S.user = name; S.pin = pin;
    try {
      const r = await api('login', {});
      lsSet(LS.name, name); ssSet(SS_PIN, pin);
      $('login-pin').value = '';
      enterApp(r.classes);
    } catch (err) {
      S.pin = '';
      $('login-error').textContent = err.message;
    } finally {
      $('login-btn').disabled = false; $('login-btn').textContent = 'Đăng nhập';
    }
  }

  function enterApp(classes) {
    S.classes = classes || [];
    const saved = lsGet(LS.cls, null);
    S.cls = saved ? (S.classes.find(c => c.lop === saved.lop) || null) : null;
    $('screen-login').classList.add('hidden');
    $('screen-app').classList.remove('hidden');
    $('user-label').textContent = '👤 ' + S.user;
    renderBanner(); renderQueue(); renderRecent();
    if (!S.cls) openClassPicker('Chọn lớp để quét', null, pickScanClass);
    if (S.queue.length) sendQueue();
  }

  function logout(msg) {
    stopCamera();
    S.pin = ''; ssSet(SS_PIN, '');
    $('screen-app').classList.add('hidden');
    $('screen-login').classList.remove('hidden');
    $('login-error').textContent = msg || '';
  }

  /* ======================= LỚP ĐANG CHỌN ======================= */
  function renderBanner() {
    const b = $('class-banner');
    if (S.cls) {
      b.classList.remove('none');
      $('banner-class').textContent = S.cls.lop;
      $('banner-hang').textContent = S.cls.hangDa;
    } else {
      b.classList.add('none');
      $('banner-class').textContent = 'Chưa chọn lớp';
      $('banner-hang').textContent = 'Bấm "Đổi lớp" để chọn';
    }
    document.documentElement.style.setProperty('--banner-h', b.offsetHeight + 'px');
  }

  function pickScanClass(c) {
    S.cls = c; lsSet(LS.cls, c);
    S.handled.clear();
    renderBanner();
    toast('Đang quét cho: ' + c.lop);
  }

  function openClassPicker(title, sub, onPick) {
    $('modal-title').textContent = title;
    $('modal-sub').textContent = sub || '';
    const grid = $('modal-classes');
    grid.innerHTML = '';
    S.classes.forEach(c => {
      const btn = document.createElement('button');
      btn.className = 'class-btn' + (S.cls && S.cls.lop === c.lop ? ' current' : '');
      btn.innerHTML = '<b>' + esc(c.lop) + '</b><span>' + esc(c.hangDa) + '</span>';
      btn.onclick = () => { closeModal(); onPick(c); };
      grid.appendChild(btn);
    });
    $('modal').classList.remove('hidden');
  }
  function closeModal() { $('modal').classList.add('hidden'); }

  /* ======================= CAMERA ======================= */
  async function toggleCamera() {
    initAudio();
    if (S.camOn) return stopCamera();
    if (!S.cls) { openClassPicker('Chọn lớp để quét', null, c => { pickScanClass(c); toggleCamera(); }); return; }
    if (!window.Html5Qrcode) { toast('Không tải được thư viện quét QR. Kiểm tra mạng rồi tải lại trang.', 4000); return; }
    try {
      if (!S.scanner) {
        S.scanner = new Html5Qrcode('reader', {
          formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
          experimentalFeatures: { useBarCodeDetectorIfSupported: true },
          verbose: false
        });
      }
      await S.scanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: (w, h) => { const s = Math.floor(Math.min(w, h) * 0.75); return { width: s, height: s }; } },
        onCameraDecode,
        () => {}
      );
      S.camOn = true;
      $('btn-cam').textContent = 'Tắt camera';
    } catch (e) {
      toast('Không mở được camera: ' + (e && e.message ? e.message : e) + '. Hãy cho phép quyền camera (trang phải chạy HTTPS).', 5000);
    }
  }

  async function stopCamera() {
    if (S.scanner && S.camOn) { try { await S.scanner.stop(); S.scanner.clear(); } catch (e) { /* bỏ qua */ } }
    S.camOn = false;
    $('btn-cam').textContent = 'Bật camera';
  }

  function onCameraDecode(text) {
    const code = normCode(text);
    if (!code) return;
    const now = Date.now();
    // Chặn đọc lặp: cùng 1 mã liên tục trong 4 giây, hoặc mã vừa xử lý xong trong 60 giây
    if (code === S.lastCam.code && now - S.lastCam.t < 4000) { S.lastCam.t = now; return; }
    S.lastCam = { code: code, t: now };
    const h = S.handled.get(code);
    if (h && now - h < 60000) { toast('Phiếu này vừa quét xong'); return; }
    submitCode(code);
  }

  /* ======================= QUÉT / GỬI ======================= */
  function submitCode(raw) {
    const code = normCode(raw);
    if (!code) return;
    if (!S.cls) { openClassPicker('Chọn lớp trước khi quét', null, pickScanClass); return; }
    if (S.inflight.has(code)) return;
    if (S.queue.some(q => q.code === code)) { toast('Mã này đang chờ gửi lại'); sendQueue(); return; }
    const item = { id: uuid(), code: code, lop: S.cls.lop, hangDa: S.cls.hangDa, at: Date.now() };
    sendScan(item, false);
  }

  async function sendScan(item, isRetry) {
    S.inflight.add(item.code);
    if (!isRetry) showResult('sending', '<div class="big">Đang gửi…</div><div class="detail">Lớp ' + esc(item.lop) + '</div>');
    try {
      const r = await api('scan', { code: item.code, lop: item.lop, requestId: item.id, retry: isRetry });
      removeFromQueue(item.id);
      S.handled.set(item.code, Date.now());
      handleScanResult(item, r, isRetry);
      return true;
    } catch (e) {
      if (e instanceof ApiError && (e.code === 'BAD_PIN' || e.code === 'LOCKED')) {
        addToQueue(item); // giữ lại, gửi sau khi đăng nhập lại
      } else if (e instanceof NetError || (e instanceof ApiError && e.code === 'BUSY')) {
        setNet(!(e instanceof NetError));
        addToQueue(item);
        if (!isRetry) {
          feedback('error');
          showResult('unsaved', '<div class="big">CHƯA LƯU</div><div class="detail">' + esc(e.message) +
            '. Phiếu đã đưa vào danh sách "Chưa lưu" – bấm Gửi lại khi có mạng.</div>');
        }
      } else {
        feedback('error');
        showResult('error', '<div class="big">LỖI – CHƯA LƯU</div><div class="detail">' + esc(e.message) + '</div>');
      }
      return false;
    } finally {
      S.inflight.delete(item.code);
    }
  }

  function handleScanResult(item, r, isRetry) {
    const t = r.ticket || {};
    if (r.status === 'OK') {
      feedback('ok');
      let extra = '';
      if (r.overrodeOnline) extra = '<div class="detail">⚠ Phiếu này đã vote online cho "' + esc(r.onlineVote) + '" – đã ghi theo phiếu giấy.</div>';
      if (r.replay) extra += '<div class="detail">(Máy chủ đã ghi từ lần gửi trước – không tính trùng)</div>';
      showResult('ok', '<div class="big">✔ ĐÃ GHI · Seri ' + esc(t.seri) + '</div><div class="detail">' + esc(t.lop || item.lop) + ' – ' + esc(t.hangDa || item.hangDa) +
        (t.time ? ' · ' + esc(t.time) : '') + '</div>' + extra);
      addRecent({ kind: 'ok', seri: t.seri, lop: t.lop || item.lop, time: t.time, note: isRetry ? 'gửi lại' : '' });
    } else if (r.status === 'ALREADY') {
      feedback('already');
      const box = showResult('already', '<div class="big">ĐÃ QUÉT TRƯỚC ĐÓ · Seri ' + esc(t.seri) + '</div>' +
        '<div class="detail">Lớp <b>' + esc(t.lop) + '</b> – ' + esc(t.hangDa) + '<br>Người quét: ' + esc(t.user) + ' · ' + esc(t.time) + '</div>' +
        '<div class="detail">Không ghi đè. Muốn đổi thì bấm Sửa.</div>' +
        '<div class="actions">' +
        (r.sameClass ? '' : '<button class="btn btn-warn" data-act="edit-current">Sửa sang ' + esc(item.lop) + '</button>') +
        '<button class="btn" data-act="edit-pick">Sửa sang lớp khác…</button>' +
        '<button class="btn btn-danger" data-act="cancel">Hủy phiếu</button></div>');
      bindTicketActions(box, t.seri, item.lop);
      addRecent({ kind: 'already', seri: t.seri, lop: t.lop, time: t.time, note: 'đã quét bởi ' + t.user });
    } else if (r.status === 'NOT_FOUND') {
      feedback('error');
      showResult('error', '<div class="big">✖ MÃ KHÔNG TỒN TẠI</div><div class="detail">Mã "' + esc(r.code || item.code) +
        '" không có trong bảng mã. Kiểm tra lại phiếu hoặc nhập tay.</div>');
      addRecent({ kind: 'error', seri: '', lop: item.lop, time: '', note: 'mã không tồn tại' });
    } else if (r.status === 'SERI_MISSING') {
      feedback('error');
      showResult('error', '<div class="big">✖ SERI ' + esc(r.seri) + ' CHƯA CÓ TRONG DANH SÁCH</div><div class="detail">Mã có trong bảng ghép nhưng sheet "Tất cả phiếu" chưa có seri này. Báo người quản lý nạp thêm.</div>');
      addRecent({ kind: 'error', seri: r.seri, lop: item.lop, time: '', note: 'seri chưa có' });
    } else {
      feedback('error');
      showResult('error', '<div class="big">Kết quả lạ</div><div class="detail">' + esc(JSON.stringify(r)) + '</div>');
    }
  }

  function showResult(kind, html) {
    const el = $('result');
    el.className = 'result result-' + kind;
    el.innerHTML = html;
    void el.offsetWidth; el.classList.add('flash');
    return el;
  }

  /* ======================= SỬA / HỦY ======================= */
  function bindTicketActions(container, seri, currentLop) {
    container.querySelectorAll('[data-act]').forEach(btn => {
      btn.onclick = () => {
        const act = btn.getAttribute('data-act');
        if (act === 'edit-current') doEdit(seri, S.classes.find(c => c.lop === currentLop));
        else if (act === 'edit-pick') openClassPicker('Sửa phiếu seri ' + seri, 'Chọn lớp đúng cho phiếu này', c => doEdit(seri, c));
        else if (act === 'cancel') doCancel(seri);
      };
    });
  }

  async function runWrite(label, action, payload) {
    payload.requestId = payload.requestId || uuid();
    try {
      return await api(action, payload);
    } catch (e) {
      if (e instanceof NetError || (e instanceof ApiError && e.code === 'BUSY')) {
        feedback('error');
        if (confirm(label + ' CHƯA LƯU: ' + e.message + '\n\nBấm OK để thử gửi lại (không bị tính trùng).')) return runWrite(label, action, payload);
      } else {
        feedback('error');
        alert(label + ' thất bại: ' + e.message);
      }
      return null;
    }
  }

  async function doEdit(seri, cls) {
    if (!cls) return;
    if (!confirm('Đổi phiếu seri ' + seri + ' sang lớp "' + cls.lop + '"?')) return;
    const r = await runWrite('Sửa', 'edit', { seri: seri, lop: cls.lop });
    if (!r) return;
    feedback('ok');
    const t = r.ticket;
    showResult('ok', '<div class="big">✔ ĐÃ SỬA · Seri ' + esc(t.seri) + '</div><div class="detail">Giờ thuộc lớp ' + esc(t.lop) + ' – ' + esc(t.hangDa) + '</div>' +
      (r.status === 'NO_CHANGE' ? '<div class="detail">(Đã đúng lớp này, không cần đổi)</div>' : ''));
    toast('Đã sửa seri ' + t.seri + ' → ' + t.lop, 3000);
    addRecent({ kind: 'ok', seri: t.seri, lop: t.lop, time: '', note: 'đã sửa' });
    refreshLookupIfShown(seri);
  }

  async function doCancel(seri) {
    if (!confirm('HỦY phiếu giấy seri ' + seri + '?\nNếu phiếu từng có bình chọn online thì sẽ khôi phục bình chọn online.')) return;
    const r = await runWrite('Hủy', 'cancel', { seri: seri });
    if (!r) return;
    feedback('ok');
    const t = r.ticket;
    showResult('ok', '<div class="big">✔ ĐÃ HỦY PHIẾU GIẤY · Seri ' + esc(t.seri) + '</div><div class="detail">' +
      (r.restoredOnline ? 'Đã khôi phục bình chọn online: ' + esc(t.hangDa) : 'Phiếu trở về "Chưa dùng".') + '</div>');
    toast('Đã hủy phiếu giấy seri ' + t.seri + (r.restoredOnline ? ' (khôi phục online)' : ''), 3000);
    S.handled.clear(); // cho phép quét lại phiếu vừa hủy
    addRecent({ kind: 'already', seri: t.seri, lop: '', time: '', note: 'đã hủy' });
    refreshLookupIfShown(seri);
  }

  /* ======================= HÀNG ĐỢI CHƯA LƯU ======================= */
  function addToQueue(item) {
    if (!S.queue.some(q => q.id === item.id)) { S.queue.push(item); lsSet(LS.queue, S.queue); }
    renderQueue();
  }
  function removeFromQueue(id) {
    const n = S.queue.length;
    S.queue = S.queue.filter(q => q.id !== id);
    if (S.queue.length !== n) { lsSet(LS.queue, S.queue); renderQueue(); }
  }
  function renderQueue() {
    $('pending-card').hidden = S.queue.length === 0;
    $('pending-count').textContent = S.queue.length;
    $('pending-list').innerHTML = S.queue.map(q =>
      '<li><div><span class="tag tag-unsaved">Chưa lưu</span> ' + esc(q.lop) +
      '<div class="meta">Quét lúc ' + new Date(q.at).toLocaleTimeString('vi-VN') + '</div></div>' +
      '<div class="btns"><button class="btn" data-del="' + esc(q.id) + '">Bỏ</button></div></li>').join('');
    $('pending-list').querySelectorAll('[data-del]').forEach(b => {
      b.onclick = () => { if (confirm('Bỏ phiếu chưa lưu này? (Máy chủ chưa ghi nhận nó)')) removeFromQueue(b.getAttribute('data-del')); };
    });
  }
  async function sendQueue() {
    if (S.sendingQueue || !S.queue.length || !S.pin) return;
    S.sendingQueue = true;
    $('btn-resend').disabled = true;
    let okN = 0;
    try {
      for (const item of S.queue.slice()) {
        const ok = await sendScan(item, true);
        if (!ok) break; // vẫn mất mạng => dừng, thử lại sau
        okN++;
      }
    } finally {
      S.sendingQueue = false;
      $('btn-resend').disabled = false;
    }
    if (okN) toast('Đã gửi lại ' + okN + ' phiếu' + (S.queue.length ? ', còn ' + S.queue.length + ' chưa lưu' : ''), 3500);
  }

  /* ======================= DANH SÁCH VỪA QUÉT ======================= */
  function addRecent(x) {
    x.at = Date.now();
    S.recent.unshift(x);
    S.recent = S.recent.slice(0, 50);
    lsSet(LS.recent, S.recent);
    renderRecent();
  }
  function renderRecent() {
    const tagCls = { ok: 'tag-ok', already: 'tag-already', error: 'tag-error' };
    const tagTxt = { ok: 'Đã ghi', already: 'Lưu ý', error: 'Lỗi' };
    $('recent-empty').hidden = S.recent.length > 0;
    $('recent-list').innerHTML = S.recent.map(x =>
      '<li><div><span class="tag ' + tagCls[x.kind] + '">' + tagTxt[x.kind] + '</span> ' +
      (x.seri ? '<b>Seri ' + esc(x.seri) + '</b> ' : '') + esc(x.lop || '') +
      '<div class="meta">' + new Date(x.at).toLocaleTimeString('vi-VN') + (x.note ? ' · ' + esc(x.note) : '') + '</div></div>' +
      (x.seri ? '<div class="btns"><button class="btn" data-seri="' + esc(x.seri) + '">Xem</button></div>' : '') + '</li>').join('');
    $('recent-list').querySelectorAll('[data-seri]').forEach(b => {
      b.onclick = () => { showTab('admin'); $('lookup-input').value = b.getAttribute('data-seri'); doLookup(); };
    });
  }

  /* ======================= BẢNG ĐẾM ======================= */
  async function loadStats() {
    $('btn-stats').disabled = true;
    try {
      const r = await api('stats', {});
      const rows = r.rows.slice().sort((a, b) => b.total - a.total);
      $('stats-body').innerHTML = rows.map(x =>
        '<tr class="' + (S.cls && x.lop === S.cls.lop ? 'current' : '') + '"><td><b>' + esc(x.lop) + '</b><span>' + esc(x.hangDa) + '</span></td>' +
        '<td>' + x.offline + '</td><td>' + x.online + '</td><td class="total">' + x.total + '</td></tr>').join('') +
        '<tr><td><b>Cộng</b></td><td><b>' + r.totals.offline + '</b></td><td><b>' + r.totals.online + '</b></td><td class="total">' + r.totals.used + '</td></tr>';
      $('stats-totals').textContent = 'Tổng phiếu: ' + r.totals.tickets + ' · Đã dùng: ' + r.totals.used + ' · Chưa dùng: ' + r.totals.unused +
        ' · Mã đã nạp: ' + r.totals.codes + ' · Cập nhật ' + r.serverTime;
    } catch (e) {
      $('stats-totals').textContent = 'Không tải được: ' + e.message;
    } finally {
      $('btn-stats').disabled = false;
    }
  }

  /* ======================= TRA CỨU ======================= */
  let lastLookup = '';
  async function doLookup(e) {
    if (e) e.preventDefault();
    const raw = $('lookup-input').value.trim();
    if (!raw) return;
    lastLookup = raw;
    const box = $('lookup-result');
    box.innerHTML = '<p class="muted">Đang tìm…</p>';
    const isSeri = /^\d{1,6}$/.test(raw);
    try {
      const r = await api('lookup', isSeri ? { seri: normSeri(raw) } : { code: normCode(raw) });
      if (r.status === 'NOT_FOUND') { box.innerHTML = '<div class="report bad">Mã không tồn tại trong bảng mã.</div>'; return; }
      if (r.status === 'SERI_MISSING') { box.innerHTML = '<div class="report bad">Seri ' + esc(r.seri) + ' chưa có trong sheet "Tất cả phiếu".</div>'; return; }
      const t = r.ticket;
      const paper = t.source === 'Offline';
      box.innerHTML = '<div class="report">' +
        '<div><b>Seri ' + esc(t.seri) + '</b> · ' + esc(t.lo) + (r.hasCode === false ? ' · <span class="bad">chưa có mã vote</span>' : '') + '</div>' +
        '<div>Trạng thái: <b>' + esc(t.status) + '</b>' + (t.source ? ' · Nguồn: <b>' + esc(t.source) + '</b>' : '') + '</div>' +
        (t.status === 'Đã dùng' ? '<div>Lớp: <b>' + esc(t.lop || '?') + '</b> – ' + esc(t.hangDa) + '</div><div>Thời điểm: ' + esc(t.time) + (t.user ? ' · Người quét: ' + esc(t.user) : '') + '</div>' : '') +
        (t.onlineVote ? '<div class="muted">Bình chọn online (đã bị phiếu giấy thay thế): ' + esc(t.onlineVote) + ' · ' + esc(t.onlineTime) + '</div>' : '') +
        (paper ? '<div class="actions" style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap">' +
          '<button class="btn" data-act="edit-pick">Sửa lớp…</button><button class="btn btn-danger" data-act="cancel">Hủy phiếu giấy</button></div>' :
          '<div class="muted" style="margin-top:6px">Chỉ sửa/hủy được phiếu đã quét giấy.</div>') +
        '</div>';
      if (paper) bindTicketActions(box, t.seri, t.lop);
    } catch (err) {
      box.innerHTML = '<div class="report bad">Lỗi: ' + esc(err.message) + '</div>';
    }
  }
  function refreshLookupIfShown(seri) {
    if (!$('tab-admin').classList.contains('hidden') && lastLookup && normSeri(lastLookup) === seri) doLookup();
  }

  /* ======================= ĐỌC FILE EXCEL / CSV ======================= */
  function readSheetRows(file) {
    return new Promise((resolve, reject) => {
      if (!window.XLSX) return reject(new Error('Chưa tải xong thư viện Excel, thử lại sau vài giây.'));
      const fr = new FileReader();
      fr.onerror = () => reject(new Error('Không đọc được file'));
      fr.onload = () => {
        try {
          const isCsv = /\.csv$/i.test(file.name);
          // raw:true với CSV => giữ nguyên chuỗi (không mất số 0 đầu seri)
          const wb = XLSX.read(new Uint8Array(fr.result), { type: 'array', raw: isCsv, codepage: 65001 });
          const name = wb.SheetNames.indexOf('Tất cả phiếu') >= 0 ? 'Tất cả phiếu' : wb.SheetNames[0];
          const aoa = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: '' });
          resolve({ sheet: name, aoa: aoa });
        } catch (e) { reject(e); }
      };
      fr.readAsArrayBuffer(file);
    });
  }
  const keyOf = s => String(s).normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
  function findCol(header, names) {
    const h = header.map(keyOf);
    for (const n of names) { const i = h.indexOf(keyOf(n)); if (i >= 0) return i; }
    return -1;
  }

  /* ======================= NHẬP FILE ONLINE ======================= */
  async function onOnlineFile(e) {
    const file = e.target.files[0];
    const box = $('online-report');
    if (!file) return;
    box.innerHTML = '<p class="muted">Đang đọc file…</p>';
    try {
      const { sheet, aoa } = await readSheetRows(file);
      const hi = aoa.findIndex(r => findCol(r, ['Số seri']) >= 0);
      if (hi < 0) throw new Error('Không thấy cột "Số seri" trong sheet "' + sheet + '"');
      const hdr = aoa[hi];
      const ci = { seri: findCol(hdr, ['Số seri']), st: findCol(hdr, ['Trạng thái']), lo: findCol(hdr, ['Lô']), time: findCol(hdr, ['Thời điểm dùng']), vote: findCol(hdr, ['Bình chọn cho']) };
      if (ci.st < 0 || ci.vote < 0) throw new Error('Thiếu cột "Trạng thái" hoặc "Bình chọn cho"');
      const rows = aoa.slice(hi + 1).filter(r => String(r[ci.seri]).trim() !== '').map(r => ({
        seri: normSeri(r[ci.seri]), trangThai: r[ci.st], lo: ci.lo >= 0 ? r[ci.lo] : '', thoiDiem: ci.time >= 0 ? r[ci.time] : '', binhChonCho: r[ci.vote]
      }));
      box.innerHTML = '<p class="muted">Đọc được ' + rows.length + ' dòng. Đang kiểm tra với máy chủ…</p>';
      const pre = await api('importOnline', { rows: rows, dryRun: true }, 90000);
      box.innerHTML = onlineReportHtml(pre.report, true) +
        '<div class="row"><button class="btn btn-primary" id="btn-online-go">Xác nhận nhập</button><button class="btn" id="btn-online-no">Hủy</button></div>';
      $('btn-online-no').onclick = () => { box.innerHTML = ''; e.target.value = ''; };
      $('btn-online-go').onclick = async () => {
        $('btn-online-go').disabled = true; $('btn-online-go').textContent = 'Đang nhập…';
        try {
          const r = await api('importOnline', { rows: rows }, 120000);
          box.innerHTML = '<p class="good">✔ Đã nhập xong.</p>' + onlineReportHtml(r.report, false);
          e.target.value = '';
        } catch (err) {
          box.innerHTML = '<div class="report bad">Chưa nhập được: ' + esc(err.message) + '. Có thể chọn lại file để thử lại (nhập lại không bị trùng).</div>';
        }
      };
    } catch (err) {
      box.innerHTML = '<div class="report bad">' + esc(err.message) + '</div>';
    }
  }
  function onlineReportHtml(r, preview) {
    return '<div class="report"><b>' + (preview ? 'Xem trước (chưa ghi)' : 'Kết quả') + '</b><ul>' +
      '<li>Seri mới thêm vào danh sách: <b>' + r.added + '</b></li>' +
      '<li>Cập nhật bình chọn online: <b>' + r.updated + '</b></li>' +
      '<li>Giữ kết quả giấy (bỏ qua online): <b>' + r.keptPaper + '</b></li>' +
      '<li>Online chuyển về "Chưa dùng": <b>' + r.reverted + '</b></li>' +
      '<li>Không đổi: ' + r.unchanged + ' · Seri lỗi: ' + r.invalid + ' · Seri trùng trong file: ' + r.duplicate + '</li>' +
      '<li>Tổng số phiếu sau khi nhập: <b>' + r.totalAfter + '</b></li></ul>' +
      (r.unknownNames && r.unknownNames.length ? '<div class="bad">Tên hang đá không khớp sheet "Lớp": ' + r.unknownNames.map(esc).join('; ') + '</div>' : '') +
      '</div>';
  }

  /* ======================= NẠP BẢNG GHÉP MÃ ======================= */
  async function onCodesFile(e) {
    const file = e.target.files[0];
    const box = $('codes-report');
    if (!file) return;
    box.innerHTML = '<p class="muted">Đang đọc file…</p>';
    try {
      const { aoa } = await readSheetRows(file);
      const names = { code: ['Mã vote', 'Ma vote', 'code', 'ma'], seri: ['Số seri', 'So seri', 'seri', 'serial'] };
      const hi = aoa.findIndex(r => findCol(r, names.code) >= 0 && findCol(r, names.seri) >= 0);
      if (hi < 0) throw new Error('File phải có 2 cột "Mã vote" và "Số seri"');
      const cc = findCol(aoa[hi], names.code), cs = findCol(aoa[hi], names.seri);
      const rows = aoa.slice(hi + 1).filter(r => String(r[cc]).trim() || String(r[cs]).trim())
        .map(r => ({ code: normCode(r[cc]), seri: normSeri(r[cs]) }));
      box.innerHTML = '<p class="muted">Đọc được ' + rows.length + ' dòng. Đang kiểm tra…</p>';
      const pre = await api('importCodes', { rows: rows, dryRun: true, source: file.name }, 90000);
      const rep = pre.report;
      const hasProblem = rep.invalid.length || rep.dupCodeInFile.length || rep.dupSeriInFile.length || rep.conflicts.length;
      box.innerHTML = codesReportHtml(rep, true) + (rep.added ?
        '<div class="row"><button class="btn btn-primary" id="btn-codes-go">' + (hasProblem ? 'Vẫn nạp ' + rep.added + ' mã hợp lệ' : 'Xác nhận nạp ' + rep.added + ' mã') + '</button><button class="btn" id="btn-codes-no">Hủy</button></div>' : '');
      if (!rep.added) return;
      $('btn-codes-no').onclick = () => { box.innerHTML = ''; e.target.value = ''; };
      $('btn-codes-go').onclick = async () => {
        $('btn-codes-go').disabled = true; $('btn-codes-go').textContent = 'Đang nạp…';
        try {
          const r = await api('importCodes', { rows: rows, source: file.name }, 120000);
          box.innerHTML = '<p class="good">✔ Đã nạp xong.</p>' + codesReportHtml(r.report, false);
          e.target.value = '';
        } catch (err) {
          box.innerHTML = '<div class="report bad">Chưa nạp được: ' + esc(err.message) + '. Chọn lại file để thử lại (mã đã nạp sẽ được bỏ qua).</div>';
        }
      };
    } catch (err) {
      box.innerHTML = '<div class="report bad">' + esc(err.message) + '</div>';
    }
  }
  function codesReportHtml(r, preview) {
    const list = (arr, f) => '<ul>' + arr.slice(0, 30).map(x => '<li>' + f(x) + '</li>').join('') + (arr.length > 30 ? '<li>… và ' + (arr.length - 30) + ' dòng nữa</li>' : '') + '</ul>';
    let h = '<div class="report"><b>' + (preview ? 'Kiểm tra (chưa ghi)' : 'Kết quả') + '</b><ul>' +
      '<li>Tổng dòng trong file: ' + r.total + '</li>' +
      '<li class="good">Mã mới ' + (preview ? 'sẽ nạp' : 'đã nạp') + ': ' + r.added + '</li>' +
      '<li>Đã có sẵn (giống hệt, bỏ qua): ' + r.same + '</li></ul>';
    if (r.invalid.length) h += '<div class="bad">Sai định dạng (' + r.invalid.length + '):</div>' + list(r.invalid, x => 'Dòng ' + x.line + ': mã "' + esc(x.code) + '", seri "' + esc(x.seri) + '"');
    if (r.dupCodeInFile.length) h += '<div class="bad">Mã trùng trong file (' + r.dupCodeInFile.length + '):</div>' + list(r.dupCodeInFile, x => 'Dòng ' + x.line + ' trùng dòng ' + x.firstLine + ' (seri ' + esc(x.seri) + ')');
    if (r.dupSeriInFile.length) h += '<div class="bad">Seri trùng trong file (' + r.dupSeriInFile.length + '):</div>' + list(r.dupSeriInFile, x => 'Dòng ' + x.line + ': seri ' + esc(x.seri) + ' trùng dòng ' + x.firstLine);
    if (r.conflicts.length) h += '<div class="bad">Xung đột với dữ liệu đã có – KHÔNG ghi đè (' + r.conflicts.length + '):</div>' + list(r.conflicts, x => 'Dòng ' + x.line + ': seri ' + esc(x.seri) + ' – ' + esc(x.reason));
    if (r.notInTickets.length) h += '<div class="bad">Seri chưa có trong sheet "Tất cả phiếu" (' + r.notInTickets.length + '): ' + r.notInTickets.slice(0, 40).map(esc).join(', ') + '</div>';
    return h + '</div>';
  }

  /* ======================= XUẤT EXCEL ======================= */
  async function doExport() {
    const btn = $('btn-export');
    if (!window.XLSX) { toast('Chưa tải xong thư viện Excel'); return; }
    btn.disabled = true; btn.textContent = 'Đang tạo file…';
    try {
      const r = await api('export', {}, 90000);
      const wb = XLSX.utils.book_new();
      // STT là số; Số seri giữ dạng chữ (không mất số 0 đầu)
      const tickets = r.tickets.map((row, i) => i === 0 ? row : row.map((v, j) => (j === 0 && /^\d+$/.test(v)) ? Number(v) : v));
      const ws1 = XLSX.utils.aoa_to_sheet(tickets);
      ws1['!cols'] = [6, 8, 11, 9, 17, 40, 14, 14, 9, 30, 17].map(w => ({ wch: w }));
      XLSX.utils.book_append_sheet(wb, ws1, 'Tất cả phiếu');
      const st = [['Lớp', 'Tên hang đá', 'Phiếu giấy', 'Online', 'Tổng']].concat(
        r.stats.rows.map(x => [x.lop, x.hangDa, x.offline, x.online, x.total]),
        [['Cộng', '', r.stats.totals.offline, r.stats.totals.online, r.stats.totals.used]]);
      const ws2 = XLSX.utils.aoa_to_sheet(st);
      ws2['!cols'] = [16, 44, 11, 9, 9].map(w => ({ wch: w }));
      XLSX.utils.book_append_sheet(wb, ws2, 'Đếm theo lớp');
      const ws3 = XLSX.utils.aoa_to_sheet(r.history);
      ws3['!cols'] = [17, 14, 18, 8, 50, 50, 40, 20].map(w => ({ wch: w }));
      XLSX.utils.book_append_sheet(wb, ws3, 'Lịch sử');
      const d = new Date(), p = n => String(n).padStart(2, '0');
      XLSX.writeFile(wb, 'ket-qua-binh-chon-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + '.xlsx');
    } catch (e) {
      alert('Không xuất được: ' + e.message);
    } finally {
      btn.disabled = false; btn.textContent = 'Tải file Excel';
    }
  }

  /* ======================= TAB ======================= */
  function showTab(name) {
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.getAttribute('data-tab') === name));
    ['scan', 'stats', 'admin'].forEach(n => $('tab-' + n).classList.toggle('hidden', n !== name));
    if (name !== 'scan') stopCamera();
    if (name === 'stats') loadStats();
  }

  /* ======================= KHỞI ĐỘNG ======================= */
  function init() {
    $('event-title').textContent = CFG.EVENT_TITLE || '';
    $('login-name').value = lsGet(LS.name, '') || '';
    S.queue = lsGet(LS.queue, []) || [];
    S.recent = lsGet(LS.recent, []) || [];

    $('login-form').addEventListener('submit', doLogin);
    $('btn-change-class').onclick = () => openClassPicker('Đổi lớp đang quét', 'Các phiếu quét sau đây sẽ ghi cho lớp được chọn', pickScanClass);
    $('modal-close').onclick = closeModal;
    $('btn-cam').onclick = toggleCamera;
    $('manual-form').addEventListener('submit', e => {
      e.preventDefault(); initAudio();
      const v = $('manual-code').value;
      if (normCode(v)) { submitCode(v); $('manual-code').value = ''; }
    });
    $('btn-resend').onclick = sendQueue;
    document.querySelectorAll('.tab').forEach(t => { t.onclick = () => showTab(t.getAttribute('data-tab')); });
    $('btn-stats').onclick = loadStats;
    $('lookup-form').addEventListener('submit', doLookup);
    $('file-online').addEventListener('change', onOnlineFile);
    $('file-codes').addEventListener('change', onCodesFile);
    $('btn-export').onclick = doExport;
    $('btn-logout').onclick = () => { if (confirm('Đăng xuất khỏi máy này?')) logout(''); };

    window.addEventListener('online', () => { setNet(true); sendQueue(); });
    window.addEventListener('offline', () => setNet(false));
    window.addEventListener('resize', renderBanner);
    document.addEventListener('visibilitychange', () => { if (document.hidden) stopCamera(); });
    window.addEventListener('beforeunload', e => { if (S.queue.length) { e.preventDefault(); e.returnValue = ''; } });
    setInterval(() => { if (S.queue.length && navigator.onLine) sendQueue(); }, 20000);

    // Đã đăng nhập trong tab này rồi => vào thẳng
    const savedPin = ssGet(SS_PIN), savedName = lsGet(LS.name, '');
    if (savedPin && savedName) {
      S.user = savedName; S.pin = savedPin;
      api('login', {}).then(r => enterApp(r.classes)).catch(err => logout(err.message));
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
