# 백엔드 (구글 Apps Script)

쪽지함은 기프티콘 웹앱과 **같은 Apps Script 프로젝트**를 씁니다.
(스프레드시트 「가족 공용 기프티콘 보관함」 · 프로젝트 ID `14oosh5xWjHgw1RV8RO1dDtiIy1DTuKjEQ8d96Y4gxr6HlujlBqUo8ofN`)

## 구조

- `../Qna.gs` → 프로젝트에 **새 스크립트 파일 `Qna.gs`** 로 추가. `pc_qna` 탭을 자동으로 만들고
  `qna_list` · `qna_add` · `qna_answer` · `qna_star` · `qna_delete` 를 처리합니다.
  `created_at` 기준 **30일 지난 쪽지 중 `starred` 가 아닌 것**은 `qna_list` 때 자동 삭제됩니다(30분에 한 번).
- `Code-prefix.js` → 기존 `Code.gs` **맨 앞**에 붙입니다. 기프티콘 코드는 그대로 두고
  `qna_` 로 시작하는 요청만 `Qna.gs` 로 넘깁니다(PIN 검사는 기존 handle_ 와 동일).

## 고친 뒤

1. 두 파일을 프로젝트에 붙여넣고 저장(Ctrl+S)
2. 배포 → 배포 관리 → 수정 → 버전 `새 버전` → 배포  (URL 은 그대로)

## API

| action | 방식 | 파라미터 |
| --- | --- | --- |
| `qna_list` | GET/POST | `pin` |
| `qna_add` | POST 권장(사진·긴 글) | `pin`, `question`(사진만이면 빈 값 가능), `image`(data:image/jpeg;base64,… ≤46,000자) |
| `qna_answer` | POST | `pin`, `id`, `answer` |
| `qna_star` | GET/POST | `pin`, `id`, `starred`(`1`/`0`) |
| `qna_delete` | POST | `pin`, `id` |

`pc_qna` 열: `id | status | question | answer | created_at | answered_at | starred | image` (`status`: `pending` / `done`).
예전 6열 시트는 처음 호출할 때 `Qna.gs` 가 뒤에 두 열을 자동으로 붙입니다.

편집기에서 `qnaSetup()` 을 실행하면 현황이 로그에 찍히고, `qnaPruneNow()` 는 30일 자동 삭제를 즉시 한 번 돌립니다.
