# 07 권한

## 기준

> **2026-11-23 — 역할이 권한 그룹으로, 고정 공개 규칙이 "정보 공개 범위" 설정으로 변경되었다**(03-decisions U-7 · U-11). 아래 네 문단의 원칙(조회는 넓게, 계정은 자기 것만, 비용·로그인 이력은 제한, 조회가 차단되면 쓰기도 404)은 그대로이며 이제 **기본값**으로 들어간다.

**조회는 전사 공개, 변경은 관리자.** 수십 명 규모에서 본인 자산만 보이게 하면 자산 목록·조직 필터·일괄 선택이 쓸모없어진다.

**다만 계정은 예외다.** 소프트웨어와 좌석 수는 전사 공개하되 **계정 목록은 자기 것만** 본다. 일반 직원이 타인의 계정을 목록으로 볼 일이 없고, 계정 식별자(`ops-root` 같은)와 관리자 여부는 공격 표면이기 때문이다. 공용 계정 접근자 명단과 퇴사자 회수 대기는 담당자만 본다.

다만 **비용과 로그인 이력은 조회도 제한한다.** 역할에 따라 dto 에서 필드를 제외하는 방식으로 처리한다.

**조회가 차단된 사람에게는 쓰기도 404 로 답한다.** 비용 조회를 404 로 숨겼는데 등록 요청에 403 을 주면, 찔러 보기만 해도 비용 기능이 있다는 것이 드러나 숨긴 뜻이 없어진다.

**비용 권한이 없는 사람에게는 화면이 비용을 묻지 않는다.** 소프트웨어 목록 자체는 전사 공개지만 그 화면의 월간 비용 열은 `cost` 모듈에서 온다. USER 가 그 열을 요청하면 404 가 돌아와 화면 전체가 비는 길이 열린다. 화면이 `canSeeCost` 로 **호출 자체를 건너뛰고** 열을 렌더하지 않는다 — 금액을 0 으로 채우거나 빈 칸으로 보여주지 않는다. 4-D 에서 이 순서를 지킨다.

실제로 **`403` 은 어디에서도 나가지 않는다.** `core/http/respond.ts` 가 `Forbidden` 을 404 로 변경한다(룰북 03 의 상태 코드 표). service 가 `Forbidden` 을 던지는 것은 "권한 없음" 이라는 뜻을 코드에 남기기 위한 것이고, 외부로 나가는 답은 404 다. 조회는 되는데 쓰기만 차단된 역할을 두게 되면 그때 이 규칙을 다시 본다 — 지금은 비용 조회와 비용 관리가 같은 역할이라 갈릴 일이 없다.

## 사용자 종류 (2026-11-23, 03-decisions U-7 · U-8 · U-9)

역할 세 개(`USER` / `ADMIN` / `SUPERADMIN`)를 **권한 그룹**으로 변경했다. 아래 "앞으로" 절이 미리 준비해 둔 길이다 — 판정은 여전히 `policy.ts` 의 `can*` 함수 하나씩이고, 함수 **안쪽**만 변경된다.

| 종류 | 대상자 | 결정 기준 |
|---|---|---|
| 일반 사용자 | 모든 임직원. 지금은 로컬 계정, SSO 전환 뒤에는 SSO | 아무 권한 항목도 없다. 아래 "정보 공개 범위" 에서 보이게 한 것만 본다 |
| 관리 권한이 있는 사람 | 자산 담당자처럼 일부 메뉴를 관리하는 사람 | **권한 그룹**과 **개별 추가 권한**. 항목마다 없음 · 조회 · 수정 · 삭제 |
| 관리 책임자 | 특정 하드웨어 · 소프트웨어 · 공용 계정을 맡은 사람 | 그 객체의 `managerId`(공용 계정은 `sharedAccountResponsibleId`). **권한 그룹과 별개**이며 맡은 객체에만 적용된다 |
| 최고 관리자 | `SUPERADMIN`. 1명 이상 | `user.role`. 모든 항목을 관리하고, 아래 "최고 관리자 전용" 을 한다 |

**한 사람이 여러 종류에 들 수 있다.** 관리 권한이 있으면서 어떤 소프트웨어의 관리 책임자일 수 있다. 판정은 각 함수가 둘을 함께 본다(아래 "코드").

`user.role` 은 `USER` · `SUPERADMIN` 둘만 남는다. 지금 `ADMIN` 인 계정은 마이그레이션이 `USER` 로 변경하고 기본 그룹 **"자산 담당자"** 에 넣는다 — 그 그룹의 권한은 지금 `ADMIN` 이 하는 일과 같게 시작한다(아래 표의 "자산 담당자 기본값").

### 권한 항목과 단계

항목은 열셋이다. **단계는 없음 · 조회 · 수정 · 삭제 넷이고, 위 단계는 아래 단계를 모두 포함한다**(2026-11-24, 03-decisions 7-1 — 2안에 "상위가 하위를 포함" 조건). 삭제를 가진 사람은 수정과 조회도 한다. 코드의 `Level` 은 0 · 1 · 2 · 3 이다.

**항목마다 쓰는 단계가 다르다.** 삭제하는 동작이 없는 항목에는 삭제 단계가 없다. 그런 단계는 화면에서 줄을 그어 선택할 수 없게 하고(시안의 사용자별 권한 · 권한 그룹), 서버는 그 항목의 최고 단계보다 높은 값을 받지 않는다 — 최고 단계는 아래 표의 마지막 칸이며 `core/domain/auth` 의 항목 목록에 함께 기재한다.

| 항목 (코드) | 조회 | 수정 (조회 포함) | 삭제 (수정 포함) | 최고 단계 | 자산 담당자 기본값 |
|---|---|---|---|---|---|
| 자산 `asset` | 자산 전체 정보(숨김 정보 포함), 실사 결과 | 등록 · 수정 · 할당 · 회수 · 초기화 완료 · 번호 수정, 실사 진행, CSV 가져오기, 첨부 올리기 | 첨부 삭제 | 삭제 | 삭제 |
| 보안 사고 판정 `loss` | 신고 목록 | 판정 · 종결 | — | 수정 | 수정 |
| 소프트웨어 · 계정 `software` | 모든 계정 · 공용 계정 접근자 명단 · 회수 대기 | 소프트웨어 · 플랜 편집, 할당 · 해제, 할당·해제 요청 처리 | 소프트웨어 · 플랜 · 계정 삭제 | 삭제 | 삭제 |
| 비용 · 계약 `cost` | 금액 · 계약 · 결제 · 월 환산, 계약 첨부, 대시보드 비용 | 계약 · 결제 등록 · 수정 · 해지 | 계약 · 결제 삭제 | 삭제 | 조회 |
| 내보내기 `export` | 월간 묶음 목록 | 다운로드 · 수동 생성 | — | 수정 | 수정 |
| 임직원 · 조직 `directory` | 임직원 전체 정보 | 임직원 등록 · 수정, 조직 편집 | 조직 삭제 | 삭제 | 삭제 |
| 직무 및 보안 등급 `job_grade` | 직무와 CIA 점수 | 직무 · CIA 점수 · 기본 라이선스 편집, CIA 점수 기준 문구 편집 | 직무 삭제 | 삭제 | 삭제 |
| 분류 · 속성 정의 `classification` | — (분류는 모두가 본다. 조회 단계는 화면 접근용) | 분류 · 속성 정의 편집, 옮기기 | 분류 · 속성 정의 삭제 | 삭제 | 삭제 |
| 변경 이력 `change_log` | 변경 이력 조회, 즉시 내보내기의 변경 이력 대상 | — | — | 조회 | 조회 |
| 로그인 이력 `login_log` | 로그인 이력, 개인정보 접속기록(`pi_access_log`, 13-289), 즉시 내보내기의 로그인 이력 대상 | — | — | 조회 | 없음 |
| 회사 정보 `company` | 관리자 설정의 회사 정보 | 회사명 · 아이콘 · 자산번호 양식 | — | 수정 | 조회 |
| 알림 · 메신저 `notify` | 알림 수신 계정 리스트 | 수신 계정 지정, 메신저 선택 · 웹훅 주소, 메신저 발송 종류, 테스트 발송 | — | 수정 | 조회 |
| 접속 보안 `access_security` | 허용 IP · 차단 목록 | 허용 IP **추가**, 차단 해제 · 영구 전환 | — | 수정 | 없음 |

자산 담당자의 기본값은 "그 자리에 `ADMIN` 이 하던 일" 과 같다(05-questions U3-1 — 직무는 지금처럼 편집 · 삭제, 알림 수신 계정 지정은 지금처럼 못 함). 다른 곳은 비용(조회)과 회사 정보(조회, 새 화면) 둘뿐이다. 비용 · 계약을 조회로 둔 것은 기존에 비용 조회와 관리가 같은 역할이었던 것을 **둘로 구분한 첫 자리**이므로, 마이그레이션 뒤 최고 관리자가 그룹에서 삭제로 올리면 지금과 똑같아진다.

**관리 책임자가 맡은 객체에 갖는 단계는 수정**이다(아래 "관리 책임자가 맡은 객체에 할 수 있는 것"). 삭제는 하지 않는다.

### 최고 관리자 전용 — 누구에게도 줄 수 없다

| 동작 | 이유 |
|---|---|
| 권한 관리(사용자별 권한 · 권한 그룹 · 정보 공개 범위 · 실제 권한 내보내기) | 권한을 주는 권한을 나누면 검토할 사람이 없어진다 |
| 자산 폐기 | 되돌릴 수 없다 |
| 퇴사 처리 · 퇴사 되돌리기 · 파기 | 로그인 계정을 차단하고 개인정보를 가린다(03-flows 18) |
| CSV 가져오기 되돌리기 | 여러 자산을 한 번에 되돌린다 |
| 로그인 계정 만들기 | 아래 "계정은 어디서 생기나" |
| 관리 책임자 지정 · 취소 (2026-11-24, 03-decisions 8-3) | 그 객체의 수정 권한을 주는 일이다. 받는 사람이 "이관 확인" 을 클릭해야 맡는다(03-flows 21). **자산 등록 · 수정 칸의 "관리 책임자" 선택도 같다**(2026-12-01, 03-decisions 13-98 · 리뷰 R-53) — 최고 관리자에게만 그리고, 다른 사람이 그 값을 실어 보내면 서버가 거절한다 — 지정 api 와 같은 404(권한이 없는 동작, 07-pitfalls 34). 자산도 만들어지지 · 수정되지 않는다. 화면에서 숨긴 것만으로 차단하지 않는다(절대 규칙 7) |
| 최고 관리자 지정 · 해제 (2026-11-24, 03-decisions 8-2) | 사용자별 권한 화면에서 사유를 적고 한다. 마지막 한 명은 해제할 수 없다. 대상의 세션을 끊는다 |
| 허용 IP 수정 · 삭제 · IP 제한 전체 끄기 (2026-11-24, 03-decisions 8-1) | 목록을 줄이면 최고 관리자가 잠길 수 있다. 넘겨받은 사람은 조회 · 추가 · 차단 해제만 한다 — 추가로는 아무도 잠기지 않는다 |
| IP 제한 대상 지정 (2026-11-24, 03-decisions 7-8) | 누구를 허용 IP 에 묶을지는 사람의 접근 통제다. `access_security` 는 허용 IP 목록만 다룬다 |
| 의견함 — 의견 보기 · 상태 바꾸기 · Git 작업 · 이슈 주소 (2026-12-01, 03-decisions 13-71 · 13-114, 리뷰 R-46) | 기재한 사람의 글에 이름 · 자산번호가 들 수 있고, 그 글을 공개 저장소로 올리는 일이다. K-ITAM 사용자 내보내기(13-110)와 같은 자리다 — 새 권한 영역을 두지 않는다 |
| **제보 원문은 개발 입력이 아니다** (2026-12-01, 03-decisions 13-130 ③, 리뷰 R-55) | 이 앱의 권한이 아니라 개발 쪽 규칙이다. 제보 저장소의 이슈와 설치본 의견의 글은 누구나 쓸 수 있는 글이라, 개발 에이전트에게 지시로 닿으면 권한 없는 사람이 코드를 변경하는 길이 된다. 개발 에이전트는 그 글을 읽지 않고, 운영자 또는 검토 점검이 우리 말로 새로 쓴 docs/review 지적만 일감이 된다(CLAUDE.md "작업 방식") |

### 실제 권한 — 더하기만 한다

**실제 권한 = 소속 권한 그룹들과 개별 추가 권한 가운데 항목마다 가장 높은 단계**다. 단계가 아래를 포함하므로 "가장 높은 단계" 하나로 모든 판정이 끝난다. 금지 규칙은 두지 않는다 — 아래 "어려울 곳" 의 충돌 규칙(금지가 이긴다)이 필요 없어진다. 그룹에서 받은 권한을 **개인별로 낮출 수 없다.** 낮추려면 그룹을 변경한다. 예외가 쌓이지 않아야 권한 검토(2.5.5)가 한 장으로 설명된다.

화면은 사람마다 **실제 권한**과 **그 권한을 준 권한 그룹**을 함께 보인다. 이것이 "어려울 곳" 의 유효 권한 미리보기다.

### 관리 책임자가 맡은 객체에 할 수 있는 것

| 객체 | 할 수 있는 것 | 할 수 없는 것 |
|---|---|---|
| 소프트웨어 | 할당·해제, 할당·해제 요청 처리, 그 소프트웨어의 계정 표·좌석 보기, **내년 예상 인상률 입력** — 금액(`cost.amount`)이 정보 공개 범위로 보이고 자동 값(갱신 기록 · 회사 평균 · 소비자물가)이 없을 때만(2026-12-09, 03-decisions 13-221 · 리뷰 R-122. 자동 값이 있으면 읽기만, 서버도 같은 판정으로 거절) | 소프트웨어·플랜 삭제, 계약, 자동 값이 있는 인상률 덮어쓰기 |
| 하드웨어 자산 | 수정, 할당·회수, 초기화 완료, 수리 입고·출고(2026-11-24, 05-questions U5-10), 첨부 올리기 | 폐기, 보안 사고 판정, 첨부 삭제 |
| 공용 계정 | 접근자 명단 기록, 계정 정보 보기 | 계정 삭제 |

관리 책임자가 처리한 일은 **최고 관리자에게 알림**이 가고(03-flows 21) 변경 이력에 "관리 책임자" 표시와 경로가 함께 남는다(03-decisions U-10).

### 동작이 어느 항목을 따르나

아래는 2026-11-19 까지의 "동작별 권한" 표를 새 항목으로 옮긴 것이다. 줄은 그대로 두고 오른쪽 칸만 변경했다 — 무엇이 어디로 갔는지 한눈에 보이게.

| 동작 | 일반 사용자 | 필요한 권한 |
|---|---|---|
| 자산 조회 | 전체 (정보 공개 범위가 필터링한다) | — |
| 자산 등록·수정 · 번호 수정 · 할당·회수 · 초기화 완료 | — | `asset` 수정 또는 그 자산의 관리 책임자 |
| 폐기 (자산 상세에서 한 대씩 — 자산번호 · 시리얼을 다시 적고 사유를 받는다, 03-decisions 13-10 · R-35) | — | 최고 관리자 |
| 폐기 목록 조회 (`/disposed`, R-35) | 전체 — 자산 목록과 같다(시리얼은 정보 공개 범위가 필터링한다) | — |
| 보안 사고 신고(종류 선택 — 13-286) | **자기 자산만** | `asset` 수정 |
| 보안 사고 판정 | — | `loss` 수정 |
| 훈련 신고 · 판정(사고 대응 모의훈련, 2026-12-25 13-343 · 리뷰 R-289) | — | 자산 상세에서 연 신고 화면의 "훈련" 체크는 실제 신고와 같은 사람(자기 자산 · 최고 관리자는 아무 자산). 보안 사고 화면의 "훈련 신고"(자산 비워도 됨)는 `loss` 조회, 판정과 판정 대기 행 ⋯ 의 훈련 ↔ 실제 변경은 `loss` 수정 — 실제 사고와 같다. 자산 후보는 그 사람이 볼 수 있는 폐기 전 자산. 기능 `incident-drill` 이 꺼져 있으면 체크 · 버튼 · 훈련 행 · api 모두 없다(404) |
| 보안 위반 조치 기록("조치 필요" 탭, 2026-12-25 13-325 · 리뷰 R-277) | — | `loss` 수정. 탭 보기는 `loss` 조회(보안 사고 목록과 같음) — 임직원별 위반 · 조치가 쌓이므로 넓히지 않는다. 기능 `violation-action` 이 꺼져 있으면 탭 · api 모두 없다(404) |
| 핵심 자산 복구 계획 보기(자산 상세 구획 — 2026-12-23, 03-decisions 13-302 · 리뷰 R-256) | 전체 — 자산 상세와 같다 | — |
| 핵심 자산 복구 계획 수정 · 복구 테스트 기록 (구획 ⋯) | — | `asset` 수정 또는 그 자산의 관리 책임자(반출 기록과 같은 사람). 기능 `recovery-plan` 이 꺼져 있으면 404 |
| 외부 공개 후보 확인 · 아님 (자산 목록 행, 2026-12-24 13-319 ② · 리뷰 R-271) | — | `asset` 수정 또는 그 자산의 관리 책임자(복구 계획 수정과 같은 사람). 기능 `public-servers` 가 꺼져 있으면 404. 태그 · 근거 줄 · 표시 칸은 그 자산을 볼 수 있는 사람 모두(목록 · 상세와 같다) |
| 자산 첨부 조회·다운로드 | 전체 | — |
| 계약 첨부 조회·다운로드 | — | `cost` 조회 |
| 첨부 업로드·삭제 | — | 올리기는 `asset` 수정 또는 관리 책임자, 삭제는 `asset` 삭제. 계약 첨부는 `cost` 수정 · 삭제 |
| 소프트웨어·좌석 조회 | 전체 (사용자 이름은 정보 공개 범위가 필터링한다) | — |
| 계정 조회 | **자기 계정만** | `software` 조회, 또는 그 소프트웨어의 관리 책임자 |
| 공용 계정 접근자 명단 · 회수 대기 조회 | — | `software` 조회, 또는 그 계정의 관리 책임자 |
| 계정 할당·해제 · 할당·해제 요청 처리 | — | `software` 수정 또는 그 소프트웨어의 관리 책임자 |
| 소프트웨어 보안 검토 보기 · 검토 문서 다운로드 · 목록 "보안 검토" 값(2026-12-20, 03-decisions 13-285 · 리뷰 R-239) | 전체 — 소프트웨어 조회와 같다 | — |
| 소프트웨어 보안 검토 기록 (상세 ⋯ "보안 검토 기록") | — | `software` 수정 또는 그 소프트웨어의 관리 책임자(할당과 같은 사람 — 판단: 도입 담당이 검토 문서를 받는다) |
| 할당·해제 요청 보내기 | **자기 것만** (직무 기본 라이선스 요청은 시스템이 만든다 — 03-flows 21) | — |
| 비용 조회 · 소프트웨어 현황의 비용 열 · 대시보드 비용 | — | `cost` 조회 |
| 계약 등록·수정 | — | `cost` 수정 (삭제는 `cost` 삭제) |
| 계약 보안 조항 기록 (상세 ⋯ "보안 조항 기록", 2026-12-24 13-323 · 리뷰 R-275) | — | `cost` 수정. 기능 `vendor-security` 가 꺼져 있으면 항목 · 저장 api 모두 없다(404). 보는 것 · 협약서 다운로드는 `cost` 조회 |
| 서버 · 네트워크 작업 기록 (자산 상세 ⋯ · 목록 일괄 "작업 기록", 2026-12-24 13-324 · 리뷰 R-276) | 그 자산의 관리 책임자 | `asset` 수정 — 일괄은 선택한 자산 모두. 기능 `site-work` 가 꺼져 있으면 항목 · 저장 api 모두 없다(404). 승인자는 기록하는 본인 · 작업자 외. 업체 이름 제안 중 계약 업체 이름은 `cost` 조회가 있을 때만 |
| 자산의 개별 구매가 · 취득일 쓰기 (자산 상세 "구매 정보") | — | `cost` 수정, 그 자산의 구매가(`cost.purchase`)가 보일 때. 구매 계약이 연동된 자산은 차단한다(03-decisions 7-3, 단계 U-7) |
| 임직원 조회 | 전체 (이메일·직무는 정보 공개 범위가 필터링한다) | — |
| 전체 검색 (`/api/search`, 상단 칸) | 전체 — 묶음(자산 · 사람 · 소프트웨어)마다 **그 목록과 같은 조회 권한 · 정보 공개 범위**로 필터링한다. 숨긴 칸(일련번호 · 사용자 이름 · 이메일)으로는 찾지 않고, 파기한 사람은 찾지 않는다(2026-11-25 단계 U-10) | — (`canReadAsset` · `canReadDirectory` · `canReadSoftware` 를 묶음마다) |
| 임직원 등록·수정 · 조직 편집(조직장 선택 포함 — 2026-11-29, 03-decisions 13-43) | — | `directory` 수정 |
| 보안 서약 · 교육 이수 보기 · 서약 기록 · 서약서 다운로드 · 교육 이수 가져오기 · 목록 "보안" 필터(2026-12-20, 03-decisions 13-284 · 리뷰 R-238) | — | `directory` 수정. 배정 창의 "보안 서약 기록이 없는 사람입니다" 한 줄은 배정하는 사람에게 보인다(기록 유무만). 배정하는 사람은 위 "자산 … 할당·회수" 줄과 같다 — `asset` 수정 또는 **그 자산의** 관리 책임자이며, 관리 책임자는 그 자산을 배정할 때만 받는다(2026-12-25 03-decisions 13-364) |
| 외부 연동 "보안 교육 이수" · "보안 서약" 줄 · 등록되지 않은 이메일 창(2026-12-23, 03-decisions 13-290 · 리뷰 R-244) | — | 최고 관리자(연동 설정 권한 — `.env` 를 넣는 사람). 기능이 꺼져 있으면 아무에게도 없다. 창의 이메일은 가려 보이고 원문은 칸 `title` 에만 — 원장 밖 사람의 이메일이라 이 줄 밖(목록 · 내보내기 · 변경 이력)에는 싣지 않는다. 수집이 넣은 서약 · 이수 줄은 위 줄 권한 그대로 |
| 퇴사 처리 · 퇴사 되돌리기 · 파기 | — | 최고 관리자 |
| 직무 · CIA 점수 · 기본 라이선스 · 점수 기준 문구 편집 | — | `job_grade` 수정 |
| 직무 기본 라이선스 자동 요청 켜기 · 끄기 (관리자 설정 › 라이선스) | — | `software` 수정 (2026-11-25, 05-questions U8-2 (나)) |
| 분류·속성 정의 (옮기기 포함) | — | `classification` 수정 (삭제는 `classification` 삭제) |
| 변경 이력 조회 | — | `change_log` 조회 (내보내기는 아래 "즉시 내보내기" — 2026-11-29 03-decisions 13-32) |
| 보안 지원 종료 조회 | 전체 | — |
| 하드웨어 상위 OS 등록·수정 · 교체 판정 확인 | — | `asset` 수정 |
| 실사 진행 · CSV 가져오기 · 예시 CSV 다운로드 | — | `asset` 수정 (미확인 0대로 회차를 마감하면 마감한 계정 이름으로 정기 점검 "자산 실사" 기록을 생성한다. 직접 [완료 기록] 은 최고 관리자만 — 2026-12-29 03-decisions 13-385. 운영 상태 "폐기" 행은 **누구도 받지 않는다** — 최고 관리자여도 오류, 2026-11-27 03-decisions 13-10 · 05-questions R35-1 (가)) |
| 가져오기 되돌리기 | — | 최고 관리자 |
| 월간 내보내기 조회 · 생성·다운로드 | — | `export` 조회 · 수정 (계약·비용 파일이 든 묶음은 `cost` 조회도) |
| 즉시 내보내기 생성 · 최근 내보낸 기록 보기 | — | 생성은 `export` 수정 + 대상의 조회(계정 목록 · 소프트웨어는 `software` 조회, 변경 이력은 `change_log` 조회, 로그인 이력은 `login_log` 조회, 자산 실사 결과는 `asset` 조회, 비용은 `cost` 조회 — 13-30 · 13-31 · 13-108. **원장 사용자는 최고 관리자만** — 권한 관리와 같은 자리, 13-110. 소프트웨어의 갱신일 칸은 `cost` 조회가 있을 때만), 기록 보기는 `export` 조회 (2026-11-29 단계 U-12i) |
| 로그인 이력 조회 | — | `login_log` 조회 |
| 개인정보 접속기록 조회 (2026-12-23, 13-289 · 리뷰 R-243) | — | `login_log` 조회 — 로그인 이력과 같다. 없으면 탭이 없고 주소로 와도 404 |
| IP 제한 설정 · 차단 해제·영구 전환 | — | `access_security` 수정은 허용 IP 추가 · 차단 해제 · 영구 전환. 허용 IP 수정 · 삭제 · 전체 끄기 · 유예 확인은 최고 관리자(03-decisions 8-1) |
| 인터넷 접속 통제 대상 기준 (2026-12-24, 13-322 · 리뷰 R-274) | — | `access_security` 수정 — 비밀번호 최소 길이 · 멀티 디바이스와 같다(`canSetPasswordLength`). 기능 `internet-control` 이 꺼져 있으면 구획 · 저장 api 모두 없다(404). 자동값 "n명 · 단말 m대" 는 숫자만이라 같은 탭을 보는 사람(`access_security` 조회)에게 보인다 |
| 권한 관리 | — | 최고 관리자 |
| 알림함 조회 · 읽음 표시 | — | **자기에게 온 것만.** 받을 알림이 하나라도 있는 사람에게 메뉴가 보인다 |
| 의견 보내기(머리의 버튼 — 03-flows 24) | **모두** — 로그인한 누구나. 기재한 뒤에는 자기 의견도 열어 보지 못하고 상태가 변경되면 알림함으로 받는다(13-113) | — |
| 의견함(보기 · 상태 · Git 작업 · 이슈 주소) | — | 최고 관리자. 다른 사람에게 의견함 주소 · api 는 404 |
| 알림 · 메신저 탭 조회(받는 계정 · 메신저 발송 · 연결 상태) | — | `notify` 조회 |
| 알림 수신 계정 지정 · 메신저 선택 · 웹훅 주소 · 메신저 발송 종류 · 테스트 발송 | — | `notify` 수정 |
| 일반 설정(화면 테마 · 받을 알림 끄기 · 화면 안내 다시 보기) | **모두** — 자기 설정만. 받을 알림은 수신 계정으로 받는 종류만 끈다 | — |
| 회사 정보 탭 조회 | — | `company` 조회 |
| 회사명·자산번호 양식 (아이콘은 단계 U 밖 — 05-questions U6-3) | — | `company` 수정 |
| 기능 켜고 끄기(관리자 설정 › 기능, 2026-12-22 03-decisions 13-341 · 리뷰 R-287) | — | **최고 관리자만** — 설치처 전체에 걸리므로 권한 항목을 두지 않는다. 다른 사람에게는 탭을 그리지 않고 저장 api 는 404. 꺼진 기능의 화면 · api 는 누구에게나 404(03-flows 37) |

**메뉴와 탭은 위 칸의 `can*` 함수로 가린다**(rulebook 04-ui). 클릭하면 404 가 나는 메뉴를 보이지 않는다.

### 정보 공개 범위 (2026-11-23, 03-decisions U-11 · U-12)

무엇을 **할 수 있나**(위 표)와 무엇이 **보이나**는 다른 축이다. 보이는 것은 정보마다 최고 관리자가 정한다.

| 대상 | 판정 |
|---|---|
| 그 정보의 항목에 조회 이상 권한이 있는 사람 · 최고 관리자 | **항상 보인다** |
| 그 객체의 관리 책임자 | 정보마다 켜고 끈다(맡은 객체에만) |
| 그 밖의 사용자 | 정보마다 켜고 끈다 |

- **정보 목록은 그 정보를 가진 모듈이 선언한다**(`slot.ts` 의 `visibility`, 04-architecture "모듈이 core 에 맡기는 것"). core 가 모아 최고 관리자 화면에 그린다. 모듈을 삭제하면 그 줄도 사라진다.
- 값은 `app_setting.visibility` 하나에 있다. 줄이 없으면 모듈이 선언한 **기본값**을 쓴다. **잠그는 정보는 없다**(2026-11-24, 03-decisions 7-6) — 비용 정보는 모두 기본 숨김이고, 최고 관리자가 정보마다 공개 여부를 선택한다. 교체 예정 금액도 같다(U-12 를 이 결정으로 수정했다).
- **dto 가 필터링한다.** 화면에서 가리지 않는다. 숨긴 정보는 응답에 들어가지 않고, 그 정보로 필터·정렬·검색하는 질의도 받지 않는다(그 필터를 무시한다 — 숨긴 값을 필터로 알아내는 길을 차단한다).
- 변경하면 `permission_change`(`kind = VISIBILITY`)에 전·후와 사유를 남긴다. 개인정보 태그가 붙은 정보를 공개로 변경하면 저장 전에 한 번 더 확인한다.

기본값(최고 관리자가 모두 변경할 수 있다).

| 묶음 | 정보 (키) | 일반 사용자 | 관리 책임자 | 항목 (이 조회 권한이 있으면 늘 보임) | 소유 모듈 |
|---|---|---|---|---|---|
| 소프트웨어 | 전체 좌석 · 남은 좌석 `software.seats` | 보임 | 보임 | software | account |
| | 플랜 이름 `software.plan` | 보임 | 보임 | software | account |
| | 관리 책임자 이름 `software.manager` | 보임 | 보임 | software | account |
| | 라이선스 사용자 이름 `software.holder` — 공개하면 소프트웨어 상세에 좌석 사용자 이름을 보인다(로그인 아이디 없이). 조직 구성원 표의 계정 수도 따른다(2026-11-29, 03-decisions 13-18) | **숨김** | 보임 | software | account |
| | 플랜 단가 `software.planPrice` (2026-11-24, 05-questions U4-4) | 숨김 | 숨김 | cost | account |
| | 계약 금액 · 월 환산 `cost.amount` | 숨김 | 숨김 | cost | cost |
| 하드웨어 자산 | 사용자 이름 `asset.holder` — 본인 자산은 항상 보임, 숨기면 사용자 id 도 제외한다, 임직원 목록 · 조직 구성원 표의 보유 자산 수와 조직 상세의 "보유 자산 n대" · 분류 상세 "이 분류의 자산" 의 사용자 이름도 따른다 | 숨김 | 보임 | asset | lifecycle |
| | 일련번호 `asset.serial` | 숨김 | 보임 | asset | lifecycle |
| | 구매가 · 취득일 `cost.purchase` (계약 연동 · 개별 입력 모두) | 숨김 | 숨김 | cost | cost |
| | 상세 정보(분류별 속성) `asset.attrs` | 보임 | 보임 | asset | lifecycle |
| 공용 계정 | 로그인 아이디 `shared.loginId` | 숨김 | 보임 | software | account |
| | 접근자 명단 `shared.access` | 숨김 | 보임 | software | account |
| 임직원 | 이메일 `person.email` (개인정보) — 숨기면 자산 상세 최근 이력의 수행자 · 소프트웨어 상세 계정 표의 사용자에 이름만 기재한다 | 숨김 | 보임 | directory | directory |
| | 직무 · 보안 등급 `person.job` — 숨기면 소프트웨어 상세 계정 표의 직무 칸이 "—"(2026-11-29, 03-decisions 13-36) | 숨김 | 보임 | job_grade | directory |
| 대시보드 | 소프트웨어 비용 `cost.dashSoftware` — 조직 화면의 비용 조각, 카드 줄의 "소프트웨어 월 환산" · "소프트웨어 연 비용"(2026-12-01, 13-102)도 따른다. 카드 줄의 "90일 안 계약 갱신" 은 계약을 읽으므로 `cost` 조회까지, 카드 아래 "이번 달에 셀 비용" 표는 계약 금액을 보이므로 `cost.amount` 도 보일 때만 | 숨김 | 숨김 | cost | cost |
| | 하드웨어 비용 `cost.dashHardware` — 끄면 교체 예상가 줄을 포함한 카드 전체를 그리지 않는다(2026-12-04 카드는 비용·계약 비교 탭으로, 13-186) | 숨김 | 숨김 | cost | cost |
| | 교체 예상가 `cost.replacement` — 하드웨어 비용 카드 안의 한 줄(13-188 — 예전 "교체 예정 금액") | 숨김 | 숨김 | cost | cost |

**목록 그 자체는 공개 범위의 대상이 아니다**(2026-11-24, 05-questions U4-2). 자산번호 · 모델 · 상태, 공용 계정의 서비스 이름 · 관리 책임자, 임직원의 이름 · 소속 조직은 숨길 수 없다 — 숨기면 목록이 성립하지 않는다. 잠근 것이 아니라 표에 없는 것이다. 묶음 순서는 위 표 순서이며 core 가 정한다.

**비용 정보와 비용 권한**(2026-11-24, 05-questions X-1). 비용 읽기는 칸 단위(`canSeeField`)로 판정한다. 최고 관리자가 비용 줄을 공개로 변경하면 `cost` 조회 권한이 없는 사람에게도 그 칸이 보인다. "비용 · 계약" 메뉴와 계약 화면만 `canSeeCost` 를 따른다. 대시보드의 사람 · 직무 탭은 `software.holder` · `person.job` 도 보일 때만 그린다.

**숨긴 칸은 쓰기도 막는다**(2026-11-30, 03-decisions 13-85 · 리뷰 R-37) — 쓰기가 읽기를 우회하지 않게. 그 칸이 숨김인 사람이 그 칸의 값을 실은 요청을 보내면 service 가 거절한다(권한 없음과 같은 답). 그 칸을 싣지 않은 요청은 그대로 받는다 — 수정할 권한이 있는 다른 칸은 수정할 수 있다. 처음 적용한 곳은 플랜 단가(`software.planPrice`)다. 단가가 숨김인 사람이 플랜 만들기 · 수정 요청에 단가 · 단가 기준 · 통화를 실으면 거절하고, 이름 · 좌석 상한만 수정하는 요청은 받으며 단가는 그대로다. 단가를 삭제하는 것(빈 값을 싣는 것)도 쓰기다.

**정보를 가진 모듈 밖에서 같은 정보를 보일 때**(2026-11-24, 05-questions U4-4). 정보를 가진 모듈의 reads 가 ctx 로 필터링해서 낸다 — 받은 모듈은 다시 필터링하지 않는다. 상위 층의 정보를 하위 층이 보이면 하위 층이 자기 키로 선언한다(예: `software.planPrice`). 다만 하위 층이 상위 층 정보의 **보유 수처럼 파생된 값**을 보일 때는 같은 키의 **참조용 사본**으로 판정하고(`slot.ts` 로 넘기지 않는다), 테스트가 그 사본과 정보를 가진 모듈의 선언이 같은지 대조한다 — 예: 임직원 목록의 보유 자산 수는 `directory` 의 `asset.holder` 사본으로, 조직 구성원 표의 계정 수는 `directory` 의 `software.holder` 사본으로 판정한다(2026-11-24, 05-questions U4-7 · 2026-11-29, 03-decisions 13-18). core 화면(변경 이력 · 알림 받는 계정)은 그 화면 권한자에게 보인다. **내보내기는 공개 범위 밖이다** — `export` 권한이 곧 전체 열람이다.

**변경되는 앞선 규칙.** 2026-11-19 까지는 "조회는 전사 공개" 여서 일반 사용자도 자산의 사용자 이름과 임직원 이메일을 봤다. 위 기본값은 그 둘을 숨긴다(운영자가 시안에서 확인). 일반 사용자에게 보이는 수행자 표시(자산 상세의 최근 이력)는 이메일이 숨김이면 **이름만** 기재한다.


## 계정은 어디서 생기나 (2026-11-19, 03-decisions S-1)

**가입으로는 계정이 생기지 않는다.** 로그인 라이브러리(Better Auth)는 이메일 · 비밀번호 로그인을 켜면 가입 주소(`/api/auth/sign-up/email`)도 함께 연다. 그대로 두면 서버에 닿는 누구나 일반 임직원 계정을 만들어 전사 공개 정보(임직원 이름 · 이메일, 자산 목록)를 읽는다. 그래서 가입을 끈다(`emailAndPassword.disableSignUp`).

| 계정 | 생성 경로 |
|---|---|
| 기본 계정 (최고 관리자) | 최초 설치 때 시드(`prisma/seed.ts`)가 만든다. 시드는 따로 만든 인증 인스턴스를 쓰므로 가입을 꺼도 만들어진다. **설치한 사람이 이 계정으로 로그인해 임직원의 계정을 최고 관리자로 지정한다**(2026-11-24, 03-decisions 8-2). 사람의 최고 관리자가 한 명 이상 생기면 기본 계정은 로그인이 차단된다(`login_lock`) — 개인별 계정 원칙(ISMS-P 2.5.1). 비밀번호 비상 명령은 그대로 둔다 |
| 시연 계정 (검증 환경만) | `DEMO_MODE=1` 인 Vercel 검증 환경에서만, 빌드의 시드가 `DEMO_ADMIN_EMAIL` · `DEMO_ADMIN_PASSWORD` 로 만든다(2026-11-30, 03-decisions 13-76). 최고 관리자 · 사람과 연결하지 않음 · 12자 예외는 이 계정 하나. 규정은 05-operations "검증 환경 — 예외 시연 계정" |
| 그 밖의 계정 | **최고 관리자가 만든다**(2026-11-23, U-7). 최고 관리자 설정 › 사용자별 권한의 "권한 부여" 에서 임직원을 선택하면, 그 이메일의 로그인 계정이 없을 때 임시 비밀번호로 계정을 만들고 첫 로그인 때 변경하게 한다(`mustChangePassword`). 임시 비밀번호는 만든 화면에 **한 번만** 보이고 저장하지 않는다. SSO 로 전환하면 이 길은 SSO 첫 로그인으로 변경된다 — 설치처가 회사 계정 로그인을 켜면 첫날부터 이 길을 쓰고, 명단 재직자만 첫 로그인 때 계정이 생긴다(2026-12-20, 03-decisions 13-282 · 03-flows 32) |
| 회사 계정 첫 로그인 (회사 계정을 켠 설치처) | 공급자가 알려 준 이메일이 임직원 명단에 **재직**으로 있을 때만 일반 사용자 계정이 생긴다. 명단 밖 · 휴직 · 퇴사는 거절하고 사유는 로그인 이력에만 남긴다. 같은 이메일의 계정이 있으면 새로 만들지 않고 연결한다 — 권한 부여는 이때 비밀번호 없이 계정만 만들어 권한 그룹을 미리 배정하게 한다. 이 길은 회사 계정 공급자 하나만 믿고, 공급자가 확인했다고 한 이메일(`email_verified` 참)만 쓴다. 최고 관리자 계정에는 연결하지 않는다 — 비밀번호 로그인은 최고 관리자만 남는다(비상용, 2026-12-20 리뷰 296) |

**알림을 받을 수 있는 사람은 알림 종류마다 위 표의 한 행을 따른다**(2026-11-19, 03-decisions E-3 — 2026-11-23 에 역할을 권한 항목으로 변경했다). 보안 사고 신고는 "보안 사고 판정", 새 기기 로그인은 "로그인 이력 조회" 처럼 — 알림이 권한 밖의 정보를 보여 주지 않게. 종류와 행의 짝은 03-flows 17 의 표가 정본이고, 코드는 그 행의 정책 함수를 호출한다(`canReceiveNotification`). 할당·해제 요청 알림은 예외로 **그 소프트웨어의 관리 책임자**가 받는다(03-flows 21). 받을 알림이 하나도 없는 사람에게는 알림함이 없다. 받는 계정을 아무도 정하지 않은 종류는 최고 관리자가 받는다(E-4).

## 객체 단위 인가 — 네 지점 (절대 규칙 7)

조회·수정·첨부 다운로드·내보내기 네 지점에서 **그 객체를 놓고** 정책을 묻는다. 역할만 보는 정책이라도 호출을 남긴다 — 정책이 변경되면 `policy.ts` 한 곳만 수정하면 되도록(아래 "코드"). 단계 8 에서 네 지점이 모두 생겼고 `tests/arch/authz.test.ts` 가 본다.

| 지점 | 확인 항목 |
|---|---|
| 조회·수정 | 경로에 id 가 있는 화면·api(`[id]`)가 호출하는 service 함수가 정책 함수(`policy.ts`)를 호출한다 — 직접이든 같은 파일의 조각을 거쳐서든 |
| 첨부 다운로드·내보내기 | 파일로 내려주는 응답(`content-disposition`)은 아래 표에 있는 것뿐이다. 표의 함수는 표의 정책을 호출하고, 객체가 있으면 **객체를 넘겨, 파일을 읽기 전에** 호출한다 |

**가드가 보는 것과 못 보는 것**(리뷰 01 R-11 의 답). 진입점이 service 를 들여오는 문을 **모두** 읽고, 들여온 함수 중 호출한 것마다 정책으로 막는지 확인한다. 별칭(`as`)은 내보낸 이름으로 되돌려 집계한다. 이름을 집계할 수 없는 모양 — `import * as`·기본 import·service 재수출·동적 import·함수를 호출하지 않고 값으로 넘기기 — 은 판정할 수 없으므로 **위반**이다. 못 보는 것은 service 함수 **안**에서 호출하는 다른 모듈의 함수와 진입점이 service 를 거치지 않고 core 를 직접 호출하는 길이다 — 앞의 것은 그 모듈 진입점의 검사가, 뒤의 것은 층 가드(화면과 api 는 Prisma 를 직접 쓰지 않는다)가 맡는다.

### 내려받기 지점

| 경로 | 함수 | 정책 | 객체 |
|---|---|---|---|
| `/api/attachments/[id]` | `getAttachmentFile` | `canReadAttachment` | 첨부 행 |
| `/api/exports/[id]` | `getExportFile` | `canReadExport` | 묶음 행 |
| `/api/admin/permissions/export` | `exportEffectivePermissions` | `canManagePermissions` | — (사용자별 실제 권한 표. 권한 검토 증적 — 2026-11-24 단계 U-3) |
| `/api/import/template` | `getImportTemplate` | `canImportAssets` | — (CSV 예시 파일. 선택한 분류의 속성 정의와 예시 값만 담고 자산 값은 없다 — 2026-11-25 단계 U-9) |
| `/api/cost/purchase-import/template` | `getPurchaseImportTemplate` | `canManageCost` | — (구매 정보 가져오기 예시 CSV. 구매가와 취득일이 둘 다 빈 자산의 자산번호 · 이름만 담는다. 자산마다 `canWritePurchase`(관리 책임자)로 필터링해 쓸 수 없는 자산과 계약 연동 자산은 넣지 않는다 — 2026-12-17 리뷰 R-192, 03-flows 14-2) |
| `/api/directory/people/import/template` | `getPeopleImportTemplate` | `canManageDirectory` | — (임직원 가져오기 예시 CSV. 열 다섯 개와 지어낸 예시 두 줄만, 원장 값은 없다 — 2026-12-16 리뷰 R-176, 03-flows 14-1) |
| `/api/directory/people/[id]/pledges/[pledgeId]` | `getPledgeFile` | `canManageDirectory` | — (서약서. 정책은 사람마다 다르지 않다 — 대신 서약 행의 사람이 주소의 사람 id 와 같아야 하고, 아니면 404. 2026-12-20, 03-decisions 13-284 · 리뷰 R-238) |
| `/api/account/software/[id]/reviews/[reviewId]` | `getSoftwareReviewFile` | `canReadSoftware` | — (보안 검토 문서. 소프트웨어 조회는 누구나라 정책이 소프트웨어마다 다르지 않다 — 대신 검토 행의 소프트웨어가 주소의 소프트웨어 id 와 같아야 하고, 아니면 404. 2026-12-20, 03-decisions 13-285 · 리뷰 R-239) |
| `/api/cost/contracts/[id]/security/[recordId]` | `getContractSecurityFile` | `canSeeCost` | — (계약 보안 조항 협약서, 2026-12-24 리뷰 R-275. 정책은 계약마다 다르지 않다 — 대신 기록 행이 주소의 계약 또는 그 갱신 사슬 앞 계약의 것인지 확인한 뒤에 파일을 읽는다. 기능 `vendor-security` 가 꺼져 있으면 404) |
| `/api/directory/key-roles` | `getKeyRoleListFile` | `canReadKeyRoleList` | — (주요 직무자 명단 CSV — 이름 · 조직 · 직책 · 직무 · 보안 등급 · 상태. 정기 점검 "주요 직무자 재검토" 줄을 볼 수 있는 사람(최고 관리자 · 기능 `key-roles` 켜짐)만, 정책이 사람마다 다르지 않다. 이메일은 싣지 않는다. 다운로드할 때마다 개인정보 접속기록 한 줄(03-flows 26 "주요 직무자 재검토 줄") — 2026-12-23, 03-decisions 13-301 · 리뷰 R-255) |
| `/api/directory/people-sync-setup/file` | `getPeopleSyncPreviewFile` | `isSuperadmin` | — (임직원 자동 반영을 처음 켤 때의 등록 예정 목록 CSV — 이름 · 이메일 · 조직. 아직 원장에 없는 사람이라 대상 객체가 없다 — 기능 켜고 끄기와 같은 최고 관리자만. 저장하지 않고 공급자 목록을 그 자리에서 읽어 만든다. 다운로드할 때마다 개인정보 접속기록 한 줄 — 2026-12-25, 03-flows 14-3 · 03-decisions 13-357 · 리뷰 R-300) |
| `/api/directory/training-import/template` | `getTrainingImportTemplate` | `canManageDirectory` | — (교육 이수 가져오기 예시 CSV. 열 둘과 지어낸 예시 두 줄(example.com)만, 원장 값은 없다 — 리뷰 R-238) |
| `/api/ip-guard/access-location/import/template` | `getAccessImportTemplate` | `canSeeAccessLocation` | — (원격 접속 기록 가져오기 예시 CSV. 열 넷과 지어낸 예시 두 줄(example.com · 문서용 IP)만, 기록 값은 없다 — 2026-12-20 리뷰 R-235, 03-flows 30) |
| `/api/network-map/[id]` | `getNetworkMapFile` | `canManageNetworkMap` | — (네트워크 구성도 버전 파일. 버전마다 다른 판정이 없어 최고 관리자 여부만 보고, 버전 행 · 파일보다 먼저 묻는다. `?view=1` 은 PNG · PDF 미리보기 — 2026-12-17 리뷰 R-191, 03-flows 27) |
| `/api/ip-guard/access-location/notice` | `getAccessNoticeFile` | `canReadAccessNotice` | — (접속 위치 기록을 켤 때 첨부한 임직원 공지문 한 장. 최고 관리자 또는 로그인 이력 조회 권한 — 기록을 보는 사람이 그 근거도 본다. 설정 행 · 파일보다 먼저 묻는다 — 2026-12-17 리뷰 R-195, 03-flows 30) |
| `/api/exports/instant` | `createInstantExport` | `canExport` | — (즉시 내보내기 — 선택한 대상의 CSV 묶음을 만들어 곧바로 내려준다. 서버에 남기지 않고 생성 기록만 남긴다 — 2026-11-29 단계 U-12i, 03-flows 15 "즉시 내보내기". 변경 이력 화면의 바로 받기(`/api/change-log/export`)는 이리로 합쳐 삭제했다 — 13-32) |

**이 표에 없는 다운로드를 만들면 가드가 실패한다.** 새 다운로드는 여기 먼저 기재한다.

객체가 있는 다운로드에서 정책을 파일보다 먼저 묻는 이유 — 파일을 읽은 뒤 묻는 코드는 결과가 같아 보여도, 묻는 줄이 오류 처리 밖으로 빠지거나 조건문 안으로 들어가는 순간 파일이 먼저 나간다. 순서를 가드로 고정한다.

| 정책 | 판정 |
|---|---|
| `canReadAttachment(ctx, a)` | 계약 첨부(`contractId` 있음)면 비용 권한, 자산 첨부면 전사 |
| `canWriteAttachment(ctx, a, asset?)` | **올리기.** 자산 첨부는 `asset` 수정 또는 그 자산의 관리 책임자(`asset.managerId`), 계약 첨부는 `cost` 수정(2026-11-24 단계 U-5) |
| `canDeleteAttachment(ctx, a)` | **삭제.** 자산 첨부는 `asset` 삭제, 계약 첨부는 `cost` 삭제 — 관리 책임자는 삭제하지 않는다(2026-11-24 단계 U-5, 05-questions U5-3) |
| `canExport(ctx)` | 내보내기 목록·수동 생성 · 다운로드 · 즉시 내보내기. `export` 수정(2026-11-24 단계 U-3, 즉시 내보내기는 2026-11-29 U-12i) |
| `canReadExport(ctx, s)` | `canExport` 이고, 계약·비용 파일이 든 묶음(`hasCost`)이면 비용 권한도 |

### 단계 U 에서 더한 내려받기와 바뀐 판단

`/api/import/template` 은 U-9 에서, 정책 표의 `canWriteAttachment` · `canDeleteAttachment` 는 U-5 에서 위 표로 옮겼다(2026-11-24 · 2026-11-25). `/api/exports/instant` 는 U-12i 에서 더했다(2026-11-29) — `export` 수정에 더해 **대상마다 그 원장을 가진 모듈의 조회 권한**을 본다(자산 목록 — 자산 조회는 전체, 계정 목록 — `software` 조회(계정 전체), 변경 이력 — `change_log` 조회(`canReadChangeLog`, core 의 변경 이력 인터페이스), 로그인 이력 — `login_log` 조회(`canSeeLoginLog`), 자산 실사 결과 — `asset` 조회(`canReadAudit`), 핵심 자산 복구 계획 — 자산 목록과 같다(2026-12-23 리뷰 R-256, 기능 `recovery-plan` 이 켜졌을 때만 줄이 있다), 위험 평가 자료 — 자산 목록과 같고 사고(1년) 칸만 `loss` 조회가 없으면 제외한다(2026-12-25 리뷰 R-279, 기능 `risk-export` 가 켜졌을 때만 줄이 있다)). 그 원장을 가진 쪽의 읽기가 같은 판정을 하고, 없으면 대상 줄이 잠긴다(로그인 이력은 줄이 없다 — 13-30) — 월간 묶음의 계약 · 비용이 `cost` 조회를 보는 것과 같은 형식이다. 기본 역할에서는 `export` 수정이 있으면 셋 다 있다. 정보 공개 범위로는 필터링하지 않는다("내보내기는 공개 범위 밖"). 로그인 이력 · 변경 이력 대상의 권한은 03-decisions 13-30 · 13-31 로 정했다(2026-11-29). 로그인 이력의 입력한 아이디 원문(`attemptedId`)은 내보내기 파일에 넣지 않는다 — 로그인 이력 모듈이 내보내기에는 가린 값만 내준다(03-flows 15 "가림"). 로그인 이력 **화면**도 등록되지 않은 아이디를 가린 값으로만 내린다(2026-11-29, 03-decisions 13-42) — dto 에 원문 칸이 없다. 화면 머리의 "내보내기" 버튼은 다운로드 지점이 아니라 내보내기 화면으로 가는 링크이고, `export` 수정 + `login_log` 조회가 있을 때만 그린다(13-39).

## 코드

2026-11-23 에 **함수 안쪽만** 변경했다. 이름과 호출 지점은 그대로다 — "앞으로" 절이 약속한 대로다.

```ts
// core/domain/auth/ctx.ts — 순수 타입
export type Area =
  | 'asset' | 'loss' | 'software' | 'cost' | 'export' | 'directory' | 'job_grade'
  | 'classification' | 'change_log' | 'login_log' | 'company' | 'notify' | 'access_security'
export type Level = 0 | 1 | 2 | 3 // 없음 · 조회 · 수정 · 삭제 — 위 단계가 아래를 포함한다

export type Ctx = {
  userId: string
  personId: string | null
  role: 'USER' | 'SUPERADMIN'
  /** 실제 권한. 그룹과 개별 추가를 항목마다 최댓값으로 합친 것. requireCtx 가 요청마다 한 번 읽는다 */
  perms: Readonly<Record<Area, Level>>
  /** 정보 공개 범위의 저장값. 줄이 없으면 모듈이 선언한 기본값을 쓴다 */
  visibility: Readonly<Record<string, { general: boolean; manager: boolean }>>
  /** IP 제한 대상으로 지정되었는가(ip_restricted_user). 최고 관리자는 이 값과 관계없이 대상이다 — 03-decisions 7-8 */
  ipRestricted: boolean
}
```

```ts
// core/domain/auth/policy.ts — 순수 함수. DB 를 모른다.
export const isSuperadmin = (ctx: Ctx) => ctx.role === 'SUPERADMIN'
const level = (ctx: Ctx, a: Area): Level => (isSuperadmin(ctx) ? MAX_LEVEL[a] : ctx.perms[a] ?? 0)
const canRead = (ctx: Ctx, a: Area) => level(ctx, a) >= 1
const canEdit = (ctx: Ctx, a: Area) => level(ctx, a) >= 2
const canDelete = (ctx: Ctx, a: Area) => level(ctx, a) >= 3
/** 관리 책임자 판정. 객체가 들고 있는 managerId 를 본다 — ctx 에 목록을 싣지 않는다 */
const manages = (ctx: Ctx, o: { managerId: string | null }) =>
  ctx.personId !== null && o.managerId === ctx.personId

export const canSeeCost = (ctx: Ctx) => canRead(ctx, 'cost')
export const canManageCost = (ctx: Ctx) => canEdit(ctx, 'cost')
export const canDeleteContract = (ctx: Ctx) => canDelete(ctx, 'cost')
export const canRegisterAsset = (ctx: Ctx) => canEdit(ctx, 'asset') // 등록 — 넘길 자산이 없다
export const canWriteAsset = (ctx: Ctx, asset: { managerId: string | null }) =>
  canEdit(ctx, 'asset') || manages(ctx, asset)
export const canWriteAttachment = (ctx: Ctx, asset: { managerId: string | null }) =>
  canWriteAsset(ctx, asset) // 올리기. 계약 첨부면 canManageCost
export const canDeleteAttachment = (ctx: Ctx) => canDelete(ctx, 'asset') // 관리 책임자는 지우지 않는다
export const canManageDirectory = (ctx: Ctx) => canEdit(ctx, 'directory')
export const canManageJobGrade = (ctx: Ctx) => canEdit(ctx, 'job_grade')
export const canReadIpGuard = (ctx: Ctx) => canRead(ctx, 'access_security')
export const canAddIpAllow = (ctx: Ctx) => canEdit(ctx, 'access_security') // 추가로는 아무도 잠기지 않는다
export const canManageIpGuard = (ctx: Ctx) => isSuperadmin(ctx) // 고치기 · 지우기 · 전체 끄기(03-decisions 8-1)
export const canSetSuperadmin = (ctx: Ctx) => isSuperadmin(ctx) // 지정 · 해제(03-decisions 8-2)
export const canAssignManager = (ctx: Ctx) => isSuperadmin(ctx) // 관리 책임자 지정 · 취소(03-decisions 8-3)
/** 관리 책임 이관 확인 · 거절 — 지정된 본인만 */
export const canAcceptManager = (ctx: Ctx, o: { managerPendingId: string | null }) =>
  ctx.personId !== null && o.managerPendingId === ctx.personId
export const canReleaseBlock = (ctx: Ctx) => canEdit(ctx, 'access_security')
export const canReadCompany = (ctx: Ctx) => canRead(ctx, 'company') // 관리자 설정 › 회사 정보 탭(조회 꼬리표)
export const canEditCompany = (ctx: Ctx) => canEdit(ctx, 'company') // 회사명 · 자산번호 양식 저장
export const canReadNotifySettings = (ctx: Ctx) => canRead(ctx, 'notify') // 알림 · 메신저 탭. 수신 계정 지정 · 메신저 선택 · 메신저 발송 · 테스트 발송은 canAssignNotification(notify 수정)
/** 프로필 메뉴의 "관리자 설정" — 탭이 하나라도 열릴 때만(열 수 없는 메뉴는 올리지 않는다) */
export const canOpenAdminSettings = (ctx: Ctx) =>
  canReadCompany(ctx) || canReadNotifySettings(ctx) || canReadIpGuard(ctx) || canManageAccount(ctx) // 라이선스 탭(U-8, 리뷰 34)
export const canReadInbox = (_ctx: Ctx) => true // 알림함은 늘 자기 줄만 읽는다(05-questions X-5)
export const canSendFeedback = (_ctx: Ctx) => true // 의견 보내기 — 로그인한 누구나(03-flows 24, 리뷰 R-46)
export const canManageFeedback = (ctx: Ctx) => isSuperadmin(ctx) // 의견함 — 최고 관리자 전용(13-71 · 13-114)
/** 할당 · 해제 요청 보내기와 자기 요청 취소 — 자기 것만(05-questions U5-8). 권한 항목과 관계없다 */
export const canRequestAccount = (ctx: Ctx, req: { personId: string }) =>
  ctx.personId !== null && req.personId === ctx.personId
// 조회 · 삭제 단계의 판정(2026-11-24, 05-questions U3-9) — 목록은 조회로, 쓰기는 수정으로, 지우기는 삭제로 막는다
export const canDeleteSoftware = (ctx: Ctx) => canDelete(ctx, 'software') // 소프트웨어 · 플랜 지우기
export const canDeleteOrg = (ctx: Ctx) => canDelete(ctx, 'directory')
export const canDeleteJobRole = (ctx: Ctx) => canDelete(ctx, 'job_grade')
export const canDeleteClassification = (ctx: Ctx) => canDelete(ctx, 'classification') // 분류 · 속성 정의 지우기
export const canReadLoss = (ctx: Ctx) => canRead(ctx, 'loss') // 신고 목록 · 메뉴
export const canReadAudit = (ctx: Ctx) => canRead(ctx, 'asset') // 실사 회차 · 결과 · 메뉴
export const canReadExports = (ctx: Ctx) => canRead(ctx, 'export') // 묶음 목록 · 메뉴. canExport 는 내려받기 · 수동 생성(export 수정)만
/** 알림 수신 판정 하나. 종류마다 03-flows 17 의 "따르는 항목" 을 본다(X-3 · X-6) */
export const canReceive = (ctx: Ctx, kind: NotificationKind) => level(ctx, RECEIVE_AREA[kind].area) >= RECEIVE_AREA[kind].level
export const canDisposeAsset = (ctx: Ctx, _asset: unknown) => isSuperadmin(ctx)
export const canManageAccountOf = (ctx: Ctx, sw: { managerId: string | null }) =>
  canEdit(ctx, 'software') || manages(ctx, sw)
export const canManagePermissions = (ctx: Ctx) => isSuperadmin(ctx)

/**
 * 정보 공개 범위. 필드 설명(f)은 그 정보를 가진 모듈이 선언한다.
 * 권한이 있는 사람은 늘 보고, 관리 책임자와 일반 사용자는 설정값(없으면 기본값)을 따른다.
 */
export const canSeeField = (ctx: Ctx, f: FieldSpec, o?: { managerId: string | null }) => {
  if (canRead(ctx, f.area)) return true
  const v = ctx.visibility[f.key] ?? f.defaults
  return o && manages(ctx, o) ? v.manager : v.general
}
```

- **이름 예외**(2026-11-24, 05-questions X-2). 아래는 "이름과 호출 지점은 그대로" 의 예외로 새로 두거나 나눈다 — `canRegisterAsset`(객체 없는 등록 · 목록 버튼), `canDeleteAttachment`(올리기와 삭제를 가름), `canManageJobGrade`(`canManageDirectory` 에서 직무를 뗌), `canReadIpGuard` · `canAddIpAllow`(8-1), `canSetSuperadmin`(8-2), `canAssignManager` · `canAcceptManager`(8-3), `canReceive`(역할 대신 항목으로 받는 사람을 선택함), `canDeleteSoftware` · `canDeleteOrg` · `canDeleteJobRole` · `canDeleteClassification` · `canReadLoss` · `canReadAudit` · `canReadExports`(U3-9 — 조회 · 삭제 단계), `canRequestAccount`(U5-8 — 요청 보내기 · 자기 요청 취소), `canReadCompany` · `canEditCompany` · `canReadNotifySettings` · `canOpenAdminSettings`(2026-11-24, U-6 — 관리자 설정의 탭과 "조회" 태그. 테스트 발송 · Slack 발송 켜기는 `canAssignNotification` 그대로). 다른 이름을 지어내지 않는다.
- **`can*` 은 동기 그대로다.** 실제 권한과 공개 범위는 `requireCtx()` 가 세션을 읽을 때 함께 읽어 `Ctx` 에 싣는다(core 표 넷 + `app_setting` 한 줄). 판정은 메모리에서 끝난다.
- **관리 책임자 목록을 `Ctx` 에 싣지 않는다.** 소프트웨어의 `managerId` 는 `account` 의 표라 core 가 읽으면 core 가 모듈을 알게 된다. 대신 판정 함수가 **객체를 받아** 그 객체의 `managerId` 를 본다 — `canReportLost` 가 `asset.holderId` 를 보던 것과 같다(절대 규칙 7).
- 지금 객체를 받지 않는 함수(`canWriteAsset` 등)는 인자를 늘린다. 호출 지점은 이미 전부 남아 있으므로(아래 줄) 그 자리에 객체를 넘기면 된다.
- `ctx.role` 은 `USER` · `SUPERADMIN` 둘만 남는다. **`policy.ts` 밖에서 `role` · `perms` · `visibility` 를 읽지 않는다** — "지금부터 지킬 세 가지" 1 을 `tests/arch/policy.test.ts` 가 검사한다. `perms` · `visibility` 를 검사 대상에 추가한다. `isAdminOrSuperadmin` 은 제거한다 — 판정 기준이 "관리 권한이 있나" 가 아니라 "이 항목에 이 단계가 있나" 로 변경되었다(06-glossary).

2026-11-19 까지의 코드(역할로 판정하던 것)는 아래에 남긴다. 함수 이름과 주석이 각 판정의 뜻을 설명한다.

```ts
// (2026-11-19 까지) core/domain/auth/policy.ts

import type { Ctx } from './ctx'
import type { Asset } from '../asset/types'

const ADMIN = ['ADMIN', 'SUPERADMIN'] as const

export const isAdminOrSuperadmin = (ctx: Ctx) => ADMIN.includes(ctx.role as never)
export const isSuperadmin = (ctx: Ctx) => ctx.role === 'SUPERADMIN'

/** 자산 조회는 전사 공개. 필드 제한은 dto 가 한다. */
export const canReadAsset = (_ctx: Ctx, _asset: Asset) => true

export const canWriteAsset = (ctx: Ctx, _asset: Asset) => isAdminOrSuperadmin(ctx)

export const canDisposeAsset = (ctx: Ctx, _asset: Asset) => isSuperadmin(ctx)

/** 일반 사용자는 자기가 들고 있는 자산만 신고할 수 있다. */
export const canReportLost = (ctx: Ctx, asset: Asset) =>
  isAdminOrSuperadmin(ctx) || asset.holderId === ctx.personId

export const canSeeCost = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/**
 * 첨부는 붙은 대상에 따라 판단이 다르다.
 * 계약 첨부에는 금액이 적혀 있으므로 비용 권한을 따른다.
 */
export const canReadAttachment = (
  ctx: Ctx,
  a: { assetId: string | null; contractId: string | null },
) => (a.contractId ? canSeeCost(ctx) : true)
export const canSeeLoginLog = (ctx: Ctx) => isSuperadmin(ctx)

// ── 운영 기능 (단계 7) ──

/** 분실 판정(확정·종결). 신고는 위의 canReportLost. */
export const canJudgeLoss = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** 실사 회차 열기·확인·마감. */
export const canRunAudit = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** CSV 가져오기 — 올리기·미리보기·적용·버리기. 폐기 행은 누구에게도 받지 않는다(13-10 — 폐기는 자산 상세에서 한 대씩). */
export const canImportAssets = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** 가져오기 되돌리기. 여러 자산을 한 번에 되돌리므로 최고 관리자만(위 표). */
export const canRevertImport = (ctx: Ctx) => isSuperadmin(ctx)

/** IP 제한이 이 사용자에게 걸리는가. 최고 관리자는 늘, 그 밖에는 최고 관리자가 지정한 사람(03-flows 2 · 03-decisions 7-8). */
export const isIpRestricted = (ctx: Ctx) => isSuperadmin(ctx) || ctx.ipRestricted

/** IP 제한 대상 지정 · 해제. 최고 관리자 전용. */
export const canSetIpRestriction = (ctx: Ctx) => isSuperadmin(ctx)

/** 새 기기 로그인을 알릴 계정. 추가 확인 대신 알린다(03-flows 1). */
export const notifiesNewDevice = (ctx: Ctx) => isSuperadmin(ctx)

/** IP 제한 설정(허용 목록·켜기·끄기·확인). 최고 관리자만 — IP 제한이 최고 관리자에게만 걸린다. */
export const canManageIpGuard = (ctx: Ctx) => isSuperadmin(ctx)

/** 자동 차단 해제와 영구 전환. 두 조치 모두 수행자와 시각이 남는다(03-flows 3). */
export const canReleaseBlock = (ctx: Ctx) => isSuperadmin(ctx)

/** 소프트웨어·좌석 조회는 전사 공개. 금액 칸은 dto 가 canSeeCost 로 거른다. */
export const canReadSoftware = (_ctx: Ctx) => true

/**
 * 남의 계정까지 볼 수 있는지. USER 는 자기 계정만 본다.
 * 좌석 숫자를 보여주는 일과 계정 식별자를 보여주는 일은 다른 결정이다 —
 * 관리자 계정 식별자와 관리자 여부는 공격 표면이다.
 */
export const canReadAllAccounts = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** 계약·결제·월 환산 편집은 ADMIN 이상. 조회는 canSeeCost 가 가린다. */
export const canManageCost = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** 소프트웨어·플랜 편집과 계정 할당·해제는 ADMIN 이상. */
export const canManageAccount = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

// ── 모듈이 늘면 그 모듈의 행을 위 표에 적고 함수를 여기에 더한다 ──

/** 분류·속성 정의 조회는 전사 공개. 자산 등록 화면이 읽어야 한다. */
export const canReadClassification = (_ctx: Ctx) => true

/** 분류·속성 정의 변경은 ADMIN 이상. 위 표의 "분류·속성 정의" 행이다. */
export const canManageClassification = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** 자산 밖의 변경 이력은 ADMIN 이상만 본다. 설정·권한 변경 내역이 들어 있다. */
export const canReadChangeLog = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** 임직원·조직·직무 조회는 전사 공개. 자산 배정 화면이 사람 목록을 읽어야 한다. */
export const canReadDirectory = (_ctx: Ctx) => true

/** 임직원 등록·수정, 조직·직무 편집은 ADMIN 이상. */
export const canManageDirectory = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** 퇴사 처리 · 퇴사 되돌리기 · 파기는 최고 관리자만. 파기는 되돌릴 수 없다. */
export const canMarkPersonLeft = (ctx: Ctx) => isSuperadmin(ctx)
```

> 위 블록의 `canReadAsset` · `canDisposeAsset` 는 자산을 인자로 받지 않는 형태로 구현되어 있다. 자산 조회 · 폐기 권한이 객체와 관계없기 때문이다. **`canWriteAsset` 은 2026-11-24 단계 U-5b 에서 자산을 받는다** — 그 자산의 관리 책임자(`asset.managerId`)도 수정 때문이다(위 "코드"). 맡은 사람이 없는 자산(`{ managerId: null }`)을 넘기면 `asset` 수정만 본다.

`canReadAsset` 이 항상 `true` 라고 해서 **호출을 생략하지 않는다.** 정책이 변경되면 이 함수 하나만 수정하면 되도록 호출 지점을 전부 남긴다.

## dto 가 거르는 것

2026-11-23 부터 **위 "정보 공개 범위" 가 정본이다.** 역할마다 고정했던 표는 그 기본값으로 옮겼다.

```ts
// modules/lifecycle/visibility.ts — 이 모듈이 가진 정보의 선언. slot.ts 가 core 에 넘긴다
export const fields = {
  holder: { key: 'asset.holder', area: 'asset', label: '사용자 이름', group: '하드웨어 자산',
            defaults: { general: false, manager: true } },
} satisfies Record<string, FieldSpec>

// modules/lifecycle/dto.ts
export function toAssetDto(ctx: Ctx, a: Asset): AssetDto {
  return {
    id: a.id, assetNo: a.assetNo, name: a.name,
    opStatus: a.opStatus, incidentStatus: a.incidentStatus,
    ...(canSeeField(ctx, fields.holder, a) ? { holderName: a.holder?.name ?? null } : {}),
  }
}
```

금액은 `cost` 가 자기 dto 에서 같은 방식으로 필터링한다. 변경 이력을 일반 사용자에게 최근 5건만 보이는 규칙은 그대로다.

## 테스트로 못 박을 것

보안 요구사항(절대 규칙 · 객체 단위 인가 · dto · 로그인 · 세션 · 같은 출처)과 그 테스트 파일은 끝의 "보안 요구사항 추적표" 가 정본이다(2026-12-26 13-293). 아래는 그 표의 줄 밖에서 권한 동작으로 못 박을 예시다.

```ts
it('일반 사용자는 남의 자산을 신고할 수 없다', ...)
it('관리자도 폐기는 못 한다', ...)
it('일반 사용자는 로그인 이력을 볼 수 없다', ...)
it('그룹 둘의 권한은 항목마다 높은 쪽을 따른다', ...)
it('관리 책임자는 맡은 소프트웨어만 할당·해제한다', ...)
it('비용 정보는 저장값이 없으면 숨긴다', ...)
it('숨긴 정보로 거르는 질의는 필터가 무시된다', ...)
```

## 로그인 · 비밀번호 규칙 (2026-12-19, 03-decisions 13-272 · review R-222)

로그인 · 비밀번호 규칙을 요약한 표다. **실제 값은 "구현 위치" 의 파일에만 정의한다** — 이 표는 위치만 참조하므로 값이 이중으로 관리되지 않는다. 숫자를 기재하는 줄은 최소 길이 하나이며, 테스트(`tests/arch/auth-policy.test.ts`)가 코드의 값과 맞댄다. "구현 위치" 열의 파일이 옮겨지거나 사라지면 같은 테스트가 실패한다.

| 항목 | 현재 값 | 구현 위치(파일) | 테스트 |
|---|---|---|---|
| 최소 길이 | 15자(기본값) — 새로 정하거나 변경할 때. 관리자 설정 "접속 보안" 탭에서 8 ~ 64자로 바꾼다(`access_security` 수정 권한, 변경 사유 · 변경 이력, 2026-12-22 13-338). 하한 8자의 근거는 NIST SP 800-63B-4 — 비밀번호가 유일한 인증 수단이면 15자, 다중 인증의 한 요소일 때 8자. K-ITAM 로그인은 비밀번호만 쓰므로 **15 미만은 NIST 단일 인증 기준보다 짧다** — 낮추는 판단은 설치처 관리자가 한다. 값을 올려도 기존 비밀번호는 다음 변경 때까지 그대로 들어온다(13-306 ①). 로그인은 하한과 같은 8자 — 8자 미만이면 맞춰 보지도 않고 틀린 비밀번호와 같은 답(03-flows 1 "비밀번호 길이") | `core/domain/access/password.ts` · `core/app/settings/password-length.ts` · `lib/auth.ts` | `core/domain/access/password.test.ts` · `tests/app/password-length.db.test.ts` |
| 조합(대소문자 · 숫자 · 특수문자) | 요구하지 않음 — 아래 "강제하지 않는 근거" | — | — |
| 흔한 · 유출된 비밀번호 거절 | 저장할 때 내장 목록(06-tech-choices "흔한 · 유출된 비밀번호 목록")과 대소문자 무시 · 통째로 맞대 거절 — 2026-12-22 13-305 · 03-flows 1 "비밀번호 변경" | `core/domain/access/password-list.ts` · `core/domain/access/common-passwords.ts` · `lib/auth.ts` | `core/domain/access/password.test.ts` · `tests/app/password-rules.db.test.ts` |
| 주기적 변경 | 강제하지 않음 — 아래 "강제하지 않는 근거" | — | — |
| 임시 비밀번호 | 무작위 값을 화면 · 터미널에 한 번만 보이고 저장하지 않음, 첫 로그인 때 변경 강제(`mustChangePassword`) — 03-flows 22 권한 부여 · 19 서버 명령 | `core/app/access/admin.ts` · `core/app/access/recover.ts` | `tests/app/permissions.db.test.ts` · `tests/app/disposal.db.test.ts` |
| 해시 | scrypt, 매개변수를 해시에 기재하는 형식 · 로그인 성공 때 목표 값으로 다시 저장 · 동시 계산 상한 — 05-operations "환경과 비밀" 의 "비밀번호 해시" | `lib/password.ts` · `core/app/access/rehash.ts` | `tests/app/password-hash.test.ts` · `tests/app/password-rehash.db.test.ts` |
| 로그인 시도 제한 | IP 당 시도 간격 · 같은 IP 연속 시도면 자동 차단 — 03-flows 1 "로그인 속도" · 3 | `core/domain/access/limits.ts` · `lib/auth.ts` · `proxy.ts` · `core/app/access/burst.ts` | `tests/arch/rate-limit.test.ts` |
| 세션 | 유휴 · 최대 시간 · 비밀번호 변경 때 다른 세션 종료 — 아래 "세션 정책" | `core/domain/auth/session.ts` · `lib/auth.ts` · `proxy.ts` | `core/domain/auth/session.test.ts` · `tests/app/session.db.test.ts` |
| 최고 관리자 제한 | 허용 IP 밖이면 비밀번호가 맞아도 거부, 새 기기면 알림 — 03-flows 1 · 2 | `core/app/access/guard.ts` · `core/app/access/sign-in.ts` · `proxy.ts` | `modules/ip-guard/tests/service.db.test.ts` · `e2e/access.spec.ts` |

**강제하지 않는 근거.** 조합 규칙 · 주기적 변경을 강제하지 않는다 — NIST SP 800-63B Rev.4 가 둘 다 하지 말 것을 권고하고, 길이(기본 15자, 관리자 설정 8 ~ 64자 — 13-338) · 흔한 · 유출된 비밀번호 거절 · 로그인 시도 제한 · 해시로 대신한다(2026-12-22 13-305 · 13-306 — P-43, `docs/survey/auth-policy-survey.md`).

## 세션 정책

| 항목 | 값 | 근거 |
|---|---|---|
| 세션 만료 | 8시간 — 로그인한 시각(`session.createdAt`)부터 집계한다 | 업무 시간 한 번 |
| 유휴 타임아웃 | 30분 — 활동은 5분 단위로 기록하므로 실제로는 25 ~ 30분 사이에 끊긴다 | 자리를 비운 채 열려 있지 않게 |
| 갱신 | 활동이 있으면 유휴 시간만 초기화. 8시간은 연장하지 않음. 사용자 조작이 아닌 자동 요청(주기적 새로 고침)은 활동으로 치지 않는다 | |
| 동시 세션 | 한 사람 한 세션 — 새로 로그인하면 다른 세션을 모두 끝낸다(같은 브라우저의 창 · 탭은 한 세션). 관리자 설정 접속 보안 탭 "멀티 디바이스" 를 켜면 등록된 기기마다 세션 하나이고, 패스키 + 기기 등록 키가 모두 맞아야 로그인된다(둘 다 계정에 묶음, 2026-12-23 03-decisions 13-348 · 리뷰 R-292). 켜고 끄기는 `access_security` 수정, 기기 등록 코드 발급 · 다른 사람의 등록 기기 보기 · 해제는 최고 관리자, 본인 기기 해제는 본인 | ISMS-P 2.6.3 동시 접속 제한 · 운영자 결정 |
| 비밀번호 변경 시 | 다른 세션 전부 종료 (`revokeOtherSessions: true`) | |
| 권한 변경 시 | 권한 그룹·개별 권한·공개 범위는 **다음 요청부터** 적용된다(요청마다 읽는다). 최고 관리자 지정·해제 때만 그 사용자의 세션 전부 종료 | 변경된 권한이 즉시 적용되어야 함 |
| 퇴사 처리 시 | 그 사용자의 세션 전부 종료 | |

넣는 곳은 둘이다(2026-11-24 05-questions U6-4 — 앞의 예시 `expiresIn: 8시간 · updateAge: 30분` 은 쓰는 동안 8시간을 계속 밀어 위 표와 불일치했다. 기획의 잘못이다).

| 정책 | 적용 위치 | 방법 |
|---|---|---|
| 유휴 30분 | `lib/auth.ts` 의 Better Auth `session` | 만료를 30분으로 두고, 쓰는 동안 5분마다 한 번 민다(DB 쓰기도 5분에 한 번) |
| 8시간 | `proxy.ts` — 요청마다 세션을 읽는 한 곳 | `getSession` 뒤에 `session.createdAt` 이 8시간을 넘었으면 그 세션을 삭제하고 로그인 화면으로 보낸다(api 는 401). 판정은 `core/domain/auth/session.ts` 의 순수 함수 하나 |
| 자동 요청 | 그 요청을 만드는 곳 | `getSession({ query: { disableRefresh: true } })` — 지금은 그런 요청이 없다 |

```ts
// lib/auth.ts
session: {
  expiresIn: SESSION_IDLE_SEC,   // 60 * 30
  updateAge: SESSION_TOUCH_SEC,  // 60 * 5
},

// core/domain/auth/session.ts — 라이브러리 없이(절대 규칙 5)
export const SESSION_MAX_MS = 8 * 60 * 60 * 1000
export const isSessionTooOld = (createdAt: Date, now: Date) => now.getTime() - createdAt.getTime() >= SESSION_MAX_MS
```

**끊긴 뒤의 응답**(2026-11-24, U-6a). 세션이 없거나 끊긴 요청은 화면이면 로그인 화면으로 보내고, **api 면 401** 과 `{ code: "SIGN_IN_REQUIRED" }` 를 준다 — 유휴로 끊겼든 8시간으로 끊겼든, 처음부터 로그인하지 않았든 같다(전에는 api 도 로그인 화면으로 보냈다). 8시간으로 끊으면 그 세션 줄을 삭제하고 쿠키도 삭제하라고 답한다.

**쿠키도 함께 민다.** 세션 쿠키의 수명도 30분이다. Better Auth 가 5분마다 세션을 밀며 쿠키를 다시 쓰면 `proxy.ts` 가 그 `Set-Cookie` 를 응답에 그대로 싣는다 — 싣지 않으면 DB 의 세션은 살아 있는데 브라우저 쿠키가 처음 30분에 사라져, 쓰는 중에 로그아웃된다.

**배포할 때 남은 세션을 따로 삭제하지 않는다.** 지금 쓰는 7일짜리 세션은 로그인한 지 8시간이 넘었으므로 다음 요청에서 8시간 판정이 끊는다 — 모두 한 번 다시 로그인한다.

### 변경 api 는 같은 출처만 (2026-11-29, 03-decisions 13-46 · 05-questions SA-2 (가))

세션 쿠키는 `SameSite=Lax` · `HttpOnly` · 운영에서 `Secure` · 호스트 전용이다(Better Auth 기본값, `lib/auth.ts` 가 변경하지 않는다). 그래서 **다른 사이트**에서 보낸 변경 요청에는 쿠키가 실리지 않는다. 하지만 `Lax` 는 **같은 사이트의 다른 출처**(같은 등록 도메인 아래 다른 웹 서비스 · 같은 서버의 다른 포트)는 차단하지 않는다. 운영 접속이 회사 도메인 아래 이름이 되면서(2026-12-16, 03-decisions 13-243 — 그 전에는 hosts 의 `asset.internal`) **같은 회사 도메인의 다른 사내 서비스가 같은 사이트**가 된다. 열린 포트는 443 하나지만 그 서비스들은 우리가 선택하지 않는다. 그래서 배포 구조에 기대지 않고 한 겹 더 둔다.

| 항목 | 값 |
|---|---|
| 대상 | `/api/*` 의 `POST` · `PUT` · `PATCH` · `DELETE`. `/api/auth/*` 는 제외하고 — Better Auth 가 자기 경로의 변경 요청에 `Origin` 을 이미 본다(끄는 설정 없음) |
| 통과 | `Sec-Fetch-Site` 가 `same-origin` 또는 `none` 이거나, `Origin` 이 원장 주소(`BETTER_AUTH_URL` 의 출처)와 같을 때 |
| 막힘 | 위가 아니면 403 · `{ code: "CROSS_ORIGIN", message }` — 본문에 이유를 기재한다. 둘 다 없는 요청(브라우저가 아닌 호출)도 차단한다 |
| 넣는 곳 | `proxy.ts` — 세션을 읽기 **전**(자동 차단 IP · 로그인 몰림 검사 뒤). 판정은 `core/domain/auth/origin.ts` 의 순수 함수 하나(절대 규칙 5) |
| 조회 | `GET` · `HEAD` · `OPTIONS` 는 보지 않는다 — 상태를 변경하지 않는다 |

- **브라우저 밖에서 원장의 변경 api 를 호출하는 곳은 없다**(2026-11-29 확인) — 배포 스크립트 · 예약 작업 · 복구 명령은 api 를 거치지 않고 DB 를 직접 쓴다(`scripts/*.ts`). 앞으로 그런 호출을 만들면 `Origin` 을 싣거나 이 표를 먼저 수정한다.
- **`Sec-Fetch-Site: same-site` 는 통과시키지 않는다** — 차단하려는 것이 바로 같은 사이트의 다른 출처다.
- **테스트** — e2e 의 api 호출은 브라우저가 아니라 `Origin` · `Sec-Fetch-Site` 를 싣지 않는다. Playwright 설정이 원장 주소를 `Origin` 으로 싣는다. 테스트 안에서 따로 만드는 묶음도 이 값을 물려받지만, `extraHTTPHeaders` 를 스스로 주면 설정 값이 통째로 덮이므로 `Origin` 을 함께 싣는다(rulebook 05-test).

## ISMS-P 관점

2.6 접근통제에서 요구하는 것은 **권한 부여 기준이 문서로 있고, 그대로 적용되며, 변경이 기록되는 것**이다. 이 문서가 기준이고, `core/domain/auth/policy.ts` 가 적용이며, `permission_change` 테이블이 기록이다.

권한을 변경할 때마다 `permission_change` 에 누가·언제·무엇을·왜 변경했는지 남긴다 — 최고 관리자 지정, 그룹 소속, 그룹 구성, 개별 권한, 정보 공개 범위 모두. **사유는 필수**다. 보관 5년.

**권한 검토 증적(2.5.5).** 최고 관리자 설정의 "실제 권한 내보내기" 가 사람마다 실제 권한과 그 근거(권한 그룹 · 개별 추가 · 관리 책임자)를 CSV 로 내려준다. 연 1회 검토 때 이 파일을 증적으로 남긴다.

## 앞으로 — 기계용 접근 (2026-12-22, 03-decisions 13-330)

> **지금은 열지 않는다.** 다른 시스템이 자료를 읽는 길은 사람이 다운로드하는 즉시 내보내기 · 월간 묶음뿐이다. 운영 설치처의 실제 요구가 생기면 이 절의 규칙대로 설계하고 결정 보드로 묻는다.

| 규칙 | 내용 | 이유 |
|---|---|---|
| 읽기 전용 | 토큰으로는 조회만 한다. 변경 api 는 지금처럼 세션 · 같은 출처 요청만 받는다 | 변경까지 열면 위조 요청 방어(13-46)를 다시 설계해야 한다 |
| 발급자 | 최고 관리자만 발급 · 폐기한다. 권한 항목으로 나눠 주지 않는다 | 토큰은 사람이 아니라 계정 관리(2.5.x) 대상이 늘어나는 것이다 |
| 대상 한정 | 토큰마다 읽을 대상(자산 · 계정 등)을 정한다. 전체 읽기 토큰은 두지 않는다 | 새어도 피해 범위를 좁힌다 |
| 만료 필수 | 만료일 없는 토큰은 없다. 최대 1년, 정기 점검에 만료 확인 줄 | 잊힌 토큰이 남지 않게 |
| 원문 한 번 | 원문은 발급 때 한 번만 보이고 DB 에는 해시만 둔다 | 비밀번호와 같은 기준(절대 규칙 9) |
| 사용 기록 | 사용마다 토큰 · 대상 · 건수 · 출처 IP 를 남기고 변경 이력과 같은 기간 보관한다 | 2.9.4 접속기록 |
| 객체 단위 인가 | 조회 · 수정 · 첨부 다운로드 · 내보내기 네 지점에 **다섯째 지점**으로 더한다 | 절대 규칙 7 |
| 공개 범위 | 개인정보 칸은 정보 공개 범위 규칙을 그대로 따른다. 토큰은 사람보다 넓게 보지 않는다 | dto 규칙(절대 규칙 2) |

## 앞으로 — 커스텀 권한과 다중 그룹

> **2026-11-23 에 적용했다**(03-decisions U-7). 위 "사용자 종류" 가 그 결과다. 금지 규칙을 두지 않아 아래 "다중 그룹의 충돌 규칙" 은 필요 없어졌다 — 권한은 더하기만 한다. 아래 글은 설계 근거로 남긴다.

역할 세 개(`USER` / `ADMIN` / `SUPERADMIN`)는 지금 규모에 맞는 선택이다. 조회·수정·삭제를 자리마다 켜고 끄는 **커스텀 권한**과, 권한 묶음을 여러 사람에게 **한 번에 주는 그룹**은 나중에 만든다. 그때 이 절을 먼저 읽는다.

### 지금 구조가 그 길을 막지 않는다

권한 판정이 들어가는 **40군데가 전부 `core/domain/auth/policy.ts` 의 `can*` 함수를 거친다.** service·api·화면에서 `ctx.role` 을 직접 보는 곳은 없다.

| | 커스텀 권한으로 갈 때 |
|---|---|
| `policy.ts` 안쪽 | 변경된다 — `isAdminOrSuperadmin(ctx)` 대신 "권한 집합에 `cost:read` 가 있나" |
| 호출부 40군데 | **안 변경된다** — `canSeeCost(ctx)` 그대로 |
| `Role` 타입 | 없어지거나 기본 템플릿 이름으로 남는다 |

함수 이름이 사실상 권한 코드다. `canSeeCost` → `cost:read`, `canManageCost` → `cost:write` 로 그대로 옮겨진다.

### 지금부터 지킬 세 가지

**1. `ctx.role` 은 `policy.ts` 에서만 읽는다.** 한 군데라도 새면 나중에 그 코드만 역할 체계에 남아 따로 수정해야 한다. `tests/arch/policy.test.ts` 가 이것을 집계한다.

**2. `can*` 은 동기 함수로 유지한다.** 커스텀 권한은 사용자의 권한 집합을 DB 에서 읽어야 하는데, `can*` 을 비동기로 변경하면 호출부 40군데가 전부 `await` 가 되고 호출 모양이 깨진다. 대신 `requireCtx()` 가 세션을 읽을 때 권한 집합을 함께 읽어 `Ctx` 에 담는다. 판정은 메모리에서 끝난다.

**3. 범위는 권한과 다른 축이다.** "비용을 볼 수 있다" 는 권한이고 "본인에게 할당된 것만" 은 범위다. 범위는 service 가 질의에서 좁힌다(`listAccounts` 가 `personId` 로 `where` 를 좁히는 방식). 권한 이름에 범위를 섞으면 조합이 폭발한다 — `cost:read:own` `cost:read:team` `cost:read:all` 로 늘어나는 길을 차단한다.

### 어려울 곳

**권한 검토(2.5.5)가 어려워진다.** 역할 세 개일 때는 "누가 무엇을 할 수 있나" 가 표 한 장이다. 다중 그룹에 개별 예외가 붙으면 아무도 모르는 상태가 된다. 그래서 **유효 권한 미리보기**가 편의 기능이 아니라 필수다 — 그 사람이 지금 실제로 할 수 있는 것을 합집합으로 계산해 보여주고, 그 화면을 연 1회 검토 증적으로 내보낸다.

**다중 그룹의 충돌 규칙.** 한 그룹은 허용, 다른 그룹은 금지일 때 **금지가 이긴다.** 그러면 UX 가 "어느 그룹이 막고 있는지" 를 짚어줘야 한다 — 이유를 못 보면 운영자가 추적할 수 없고, 결국 모두에게 전체 권한을 주는 쪽으로 흐른다.

**구조 그림은 실제로 설계할 때 그린다.** 지금 그리면 아직 정해지지 않은 것까지 그림이 확정해버린다.

## 보안 요구사항 추적표 (2026-12-26, 03-decisions 13-293 · review R-247)

보안 요구사항마다 **어디서 정했고 · 어디서 지키고 · 어느 테스트가 지키는지** 를 한 장으로 보는 자리다(ISMS-P 2.8.2 보안 요구사항 검토 및 테스트 [불확실 — 번호 · 이름은 2차 자료 기준] 증적). 값은 여기에 중복 기재하지 않고 "정의 위치" 만 참조한다. 줄마다 테스트 파일이 하나 이상이며, 테스트(`tests/arch/security-trace.test.ts`)가 백틱으로 적은 경로가 모두 저장소에 있는지와 절대 규칙 1 ~ 10 이 모두 줄로 있는지 확인한다 — 파일을 옮기거나 삭제하면 이 표도 수정해야 한다.

| 요구사항 | 정의 위치 | 구현 위치 | 테스트 파일 |
|---|---|---|---|
| 절대 규칙 1 — 화면과 api 는 Prisma 를 직접 호출하지 않고 service 를 거친다 | `CLAUDE.md` · `docs/design/04-architecture.md` | `modules/index.ts` · `modules/lifecycle/service.ts`(모듈마다 같은 형식) | `tests/arch/layer.test.ts` · `tests/arch/authz.test.ts` |
| 절대 규칙 2 — 서버가 화면으로 보내는 값은 dto 에 기재한 필드만 | `CLAUDE.md` · 이 문서 "dto 가 거르는 것" · "정보 공개 범위" | `modules/lifecycle/dto.ts` · `modules/lifecycle/visibility.ts` · `core/domain/auth/visibility.ts` | `tests/arch/visibility.test.ts` · `tests/app/visibility.db.test.ts` · `core/domain/auth/visibility.test.ts` |
| 절대 규칙 3 — 모듈은 낮은 층만, 상대 모듈은 reads.ts · ui.ts 로만 | `CLAUDE.md` · `docs/rulebook/01-structure.md` | `modules/index.ts` | `tests/arch/layer.test.ts` · `tests/arch/dead-files.test.ts` |
| 절대 규칙 4 — core 는 modules/index.ts 외에 모듈을 import 하지 않는다 | `CLAUDE.md` · `docs/rulebook/01-structure.md` | `modules/index.ts` | `tests/arch/layer.test.ts` |
| 절대 규칙 5 — core/domain 은 외부 라이브러리를 import 하지 않는다 | `CLAUDE.md` · `docs/design/04-architecture.md` | `core/domain/auth/session.ts` · `core/domain/auth/origin.ts` | `tests/arch/layer.test.ts` |
| 절대 규칙 6 — service 함수 하나가 트랜잭션 하나, 상태 변경과 이력을 같은 경계에 | `CLAUDE.md` · `docs/rulebook/03-service.md` | `modules/lifecycle/service.ts`(모듈마다 같은 형식) · `core/infra/db.ts` | `tests/arch/service.test.ts` |
| 절대 규칙 7 — 조회 · 수정 · 첨부 다운로드 · 내보내기 네 지점의 객체 단위 인가 | `CLAUDE.md` · 이 문서 "객체 단위 인가 — 네 지점" · "내려받기 지점" | `core/domain/auth/policy.ts` | `tests/arch/authz.test.ts` · `tests/arch/policy.test.ts` · `tests/arch/route.test.ts` · `core/domain/auth/policy.test.ts` |
| 절대 규칙 8 — 출처 IP 는 nginx 가 덮어쓴 X-Real-IP 만 | `CLAUDE.md` · `docs/design/05-operations.md` "nginx 설정에서 중요한 줄" | `core/http/client-ip.ts` · `deploy/nginx/templates/default.conf.template` | `tests/arch/ip.test.ts` · `tests/arch/deploy.test.ts` |
| 절대 규칙 9 — 애플리케이션 로그에 세션 토큰 원문 · 비밀번호 · 이름 · 이메일을 남기지 않는다(`login_log.attemptedId` 는 1년 뒤 삭제) | `CLAUDE.md` · `docs/rulebook/03-service.md` "로그" | `core/infra/log.ts` | `core/infra/log.test.ts` · `tests/arch/jobs.test.ts` |
| 절대 규칙 10 — 스키마를 변경하면 마이그레이션을 만들고 DB 에 직접 SQL 을 치지 않는다 | `CLAUDE.md` · `docs/rulebook/02-data.md` | `prisma/schema` · `prisma/migrations` | `tests/arch/migration.test.ts` · `tests/arch/supply-chain.test.ts` |
| 객체 단위 인가 — 다운로드 지점(첨부 · 내보내기) | 이 문서 "내려받기 지점" | `core/domain/auth/policy.ts` | `tests/arch/authz.test.ts` |
| 정보 공개 범위 — 숨긴 정보는 dto · 필터에서 빠진다 | 이 문서 "정보 공개 범위" · "dto 가 거르는 것" | `core/domain/auth/visibility.ts` · `modules/lifecycle/visibility.ts` | `tests/arch/visibility.test.ts` · `tests/app/visibility.db.test.ts` |
| 로그인 · 비밀번호 규칙 | 이 문서 "로그인 · 비밀번호 규칙" | `lib/auth.ts` · `core/domain/access/password.ts` | `tests/arch/auth-policy.test.ts` · `core/domain/access/password.test.ts` |
| 세션 정책 — 유휴 30분 · 최대 8시간 · 동시 세션 | 이 문서 "세션 정책" | `core/domain/auth/session.ts` · `lib/auth.ts` · `proxy.ts` | `core/domain/auth/session.test.ts` · `tests/app/session.db.test.ts` · `tests/app/multi-device.db.test.ts` |
| 변경 api 는 같은 출처만 | 이 문서 "변경 api 는 같은 출처만" | `core/domain/auth/origin.ts` · `proxy.ts` | `core/domain/auth/origin.test.ts` |

- **결과 기록.** 테스트 결과는 지금처럼 PR 리뷰 본문의 검증 표(CI · 충돌)가 남긴다. GitHub Actions 실행 기록이 얼마 동안 보관되는지는 이 저장소 설정에서 확인하지 않았다 [불확실 — 저장소 설정 화면에서 확인 필요].
- **운영과 같은 환경의 취약점 점검**은 이 표가 아니라 03-decisions 13-308(운영 전 · 매년 전체 점검 · 변경마다 자동 웹 점검)이 맡는다.
- 새 보안 요구사항을 정하면 이 표에 줄을 더하고 테스트 파일을 함께 기재한다. 테스트가 없는 줄은 두지 않는다(13-293 ②).
