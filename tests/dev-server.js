// Server CHẠY THỬ CỤC BỘ: phục vụ thư mục web/ và giả lập Apps Script (chạy chính Code.gs trên Sheet giả).
// Dữ liệu hoàn toàn GIẢ: 2.000 seri, mã vote giả T0001..T0200 (= seri 0001..0200).
// Chạy:  $env:DEV_PIN="mot-ma-thu"; node tests/dev-server.js     rồi mở http://localhost:8766
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { makeEnv } = require('./gas-mock');

const PORT = Number(process.env.PORT || 8766);
const PIN = process.env.DEV_PIN;
if (!PIN) { console.error('Hãy đặt biến môi trường DEV_PIN (PIN thử, KHÔNG dùng PIN thật).'); process.exit(1); }

const WEB = path.join(__dirname, '..', 'web');
const env = makeEnv();
env.Date = Date; // dùng giờ thật khi chạy thử
const ctx = vm.createContext(Object.assign({ console }, env));
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8'), ctx, { filename: 'Code.gs' });
ctx.setup();
ctx._props.PIN = PIN;

const call = body => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(Object.assign({ pin: PIN, user: 'seed' }, body)) } }).content);
const rows = [];
for (let i = 1; i <= 2000; i++) rows.push({ seri: String(i).padStart(4, '0'), trangThai: 'Chưa dùng', lo: i <= 1000 ? 'Đợt 1' : 'Đợt 2', thoiDiem: '', binhChonCho: '' });
Object.assign(rows[4], { trangThai: 'Đã dùng', binhChonCho: 'Nơi Chúa Ngự Đến', thoiDiem: '16:23 29/11/2026' });      // seri 0005 đã vote online
Object.assign(rows[9], { trangThai: 'Đã dùng', binhChonCho: 'FIAT - Ánh Sao Của Lời Xin Vâng', thoiDiem: '13:06 29/11/2026' }); // seri 0010
console.log('Nạp phiếu:', JSON.stringify(call({ action: 'importOnline', rows }).report));
const codes = [];
for (let i = 1; i <= 200; i++) codes.push({ code: 'T' + String(i).padStart(4, '0'), seri: String(i).padStart(4, '0') });
console.log('Nạp mã giả:', call({ action: 'importCodes', rows: codes, source: 'dev' }).report.added);

const DELAY = Number(process.env.DELAY_MS || 300); // mô phỏng độ trễ mạng
let offline = false; // bật/tắt bằng GET /__offline?on=1 để thử mất mạng

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/__offline') {
    offline = url.searchParams.get('on') === '1';
    res.end('offline=' + offline); return;
  }
  if (url.pathname === '/api' && req.method === 'POST') {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => setTimeout(() => {
      if (offline) { req.socket.destroy(); return; }
      const out = ctx.doPost({ postData: { contents: body } }).content;
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(out);
    }, DELAY));
    return;
  }
  if (url.pathname === '/config.js') {
    res.writeHead(200, { 'Content-Type': TYPES['.js'] });
    res.end("window.APP_CONFIG = { API_URL: '/api', EVENT_TITLE: 'CHẠY THỬ CỤC BỘ – dữ liệu giả' };");
    return;
  }
  const file = path.join(WEB, path.normalize(url.pathname === '/' ? '/index.html' : url.pathname));
  if (!file.startsWith(WEB) || !fs.existsSync(file)) { res.writeHead(404); res.end('Not found'); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}).listen(PORT, '127.0.0.1', () => console.log('Chạy thử tại http://localhost:' + PORT + '  (mã giả: T0001..T0200)'));
