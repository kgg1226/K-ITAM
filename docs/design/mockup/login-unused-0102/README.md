# 오래 로그인하지 않은 Google 계정 — 기준 그림과 구현 기준

> v1.0 · 2027-01-02 · 03-decisions 13-470 · 리뷰 R-436. 예시 데이터, Chromium 1280px. 왼쪽(붉은 점선)은 현재, 오른쪽(청록 실선)은 변경 후이며 테두리는 비교용 표시다. 디자인 합의 2027-01-02.

| 그림 | 위치 |
|---|---|
| `compare.png` | 자산 관리 › 소프트웨어 › 소프트웨어 계정 탭의 "확인 필요" |

동작 규칙은 `docs/flows/account-sync.md` "오래 로그인하지 않은 계정", 화면 규칙은 `docs/screens/account.md` 의 같은 이름의 줄, 컬럼은 `docs/design/02-data-model-people.md` `people_sync_seen` 과 `docs/design/02-data-model-account.md` `software_account` 에 있다. 이 문서에는 근거와 구현할 위치, 테스트 항목만 기재한다.

## 근거

- Google `users.list` 의 사용자 자료에 `lastLoginTime`(마지막 로그인) · `creationTime`(계정 생성)이 포함되어 있다([Directory API 사용자 자료](https://developers.google.com/workspace/admin/directory/reference/rest/v1/users)). 임직원 자동 반영이 이미 이 목록을 매일 조회하므로 요청과 권한이 추가되지 않는다.
- `lastLoginTime` 은 로그인한 시각이며 서비스를 사용한 시각이 아니다. 웹의 로그인은 기본 14일 뒤 만료되지만 휴대전화의 기본 앱은 만료되지 않는다([Google 세션 시간 안내](https://knowledge.workspace.google.com/admin/security/set-session-length-for-google-services)). 휴대전화 앱만 사용하는 사람은 계속 사용해도 날짜가 오래된 값일 수 있으므로 "미사용" 이라고 표시하지 않고 날짜의 사실만 표시하며, 자동으로 해제하지 않는다.
- Microsoft 365 의 마지막 로그인은 추가 권한과 유료 라이선스가 필요하므로 대상이 아니다.

## 구현할 위치

| 위치 | 변경 |
|---|---|
| `modules/directory/people-sync.ts` | `parseGoogleUsers` 가 두 시각을 읽는다. 1970-01-01 은 로그인 기록 없음이다 |
| `prisma/schema/directory.prisma` · `account.prisma` | `people_sync_seen` 에 `last_login_at` · `account_created_at`, `software_account` 에 `login_keep_until`(마이그레이션) |
| `modules/directory/reads.ts` | 이메일 목록으로 마지막 로그인 · 계정 생성 · 수집 시각을 조회하는 함수 |
| `modules/account/service.ts` | "확인 필요" 조건에 추가. 목록(`accountWhere`) · 필터 건수(`countAccountsByView`) · 정기 점검 건수(`countAccountReviewTx`)가 같은 조건을 사용한다. 대시보드의 "회수 대기 계정"(`countReclaimToday`)은 변경하지 않는다 |
| `modules/account/pages/account-rows.tsx` | 상태 태그, [계속 사용], ⋯ 메뉴 |

## 테스트 항목

- 경계: 마지막 로그인 90일 · 91일, 로그인 기록이 없는 계정의 생성 90일 · 91일, 두 시각을 모두 받지 못한 계정은 표시하지 않음.
- 제외: 휴직 · 퇴사, 관리 전용, 공용 계정, 공급자에서 정지된 계정, "연동에 없음" 인 할당, 해제된 할당, Google 과 연결하지 않은 플랜.
- 별칭 이메일과 연결을 기억한 이메일(`seat_sync_email_link`)로 찾은 사람. 이메일이 여러 개이면 가장 최근 로그인을 사용한다.
- [계속 사용]: 90일 뒤 다시 표시, 그 사이에 로그인하면 표시하지 않음, 같은 사람의 다른 Google 할당에도 적용, 권한이 없으면 403.
- 기능이 꺼져 있거나 수집에 실패한 날의 표시와 경과일.
- `cost` 조회 권한이 없는 계정의 응답에 월 금액이 포함되지 않음.
- e2e: 태그 · [계속 사용] · 건수 감소, 390px. ⋯ 의 링크가 Google 관리 화면의 사용자 목록을 새 탭으로 여는지 확인한다(주소는 구현할 때 실제 화면에서 확인).
