// Giả lập tối thiểu các dịch vụ Google Apps Script để chạy Code.gs bằng Node (chỉ dùng để kiểm thử).
'use strict';

class Range {
  constructor(sheet, r, c, nr, nc) { Object.assign(this, { sheet, r, c, nr, nc }); }
  getValues() {
    const out = [];
    for (let i = 0; i < this.nr; i++) {
      const row = [];
      for (let j = 0; j < this.nc; j++) {
        const rr = this.sheet.cells[this.r - 1 + i];
        row.push(rr && rr[this.c - 1 + j] !== undefined ? rr[this.c - 1 + j] : '');
      }
      out.push(row);
    }
    return out;
  }
  setValues(v) {
    if (v.length !== this.nr || v.some(r => r.length !== this.nc)) throw new Error('setValues: sai kích thước');
    if (this.r + this.nr - 1 > this.sheet.maxRows) throw new Error('Range ngoài kích thước sheet');
    for (let i = 0; i < this.nr; i++) {
      const idx = this.r - 1 + i;
      while (this.sheet.cells.length <= idx) this.sheet.cells.push([]);
      for (let j = 0; j < this.nc; j++) this.sheet.cells[idx][this.c - 1 + j] = v[i][j];
    }
    this.sheet.writes++;
    return this;
  }
  setNumberFormat() { return this; }
  getSheet() { return this.sheet; }
}

class Sheet {
  constructor(name) { this.name = name; this.cells = []; this.maxRows = 1000; this.writes = 0; }
  getName() { return this.name; }
  getRange(r, c, nr = 1, nc = 1) {
    if (r < 1 || c < 1 || nr < 1 || nc < 1) throw new Error(`getRange không hợp lệ ${r},${c},${nr},${nc}`);
    return new Range(this, r, c, nr, nc);
  }
  getLastRow() {
    for (let i = this.cells.length - 1; i >= 0; i--) if ((this.cells[i] || []).some(v => v !== '' && v != null)) return i + 1;
    return 0;
  }
  getLastColumn() {
    let m = 0;
    this.cells.forEach(r => { for (let j = r.length - 1; j >= 0; j--) if (r[j] !== '' && r[j] != null) { m = Math.max(m, j + 1); break; } });
    return m;
  }
  getMaxRows() { return this.maxRows; }
  getMaxColumns() { return 26; }
  insertRowsAfter(_after, n) { this.maxRows += n; }
  setFrozenRows() {}
}

function makeEnv() {
  const sheets = {};
  const ss = {
    getName: () => 'Sheet giả lập',
    getSheetByName: n => sheets[n] || null,
    insertSheet: n => (sheets[n] = new Sheet(n)),
    sheets
  };
  const props = {};
  const cache = new Map();
  let locked = false;
  let clock = new Date('2026-12-27T08:00:00+07:00').getTime();
  const env = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ss, flush() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
    CacheService: {
      getScriptCache: () => ({
        get: k => (cache.has(k) ? cache.get(k) : null),
        put: (k, v) => { if (String(v).length > 100000) throw new Error('cache value quá 100KB'); cache.set(k, String(v)); },
        putAll: o => Object.keys(o).forEach(k => { if (String(o[k]).length > 100000) throw new Error('cache value quá 100KB'); cache.set(k, String(o[k])); }),
        getAll: ks => { const o = {}; ks.forEach(k => { if (cache.has(k)) o[k] = cache.get(k); }); return o; },
        remove: k => cache.delete(k),
        removeAll: ks => ks.forEach(k => cache.delete(k))
      })
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => { if (locked) return false; locked = true; return true; },
        releaseLock: () => { locked = false; }
      })
    },
    Utilities: {
      formatDate: (d, tz, fmt) => {
        // Đổi sang giờ Việt Nam (UTC+7) bất kể máy chạy test
        const t = new Date(d.getTime() + 7 * 3600 * 1000);
        const p = n => String(n).padStart(2, '0');
        return fmt.replace('HH', p(t.getUTCHours())).replace('mm', p(t.getUTCMinutes()))
          .replace('dd', p(t.getUTCDate())).replace('MM', p(t.getUTCMonth() + 1)).replace('yyyy', t.getUTCFullYear());
      }
    },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: s => ({ content: s, setMimeType() { return this; } })
    },
    Logger: { log() {} },
    Date: class extends Date { constructor(...a) { if (a.length) super(...a); else { super(clock); clock += 60000; } } },
    _ss: ss, _props: props, _cache: cache,
    _setLocked: v => { locked = v; }
  };
  return env;
}

module.exports = { makeEnv };
