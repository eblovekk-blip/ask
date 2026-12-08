# 백엔드 (구글 Apps Script)

쪽지함은 기프티콘 웹앱과 **같은 Apps Script 프로젝트**를 씁니다.
(스프레드시트 「가족 공용 기프티콘 보관함」 · 프로젝트 ID `14oosh5xWjHgw1RV8RO1dDtiIy1DTuKjEQ8d96Y4gxr6HlujlBqUo8ofN`)

## 구조

- `Qna.gs` → 프로젝트에 **새 스크립트 파일 `Qna.gs`** 로 추가. `pc_qna` 탭을 자동으로 만들고
  `qna_list` · `qna_add` · `qna_answer` · `qna_star` · `qna_delete` · `qna_update` 를 처리합니다.
  `created_at` 기준 **30일 지난 쪽지 중 `starred` 가 아닌 것**은 `qna_list` 때 자동 삭제됩니다(30분에 한 번).
  재질문(`parent_id`)이 붙은 스레드는 **통째로** 지우고, 스레드 안에서 가장 새 글도 30일이 지났을 때만 지웁니다.
- `Code-prefix.js` → 기존 `Code.gs` **맨 앞**에 붙입니다. 기프티콘 코드는 그대로 두고
  `qna_` 로 시작하는 요청만 `Qna.gs` 로 넘깁니다(PIN 검사는 기존 handle_ 와 동일).

## 고친 뒤

1. 두 파일을 프로젝트에 붙여넣고 저장(Ctrl+S)
2. 배포 → 배포 관리 → 수정 → 버전 `새 버전` → 배포  (URL 은 그대로)

## API

| action | 방식 | 파라미터 |
| --- | --- | --- |
| `qna_list` | GET/POST | `pin`, (`noimage=1`) |
| `qna_add` | POST 권장(사진·긴 글) | `pin`, `question`(사진만이면 빈 값 가능), `image`(data:image/jpeg;base64,… ≤46,000자), `parent_id`(재질문이면 부모 id) |
| `qna_answer` | POST | `pin`, `id`, `answer` |
| `qna_star` | GET/POST | `pin`, `id`, `starred`(`1`/`0`) |
| `qna_delete` | POST | `pin`, `id`, (`cascade=1` 이면 그 쪽지를 부모로 단 재질문까지) |
| `qna_update` | GET/POST | `pin`, `id`, `question`(새 본문) |

`pc_qna` 열: `id | status | question | answer | created_at | answered_at | starred | image | edited_at | parent_id` (`status`: `pending` / `done`).
예전 6·8·9열 시트는 처음 호출할 때 `Qna.gs` 가 뒤에 빠진 열만 자동으로 붙입니다(기존 열 순서·데이터 유지).
헤더 이름이 중간에서 어긋나면 덮어쓰지 않고 오류로 멈춥니다(열 밀림 방지).
`edited_at` 은 `qna_update` 로 본문을 고친 시각, `parent_id` 는 재질문이 가리키는 원래 쪽지 id 입니다(둘 다 없으면 빈 값).

### `qna_update` (2026-12-08, v3)

- `question` 만 바꿉니다. `id`·`created_at`·`status`·`answer`·`answered_at`·`starred`·`image` 는 그대로라서
  답이 달린 쪽지·별표한 쪽지·사진 붙은 쪽지를 고쳐도 그대로 남습니다.
- 그래서 **id 가 바뀌지 않습니다** — 공동 보관함 메모의 `from` 링크(원래 쪽지 id)도 끊기지 않습니다.
- 앞뒤 공백은 지우고(`qna_add` 와 같음), 빈 본문은 `EMPTY_QUESTION`, 없는 id 는 `NOT_FOUND`,
  4만 5천 자 초과는 `TOO_LONG` 입니다. 내용이 그대로면 `{"ok":true, "unchanged":true}` 로 시각을 바꾸지 않습니다.
- 응답: `{ ok, id, edited_at, status }`
- `[[REMI1]]`·`[[TALK1]]`·`[[BOX1]]` 같은 표식이 붙은 글은 **첫 줄(표식+머리말)을 그대로 두고 본문만** 바꿔서 보내야 합니다
  (PC 쪽지함·미니앱이 그렇게 합니다).

### 재질문 `parent_id` (2026-12-08, v4 — 배포 버전 9)

- 재질문은 **부모 id 를 단 새 쪽지 한 건**입니다. 화면이 `parent_id` 로 묶어 원래 카드 안에 그립니다.
- `qna_add` 에 `parent_id` 를 주면 부모를 확인합니다:
  없으면 `PARENT_NOT_FOUND`, 부모가 `[[TALK1]]`/`[[BOX1]]` 글이면 `BAD_PARENT`.
- `qna_list` 각 항목에 `parent_id` 가 함께 옵니다.
- `qna_delete` 에 `cascade=1` 을 주면 그 쪽지를 부모로 단 재질문까지 지웁니다(응답 `deleted` = 지운 행 수).
  부모만 지우면 재질문은 목록에서 혼자 카드로 보입니다(데이터는 그대로).
- 자동 삭제는 스레드 단위입니다: 스레드 안에 `starred` 가 하나라도 있으면 남기고,
  **가장 새 글도 30일이 지났을 때만** 지웁니다(오래된 쪽지에 새 재질문이 붙으면 대화가 산다).

편집기에서 `qnaSetup()` 을 실행하면 현황이 로그에 찍히고, `qnaPruneNow()` 는 30일 자동 삭제를 즉시 한 번 돌립니다.
