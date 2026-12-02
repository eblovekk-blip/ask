// ── 핏자 쪽지함(ask) 연결부 — 2026-12-02 추가 ─────────────────────────────
// 기프티콘 기능(아래 handle_ 원본)은 그대로 두고, 'qna_' 로 시작하는 요청만
// 같은 프로젝트의 Qna.gs(qnaDispatch_) 로 넘깁니다. PIN 검사는 원본과 똑같이 합니다.
var __giftHandle_ = handle_;
handle_ = function (e, method) {
  var p, action;
  try {
    p = readParams_(e);
    action = String(p.action || '');
  } catch (err) {
    p = null;
    action = '';
  }
  if (!p || action.indexOf('qna_') !== 0 || typeof qnaDispatch_ !== 'function') {
    return __giftHandle_(e, method);
  }
  var cb = String(p.callback || '').replace(/[^\w$.]/g, '');
  var out;
  try {
    if (String(p.pin || '') !== getPin_()) out = { ok: false, error: 'INVALID_PIN' };
    else out = qnaDispatch_(action, p);
  } catch (e2) {
    out = { ok: false, error: 'SERVER_ERROR', message: String((e2 && e2.message) || e2) };
  }
  return reply_(out, cb);
};
// ─────────────────────────────────────────────────────────────────────────
