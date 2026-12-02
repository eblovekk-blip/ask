// ─────────────────────────────────────────────────────────────
//  핏자 쪽지함 (pc_qna) — 기프티콘 Apps Script 프로젝트에 추가하는 파일 (v1)
//  회사 PC 웹페이지(https://eblovekk-blip.github.io/ask/)가 부르는 질문/답변 API.
//  기프티콘 코드(Code.gs)는 그대로 두고, 이 파일만 더하면 동작합니다.
//  · Code.gs 의 handle_() 기본 분기에서 qnaDispatch_ 로 넘겨받습니다.
//  · PIN 확인은 Code.gs 가 먼저 하므로 여기서는 하지 않습니다.
//  · doGet(JSONP/JSON) 과 doPost(JSON 본문) 어느 쪽으로 불러도 됩니다.
// ─────────────────────────────────────────────────────────────

var QNA_SHEET = 'pc_qna';
var QNA_HEADERS = ['id', 'status', 'question', 'answer', 'created_at', 'answered_at'];
var QNA_MAX_TEXT = 45000;   // 시트 한 칸(50,000자) 제한보다 조금 여유

// 시트 탭을 찾고, 없으면 헤더까지 만들어 준다
function qnaSheet_() {
  var ss = SPREADSHEET_ID ? SpreadsheetApp.openById(SPREADSHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('스프레드시트를 찾지 못했습니다. SPREADSHEET_ID 를 설정하세요.');
  var sh = ss.getSheetByName(QNA_SHEET);
  if (!sh) sh = ss.insertSheet(QNA_SHEET);
  var need = false;
  if (sh.getLastRow() < 1) {
    need = true;
  } else if (String(sh.getRange(1, 1).getValue() || '').trim() !== 'id') {
    need = true;
  }
  if (need) {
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

// 목록 (최신 글이 위로)
function qnaList_() {
  var sh = qnaSheet_();
  var last = sh.getLastRow();
  var items = [];
  if (last >= 2) {
    var values = sh.getRange(2, 1, last - 1, QNA_HEADERS.length).getValues();
    for (var r = 0; r < values.length; r++) {
      var row = values[r];
      var id = String(row[0] || '').trim();
      if (!id) continue;
      var st = String(row[1] || '').trim();
      if (st !== 'done') st = 'pending';
      items.push({
        id: id,
        status: st,
        question: String(row[2] || ''),
        answer: String(row[3] || ''),
        created_at: qnaDate_(row[4]),
        answered_at: qnaDate_(row[5])
      });
    }
  }
  items.reverse();
  var pending = 0;
  for (var k = 0; k < items.length; k++) { if (items[k].status !== 'done') pending++; }
  return { ok: true, items: items, count: items.length, pending: pending };
}

// 새 질문 (status = pending)
function qnaAdd_(p) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var q = String(p.question == null ? '' : p.question).replace(/\r\n/g, '\n');
    q = q.replace(/^\s+/, '').replace(/\s+$/, '');
    if (!q) return { ok: false, error: 'EMPTY_QUESTION' };
    if (q.length > QNA_MAX_TEXT) return { ok: false, error: 'TOO_LONG', length: q.length };

    var sh = qnaSheet_();
    var id = 'q' + Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyyMMdd-HHmmss') + '-' +
             Math.random().toString(36).slice(2, 6);
    var now = qnaNow_();
    var row = sh.getLastRow() + 1;
    if (row < 2) row = 2;
    var range = sh.getRange(row, 1, 1, QNA_HEADERS.length);
    range.setNumberFormat('@');          // '=' 등으로 시작해도 수식이 아니라 글자로
    range.setValues([[id, 'pending', q, '', now, '']]);
    return { ok: true, id: id, status: 'pending', created_at: now };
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
    case 'qna_list':   return qnaList_();
    case 'qna_add':    return qnaAdd_(p);
    case 'qna_answer': return qnaAnswer_(p);
    case 'qna_delete': return qnaDelete_(p);
    default:           return { ok: false, error: 'UNKNOWN_ACTION', message: action };
  }
}

// 첫 설치 확인용 — 편집기에서 한 번 실행하면 pc_qna 탭이 만들어집니다.
function qnaSetup() {
  var r = qnaList_();
  Logger.log('pc_qna 준비 완료 · ' + r.count + '건 (대기 ' + r.pending + ')');
  return r;
}
