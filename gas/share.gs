/**
 * 日当たりシミュレーター：お客様用の短いURLの保存（スプレッドシートに付けたプログラム）
 * 「保存」シートに、番号・プラン・画面の内容（圧縮した文字列）を1行ずつ保存する。
 * 読むのは番号を知っている人だけ、保存するのは合言葉を知っている当社だけ。
 * @OnlyCurrentDoc
 */
const SHEET = '保存', HEAD = ['番号', '停止', 'プラン名', 'お客様No', '作成', '更新', 'プランの記号（変更しない）', '内容（変更しない）'];
const CELL = 45000, MAX = 450000; // 1つのセルは50,000文字までなので分けて入れる

/** 最初に1回だけ実行する：シートと合言葉を作る */
function setup() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(SHEET);
  if (!sh) {
    sh = ss.insertSheet(SHEET, 0);
    sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).setNumberFormat('@');
    sh.getRange(1, 1, 1, HEAD.length).setValues([HEAD]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  const p = PropertiesService.getScriptProperties();
  if (!p.getProperty('KEY')) p.setProperty('KEY', Utilities.getUuid().replace(/-/g, ''));
  let st = ss.getSheetByName('設定');
  if (!st) st = ss.insertSheet('設定');
  st.getRange('A1:B3').setNumberFormat('@').setValues([
    ['保存用の合言葉', p.getProperty('KEY')],
    ['使い方', 'シミュレーターの「8 お客様用・保存」にある「保存用の合言葉」に貼り付けます（パソコンごとに最初の1回だけ）。社外の人には教えないでください。'],
    ['見せるのをやめるとき', '「保存」シートの「停止」の列に 1 と入れると、そのURLは開けなくなります（消すと元に戻ります）。'],
  ]);
  st.setColumnWidth(1, 170).setColumnWidth(2, 620);
}

const out = (o) => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
const okId = (s) => typeof s === 'string' && /^[A-Za-z0-9]{8}$/.test(s);

function findRow(sh, col, test) {
  const n = sh.getLastRow() - 1; if (n < 1) return 0;
  const v = sh.getRange(2, 1, n, HEAD.length - 1).getDisplayValues();
  for (let i = 0; i < n; i++) if (test(v[i])) return i + 2;
  return 0;
}

/** お客様の画面から：?s=番号 → { ok, v } */
function doGet(e) {
  try {
    const id = e && e.parameter && e.parameter.s;
    if (!okId(id)) return out({ ok: false, why: 'none' });
    const sh = SpreadsheetApp.getActive().getSheetByName(SHEET), r = findRow(sh, 1, (q) => q[0] === id);
    if (!r) return out({ ok: false, why: 'none' });
    if (sh.getRange(r, 2).getDisplayValue().trim()) return out({ ok: false, why: 'stop' });
    const w = sh.getLastColumn() - HEAD.length + 1;
    return out({ ok: true, v: sh.getRange(r, HEAD.length, 1, w).getDisplayValues()[0].join('') });
  } catch (err) { return out({ ok: false, why: 'error' }); }
}

/** 当社の画面から：{ k 合言葉, v 内容, pid プランの記号, n プラン名, cu お客様No, fresh 新しい番号にする } → { ok, id, upd } */
function doPost(e) {
  let q; try { q = JSON.parse(e.postData.contents); } catch (err) { return out({ ok: false, why: 'bad' }); }
  const key = PropertiesService.getScriptProperties().getProperty('KEY');
  if (!key || !q || q.k !== key) return out({ ok: false, why: 'key' });
  if (typeof q.v !== 'string' || q.v.length > MAX || !/^[A-Za-z0-9_-]+$/.test(q.v)) return out({ ok: false, why: 'bad' });
  const txt = (s, n) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f<>]/g, '').slice(0, n) : '');
  const pid = txt(q.pid, 80), name = txt(q.n, 80), cu = /^C\d{1,5}$/.test(q.cu || '') ? q.cu : '';
  const lock = LockService.getScriptLock();
  try { lock.waitLock(20000); } catch (err) { return out({ ok: false, why: 'busy' }); }
  try {
    const sh = SpreadsheetApp.getActive().getSheetByName(SHEET), now = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm');
    // 同じプラン・同じお客様Noなら、いちばん新しい行を同じ番号のまま書き直す
    let r = 0; if (!q.fresh && pid) { const n = sh.getLastRow() - 1; if (n > 0) { const v = sh.getRange(2, 1, n, 7).getDisplayValues(); for (let i = n - 1; i >= 0; i--) if (v[i][6] === pid && v[i][3] === cu && !v[i][1].trim()) { r = i + 2; break; } } }
    const upd = !!r; let id, made = now;
    if (r) { id = sh.getRange(r, 1).getDisplayValue(); made = sh.getRange(r, 5).getDisplayValue(); } else {
      const A = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
      do { const h = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid()); id = h.slice(0, 8).map((b) => A[(b + 256) % 256 % A.length]).join(''); } while (findRow(sh, 1, (x) => x[0] === id));
      r = sh.getLastRow() + 1; if (r > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), 100);
    }
    const parts = []; for (let i = 0; i < q.v.length; i += CELL) parts.push(q.v.slice(i, i + CELL));
    const need = HEAD.length - 1 + parts.length; if (need > sh.getMaxColumns()) sh.insertColumnsAfter(sh.getMaxColumns(), need - sh.getMaxColumns());
    const row = [id, '', name, cu, made, now, pid].concat(parts); while (row.length < sh.getMaxColumns()) row.push('');
    sh.getRange(r, 1, 1, row.length).setNumberFormat('@').setValues([row]);
    return out({ ok: true, id: id, upd: upd });
  } catch (err) { return out({ ok: false, why: 'error' }); } finally { lock.releaseLock(); }
}
