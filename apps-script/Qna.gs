// ─────────────────────────────────────────────────────────────
//  핏자 쪽지함 (pc_qna) — 기프티콘 Apps Script 프로젝트에 추가하는 파일 (v2)
//  회사 PC 웹페이지(https://eblovekk-blip.github.io/ask/)가 부르는 질문/답변 API.
//  기프티콘 코드(Code.gs)는 그대로 두고, 이 파일만 더하면 동작합니다.
//  · Code.gs 의 handle_() 기본 분기에서 qnaDispatch_ 로 넘겨받습니다.
//  · PIN 확인은 Code.gs 가 먼저 하므로 여기서는 하지 않습니다.
//  · doGet(JSONP/JSON) 과 doPost(JSON 본문) 어느 쪽으로 불러도 됩니다.
//
//  v2 (2026-12-03)
//   · starred(중요 별) · image(첨부 사진) 열 추가 — 기존 6열 시트는 자동으로 확장
//   · qna_star : 중요 표시 켜기/끄기
//   · qnaPrune_: created_at 기준 30일 지난 쪽지 중 별 없는 것만 자동 삭제
//   · qna_add  : 사진만 있어도 등록 가능(image 는 data:image/jpeg;base64,...)
//
//  v3 (2026-12-08)
//   · edited_at(고친 시각) 열 추가 — 기존 8열 시트는 자동으로 확장
//   · qna_update : 쪽지 본문 고치기 (id·created_at·별표·답변·사진은 그대로 둔다)
// ─────────────────────────────────────────────────────────────

var QNA_SHEET = 'pc_qna';
var QNA_HEADERS = ['id', 'status', 'question', 'answer', 'created_at', 'answered_at', 'starred', 'image', 'edited_at'];
var QNA_MAX_TEXT = 45000;   // 시트 한 칸(50,000자) 제한보다 조금 여유
var QNA_MAX_IMAGE = 46000;  // 사진 data URL 도 같은 칸 제한
var QNA_KEEP_DAYS = 30;     // 1달 지나면 자동 삭제 (별 표시한 쪽지는 예외)
var QNA_PRUNE_GAP = 30 * 60 * 1000;   // 자동 삭제는 30분에 한 번만 실제로 돌린다
var QNA_PRUNE_KEY = 'qna_prune_at';

// 시트 탭을 찾고, 없으면 헤더까지 만들어 준다. 예전 6열 시트면 뒤에 열을 덧붙인다.
function qnaSheet_() {
  var ss = SPREADSHEET_ID ? SpreadsheetApp.openById(SPREADSHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('스프레드시트를 찾지 못했습니다. SPREADSHEET_ID 를 설정하세요.');
  var sh = ss.getSheetByName(QNA_SHEET);
  if (!sh) sh = ss.insertSheet(QNA_SHEET);
  if (sh.getLastRow() < 1 || String(sh.getRange(1, 1).getValue() || '').trim() !== 'id') {
    sh.getRange(1, 1, 1, QNA_HEADERS.length).setValues([QNA_HEADERS]);
    try { sh.setFrozenRows(1); } catch (e) {}
    return sh;
  }
  // 헤더 확장: 기존 열 순서는 그대로 두고 빠진 열만 뒤에 붙인다
  var lastCol = Math.max(sh.getLastColumn(), 1);
  var hdr = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (v) { return String(v == null ? '' : v).trim(); });
  var same = hdr.length >= QNA_HEADERS.length;
  if (same) {
    for (var i = 0; i < QNA_HEADERS.length; i++) {
      if (hdr[i] !== QNA_HEADERS[i]) { same = false; break; }
    }
  }
  if (!same) {
    // 기존 6열(id…answered_at)은 이름·순서가 같으므로 그대로 덮어써도 안전하다
    sh.getRange(1, 1, 1, QNA_HEADERS.length).setValues([QNA_HEADERS]);
    try { sh.setFrozenRows(1); } catch (e) {}
  }
  return sh;
}

function qnaCol_(name) {
  var i = QNA_HEADERS.indexOf(name);
  if (i < 0) throw new Error('알 수 없는 열: ' + name);
  return i + 1;
}

function qnaNow_() {
  return Utilities.formatDate(new Date(), 'Asia/Seoul', "yyyy-MM-dd'T'HH:mm:ss'+09:00'");
}

function qnaDate_(v) {
  if (v === null || v === undefined || v === '') return '';
  if (Object.prototype.toString.call(v) === '[object Date]') {
    return Utilities.formatDate(v, 'Asia/Seoul', "yyyy-MM-dd'T'HH:mm:ss'+09:00'");
  }
  return String(v);
}

function qnaTimeMs_(v) {
  if (v === null || v === undefined || v === '') return 0;
  if (Object.prototype.toString.call(v) === '[object Date]') return v.getTime();
  var t = Date.parse(String(v));
  return isNaN(t) ? 0 : t;
}

// 시트의 TRUE/1/'y'/별 같은 값을 참으로 읽는다
function qnaStarred_(v) {
  var s = String(v == null ? '' : v).trim().toLowerCase();
  return s === 'true' || s === '1' || s === 'y' || s === 'yes' || s === '★';
}

function qnaFindRow_(sh, id) {
  var last = sh.getLastRow();
  if (last < 2) return 0;
  var ids = sh.getRange(2, qnaCol_('id'), last - 1, 1).getValues();
  var want = String(id).trim();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]).trim() === want) return i + 2;
  }
  return 0;
}

// 30일 지난 쪽지 중 별 없는 것만 지운다. 30분에 한 번만 실제로 돈다.
function qnaPrune_(sh, force) {
  var props = PropertiesService.getScriptProperties();
  var lastAt = Number(props.getProperty(QNA_PRUNE_KEY) || 0);
  var now = new Date().getTime();
  if (!force && lastAt && (now - lastAt) < QNA_PRUNE_GAP) return 0;
  props.setProperty(QNA_PRUNE_KEY, String(now));

  var last = sh.getLastRow();
  if (last < 2) return 0;
  var vals = sh.getRange(2, 1, last - 1, QNA_HEADERS.length).getValues();
  var cutoff = now - QNA_KEEP_DAYS * 24 * 60 * 60 * 1000;
  var iStar = qnaCol_('starred') - 1;
  var iCreated = qnaCol_('created_at') - 1;
  var doomed = [];
  for (var i = 0; i < vals.length; i++) {
    var id = String(vals[i][0] || '').trim();
    if (!id) continue;
    if (qnaStarred_(vals[i][iStar])) continue;          // 중요 표시는 남긴다
    var t = qnaTimeMs_(vals[i][iCreated]);
    if (t && t < cutoff) doomed.push(i + 2);
  }
  // 아래에서부터 지워야 위 행 번호가 밀리지 않는다
  for (var j = doomed.length - 1; j >= 0; j--) {
    try { sh.deleteRow(doomed[j]); } catch (e) {}
  }
  return doomed.length;
}

// 목록 (최신 글이 위로)
function qnaList_(p) {
  var sh = qnaSheet_();
  var pruned = 0;
  try { pruned = qnaPrune_(sh, false); } catch (e) { pruned = 0; }
  var noImage = String((p && p.noimage) || '') === '1';   // 자동 새로고침은 사진 빼고 가볍게

  var last = sh.getLastRow();
  var items = [];
  var starred = 0;
  if (last >= 2) {
    var values = sh.getRange(2, 1, last - 1, QNA_HEADERS.length).getValues();
    for (var r = 0; r < values.length; r++) {
      var row = values[r];
      var id = String(row[0] || '').trim();
      if (!id) continue;
      var st = String(row[1] || '').trim();
      if (st !== 'done') st = 'pending';
      var star = qnaStarred_(row[qnaCol_('starred') - 1]);
      if (star) starred++;
      var img = String(row[qnaCol_('image') - 1] || '');
      items.push({
        id: id,
        status: st,
        question: String(row[2] || ''),
        answer: String(row[3] || ''),
        created_at: qnaDate_(row[4]),
        answered_at: qnaDate_(row[5]),
        starred: star,
        edited_at: qnaDate_(row[qnaCol_('edited_at') - 1]),
        has_image: !!img,
        image: noImage ? '' : img
      });
    }
  }
  items.reverse();
  var pending = 0;
  for (var k = 0; k < items.length; k++) { if (items[k].status !== 'done') pending++; }
  return { ok: true, items: items, count: items.length, pending: pending, starred: starred, pruned: pruned };
}

// 새 질문 (status = pending). 사진만 있어도 된다.
function qnaAdd_(p) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var q = String(p.question == null ? '' : p.question).replace(/\r\n/g, '\n');
    q = q.replace(/^\s+/, '').replace(/\s+$/, '');
    var img = String(p.image == null ? '' : p.image).trim();
    if (img && img.indexOf('data:image/') !== 0) img = '';
    if (img.length > QNA_MAX_IMAGE) return { ok: false, error: 'IMAGE_TOO_BIG', length: img.length };
    if (!q && !img) return { ok: false, error: 'EMPTY_QUESTION' };
    if (q.length > QNA_MAX_TEXT) return { ok: false, error: 'TOO_LONG', length: q.length };

    var sh = qnaSheet_();
    var id = 'q' + Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyyMMdd-HHmmss') + '-' +
             Math.random().toString(36).slice(2, 6);
    var now = qnaNow_();
    var row = sh.getLastRow() + 1;
    if (row < 2) row = 2;
    var range = sh.getRange(row, 1, 1, QNA_HEADERS.length);
    range.setNumberFormat('@');          // '=' 등으로 시작해도 수식이 아니라 글자로
    var vals = new Array(QNA_HEADERS.length);   // 칸 수(9)와 정확히 맞춰야 setValues 가 된다
    vals[qnaCol_('id') - 1] = id;
    vals[qnaCol_('status') - 1] = 'pending';
    vals[qnaCol_('question') - 1] = q;
    vals[qnaCol_('answer') - 1] = '';
    vals[qnaCol_('created_at') - 1] = now;
    vals[qnaCol_('answered_at') - 1] = '';
    vals[qnaCol_('starred') - 1] = false;
    vals[qnaCol_('image') - 1] = img;
    vals[qnaCol_('edited_at') - 1] = '';
    range.setValues([vals]);
    return { ok: true, id: id, status: 'pending', created_at: now, has_image: !!img };
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}

// 중요(별) 표시 켜기/끄기
function qnaStar_(p) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var id = String(p.id || '').trim();
    if (!id) return { ok: false, error: 'MISSING_ID' };
    var want = qnaStarred_(p.starred);
    var sh = qnaSheet_();
    var row = qnaFindRow_(sh, id);
    if (!row) return { ok: false, error: 'NOT_FOUND', id: id };
    sh.getRange(row, qnaCol_('starred')).setValue(want);
    return { ok: true, id: id, starred: want };
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}

// 답변 달기 (긴 답변도 잘리지 않게 POST 본문으로 받는다)
function qnaAnswer_(p) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var id = String(p.id || '').trim();
    if (!id) return { ok: false, error: 'MISSING_ID' };
    var a = String(p.answer == null ? '' : p.answer).replace(/\r\n/g, '\n');
    if (a.length > QNA_MAX_TEXT) return { ok: false, error: 'TOO_LONG', length: a.length };

    var sh = qnaSheet_();
    var row = qnaFindRow_(sh, id);
    if (!row) return { ok: false, error: 'NOT_FOUND', id: id };

    var filled = a.replace(/\s+$/, '') !== '';
    var now = qnaNow_();
    var cell = sh.getRange(row, qnaCol_('answer'));
    cell.setNumberFormat('@');
    cell.setValue(a);
    sh.getRange(row, qnaCol_('status')).setValue(filled ? 'done' : 'pending');
    sh.getRange(row, qnaCol_('answered_at')).setValue(filled ? now : '');
    return { ok: true, id: id, status: filled ? 'done' : 'pending', answered_at: filled ? now : '' };
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}

// 쪽지 본문 고치기 (v3). id·created_at·별표·답변·사진은 건드리지 않고 question 만 바꾼다.
function qnaUpdate_(p) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var id = String(p.id || '').trim();
    if (!id) return { ok: false, error: 'MISSING_ID' };
    var q = String(p.question == null ? '' : p.question).replace(/\r\n/g, '\n');
    q = q.replace(/^\s+/, '').replace(/\s+$/, '');
    if (!q) return { ok: false, error: 'EMPTY_QUESTION' };
    if (q.length > QNA_MAX_TEXT) return { ok: false, error: 'TOO_LONG', length: q.length };

    var sh = qnaSheet_();
    var row = qnaFindRow_(sh, id);
    if (!row) return { ok: false, error: 'NOT_FOUND', id: id };
    var before = String(sh.getRange(row, qnaCol_('question')).getValue() || '');
    if (before === q) return { ok: true, id: id, edited_at: qnaDate_(sh.getRange(row, qnaCol_('edited_at')).getValue()), unchanged: true };

    var now = qnaNow_();
    var cell = sh.getRange(row, qnaCol_('question'));
    cell.setNumberFormat('@');       // '=' 등으로 시작해도 수식이 아니라 글자로
    cell.setValue(q);
    var stamp = sh.getRange(row, qnaCol_('edited_at'));
    stamp.setNumberFormat('@');
    stamp.setValue(now);
    return { ok: true, id: id, edited_at: now, status: String(sh.getRange(row, qnaCol_('status')).getValue() || '') };
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}

// 한 건 삭제
function qnaDelete_(p) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var id = String(p.id || '').trim();
    if (!id) return { ok: false, error: 'MISSING_ID' };
    var sh = qnaSheet_();
    var row = qnaFindRow_(sh, id);
    if (!row) return { ok: false, error: 'NOT_FOUND', id: id };
    sh.deleteRow(row);
    return { ok: true, id: id };
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}

// Code.gs 의 handle_() 기본 분기에서 부른다. 모르는 action 이면 원래 오류를 돌려준다.
function qnaDispatch_(action, p) {
  switch (action) {
    case 'qna_list':   return qnaList_(p);
    case 'qna_add':    return qnaAdd_(p);
    case 'qna_answer': return qnaAnswer_(p);
    case 'qna_star':   return qnaStar_(p);
    case 'qna_delete': return qnaDelete_(p);
    case 'qna_update': return qnaUpdate_(p);
    default:           return { ok: false, error: 'UNKNOWN_ACTION', message: action };
  }
}

// 첫 설치 확인용 — 편집기에서 한 번 실행하면 pc_qna 탭이 만들어집니다.
function qnaSetup() {
  var r = qnaList_();
  Logger.log('pc_qna 준비 완료 · ' + r.count + '건 (대기 ' + r.pending + ', 중요 ' + r.starred + ')');
  return r;
}

// 자동 삭제만 따로 확인하고 싶을 때 편집기에서 실행
function qnaPruneNow() {
  var sh = qnaSheet_();
  var n = qnaPrune_(sh, true);
  Logger.log('30일 지난 쪽지 ' + n + '건 삭제');
  return n;
}
