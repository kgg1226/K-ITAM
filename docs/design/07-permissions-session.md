# 07 권한 — 로그인과 세션

> v1.3 · 2026-12-31 · 요청 입구 검사의 적용 범위(03-decisions 13-420). v1.2 로그인 뒤 이동할 화면(13-403). v1.1 · 2026-12-29 · 문체 정리(03-decisions 13-384) · `07-permissions.md` 에서 분리했다(03-decisions 13-382). 다른 절의 위치는 그 문서의 "문서 구성" 표에 있다.

## 로그인 · 비밀번호 규칙 (2026-12-19, 03-decisions 13-272 · review R-222)

로그인 · 비밀번호 규칙을 요약한 표다. **실제 값은 "구현 위치" 의 파일에만 정의한다** — 이 표는 위치만 참조하므로 값이 이중으로 관리되지 않는다. 숫자를 기재하는 줄은 최소 길이 하나이며, 테스트(`tests/arch/auth-policy.test.ts`)가 코드의 값과 대조한다. "구현 위치" 열의 파일이 옮겨지거나 사라지면 같은 테스트가 실패한다.

| 항목 | 현재 값 | 구현 위치(파일) | 테스트 |
|---|---|---|---|
| 최소 길이 | 15자(기본값) — 새로 정하거나 변경할 때. 관리자 설정 "접속 보안" 탭에서 8 ~ 64자로 바꾼다(`access_security` 수정 권한, 변경 사유 · 변경 이력, 2026-12-22 13-338). 하한 8자의 근거는 NIST SP 800-63B-4 — 비밀번호가 유일한 인증 수단이면 15자, 다중 인증의 한 요소일 때 8자. K-ITAM 로그인은 비밀번호만 쓰므로 **15 미만은 NIST 단일 인증 기준보다 짧다** — 낮추는 판단은 설치처 관리자가 한다. 값을 올려도 기존 비밀번호는 다음 변경 때까지 그대로 로그인할 수 있다(13-306 ①). 로그인은 하한과 같은 8자 — 8자 미만이면 대조하지도 않고 틀린 비밀번호와 같은 답(03-flows 1 "비밀번호 길이") | `core/domain/access/password.ts` · `core/app/settings/password-length.ts` · `lib/auth.ts` | `core/domain/access/password.test.ts` · `tests/app/password-length.db.test.ts` |
| 조합(대소문자 · 숫자 · 특수문자) | 요구하지 않음 — 아래 "강제하지 않는 근거" | — | — |
| 흔한 · 유출된 비밀번호 거절 | 저장할 때 내장 목록(06-tech-choices "흔한 · 유출된 비밀번호 목록")과 대소문자 무시 · 통째로 대조하여 거절 — 2026-12-22 13-305 · 03-flows 1 "비밀번호 변경" | `core/domain/access/password-list.ts` · `core/domain/access/common-passwords.ts` · `lib/auth.ts` | `core/domain/access/password.test.ts` · `tests/app/password-rules.db.test.ts` |
| 주기적 변경 | 강제하지 않음 — 아래 "강제하지 않는 근거" | — | — |
| 임시 비밀번호 | 무작위 값을 화면 · 터미널에 한 번만 보이고 저장하지 않음, 첫 로그인 때 변경 강제(`mustChangePassword`) — 03-flows 22 계정 생성 · 4 최고 관리자 이관 · 19 서버 명령 | `core/app/access/admin.ts` · `core/app/access/recover.ts` | `tests/app/permissions.db.test.ts` · `tests/app/disposal.db.test.ts` |
| 해시 | scrypt, 매개변수를 해시에 기재하는 형식 · 로그인 성공 때 목표 값으로 다시 저장 · 동시 계산 상한 — 05-operations "환경과 비밀" 의 "비밀번호 해시" | `lib/password.ts` · `core/app/access/rehash.ts` | `tests/app/password-hash.test.ts` · `tests/app/password-rehash.db.test.ts` |
| 로그인 시도 제한 | IP 당 시도 간격 · 같은 IP 연속 시도면 자동 차단 — 03-flows 1 "로그인 속도" · 3 | `core/domain/access/limits.ts` · `lib/auth.ts` · `proxy.ts` · `core/app/access/burst.ts` | `tests/arch/rate-limit.test.ts` |
| 세션 | 유휴 · 최대 시간 · 비밀번호 변경 때 다른 세션 종료 — 아래 "세션 정책" | `core/domain/auth/session.ts` · `lib/auth.ts` · `proxy.ts` | `core/domain/auth/session.test.ts` · `tests/app/session.db.test.ts` |
| 최고 관리자 제한 | 허용 IP 밖이면 비밀번호가 맞아도 거부, 새 기기면 알림 — 03-flows 1 · 2 | `core/app/access/guard.ts` · `core/app/access/sign-in.ts` · `proxy.ts` | `modules/ip-guard/tests/service.db.test.ts` · `e2e/access.spec.ts` |

**강제하지 않는 근거.** 조합 규칙 · 주기적 변경을 강제하지 않는다 — NIST SP 800-63B Rev.4 가 둘 다 하지 말 것을 권고하고, 길이(기본 15자, 관리자 설정 8 ~ 64자 — 13-338) · 흔한 · 유출된 비밀번호 거절 · 로그인 시도 제한 · 해시로 대신한다(2026-12-22 13-305 · 13-306 — P-43, `docs/survey/auth-policy-survey.md`).

## 세션 정책

| 항목 | 값 | 근거 |
|---|---|---|
| 세션 만료 | 8시간 — 로그인한 시각(`session.createdAt`)부터 집계한다 | 업무 시간 한 번 |
| 유휴 타임아웃 | 30분 — 활동은 5분 단위로 기록하므로 실제로는 25 ~ 30분 사이에 만료된다 | 이석 중에 열려 있지 않게 |
| 갱신 | 활동이 있으면 유휴 시간만 초기화. 8시간은 연장하지 않음. 사용자 조작이 아닌 자동 요청(주기적 새로 고침)은 활동으로 치지 않는다 | |
| 동시 세션 | 한 사람 한 세션 — 새로 로그인하면 다른 세션을 모두 끝낸다(같은 브라우저의 창 · 탭은 한 세션). 관리자 설정 접속 보안 탭 "멀티 디바이스" 를 켜면 등록된 기기마다 세션 하나이고, 패스키 + 기기 등록 키가 모두 맞아야 로그인된다(둘 다 계정에 묶음, 2026-12-23 03-decisions 13-348 · 리뷰 R-292). 켜고 끄기는 `access_security` 수정, 기기 등록 코드 발급 · 다른 사람의 등록 기기 보기 · 해제는 최고 관리자, 본인 기기 해제는 본인 | ISMS-P 2.6.3 동시 접속 제한 · 운영자 결정 |
| 비밀번호 변경 시 | 다른 세션 전부 종료 (`revokeOtherSessions: true`) | |
| 권한 변경 시 | 권한 그룹·개별 권한·공개 범위는 **다음 요청부터** 적용된다(요청마다 읽는다). 최고 관리자 지정·해제 때만 그 사용자의 세션 전부 종료 | 변경된 권한이 즉시 적용되어야 함 |
| 퇴사 처리 시 | 그 사용자의 세션 전부 종료 | |

넣는 곳은 둘이다(2026-11-24 05-questions U6-4 — 앞의 예시 `expiresIn: 8시간 · updateAge: 30분` 은 쓰는 동안 8시간을 계속 연장해 위 표와 불일치했다. 기획의 잘못이다).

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

**만료된 뒤의 응답**(2026-11-24, U-6a). 세션이 없거나 만료된 요청은 화면이면 로그인 화면으로 보내고, **api 면 401** 과 `{ code: "SIGN_IN_REQUIRED" }` 를 준다 — 유휴로 만료됐든 8시간으로 만료됐든, 처음부터 로그인하지 않았든 같다(전에는 api 도 로그인 화면으로 보냈다). 8시간으로 만료하면 그 세션 줄을 삭제하고 쿠키도 삭제하라고 답한다.

**로그인한 뒤 표시할 화면**(2026-12-31, 03-decisions 13-403 · 리뷰 R-356). 화면 요청을 로그인 화면으로 보낼 때 요청한 경로와 질의를 `?next=` 로 전달하고, 로그인에 성공하면 그 주소를 연다. 비밀번호 · 회사 계정 · 기기 확인에 모두 적용한다.

| 항목 | 규칙 |
|---|---|
| 허용 | 같은 사이트의 화면 경로(`/{언어}/…`) |
| 거부 | 다른 출처의 주소 · `//` 로 시작하는 값 · 역슬래시와 제어 문자 · 경로의 `%2f` · `%5c` · `/api/` · 로그인 · 기기 등록 · 비밀번호 변경 화면 · 2,000자를 초과하는 값. 거부하면 대시보드를 연다 |
| 권한 | 이동한 화면이 객체 단위 인가를 다시 확인한다. 다른 계정으로 로그인해 권한이 없으면 404 화면이다 |
| 적용하지 않는 경우 | 로그아웃 · 비밀번호 강제 변경 · 기기 등록 뒤에는 대시보드를 연다 |

**쿠키도 함께 민다.** 세션 쿠키의 수명도 30분이다. Better Auth 가 5분마다 세션을 밀며 쿠키를 다시 쓰면 `proxy.ts` 가 그 `Set-Cookie` 를 응답에 그대로 포함한다 — 포함하지 않으면 DB 의 세션은 유효한데 브라우저 쿠키가 처음 30분에 사라져, 쓰는 중에 로그아웃된다.

**배포할 때 남은 세션을 따로 삭제하지 않는다.** 지금 쓰는 7일짜리 세션은 로그인한 지 8시간이 넘었으므로 다음 요청에서 8시간 판정이 세션을 종료한다 — 모두 한 번 다시 로그인한다.

### 요청 입구 검사의 적용 범위 (2026-12-31, 03-decisions 13-420 · 리뷰 R-376)

IP 자동 차단 · 허용 IP · 세션의 8시간 제한 · 비밀번호 변경 강제 · 꺼진 기능의 404 는 모두 `proxy.ts` 한 곳에서 검사한다. 이 검사를 거치지 않는 주소가 있으면 다섯 규칙이 함께 적용되지 않으므로, 적용 범위를 다음과 같이 정한다.

| 항목 | 규칙 |
|---|---|
| 대상 | 화면과 api 의 모든 주소 |
| 제외 | Next.js 가 제공하는 정적 파일과 `favicon.ico`. 제외할 파일은 이름으로 지정하고, 새로 추가할 때는 이 표를 먼저 수정한다 |
| 언어 | 주소의 첫 경로가 지원하는 언어(`ko`)가 아니면 404 로 응답하고 화면의 자료를 조회하지 않는다. 적용 범위의 설정에 오류가 있어도 자료가 표시되지 않도록 하는 두 번째 확인이다 |
| 확인 | 구조 테스트가 `app` 의 모든 화면 · api 주소가 대상에 포함되는지 확인하고, 운영 빌드에 요청을 보내는 테스트가 다섯 규칙의 적용을 확인한다 |

### 변경 api 는 같은 출처만 (2026-11-29, 03-decisions 13-46 · 05-questions SA-2 (가))

세션 쿠키는 `SameSite=Lax` · `HttpOnly` · 운영에서 `Secure` · 호스트 전용이다(Better Auth 기본값, `lib/auth.ts` 가 변경하지 않는다). 그래서 **다른 사이트**에서 보낸 변경 요청에는 쿠키가 포함되지 않는다. 하지만 `Lax` 는 **같은 사이트의 다른 출처**(같은 등록 도메인 아래 다른 웹 서비스 · 같은 서버의 다른 포트)는 차단하지 않는다. 운영 접속이 회사 도메인 아래 이름이 되면서(2026-12-16, 03-decisions 13-243 — 그 전에는 hosts 의 `asset.internal`) **같은 회사 도메인의 다른 사내 서비스가 같은 사이트**가 된다. 열린 포트는 443 하나지만 그 서비스들은 우리가 선택하지 않는다. 그래서 배포 구조에 기대지 않고 한 겹 더 둔다.

| 항목 | 값 |
|---|---|
| 대상 | `/api/*` 의 `POST` · `PUT` · `PATCH` · `DELETE`. `/api/auth/*` 는 제외하고 — Better Auth 가 자기 경로의 변경 요청에 `Origin` 을 이미 본다(끄는 설정 없음) |
| 통과 | `Sec-Fetch-Site` 가 `same-origin` 또는 `none` 이거나, `Origin` 이 원장 주소(`BETTER_AUTH_URL` 의 출처)와 같을 때 |
| 막힘 | 위가 아니면 403 · `{ code: "CROSS_ORIGIN", message }` — 본문에 이유를 기재한다. 둘 다 없는 요청(브라우저가 아닌 호출)도 차단한다 |
| 넣는 곳 | `proxy.ts` — 세션을 읽기 **전**(자동 차단 IP · 로그인 몰림 검사 뒤). 판정은 `core/domain/auth/origin.ts` 의 순수 함수 하나(절대 규칙 5) |
| 조회 | `GET` · `HEAD` · `OPTIONS` 는 보지 않는다 — 상태를 변경하지 않는다 |

- **브라우저 밖에서 원장의 변경 api 를 호출하는 곳은 없다**(2026-11-29 확인) — 배포 스크립트 · 예약 작업 · 복구 명령은 api 를 거치지 않고 DB 를 직접 쓴다(`scripts/*.ts`). 앞으로 그런 호출을 만들면 `Origin` 을 포함하거나 이 표를 먼저 수정한다.
- **`Sec-Fetch-Site: same-site` 는 통과시키지 않는다** — 차단하려는 것이 바로 같은 사이트의 다른 출처다.
- **테스트** — e2e 의 api 호출은 브라우저가 아니라 `Origin` · `Sec-Fetch-Site` 를 포함하지 않는다. Playwright 설정이 원장 주소를 `Origin` 으로 포함한다. 테스트 안에서 따로 만드는 묶음도 이 값을 상속하지만, `extraHTTPHeaders` 를 스스로 주면 설정 값 전체를 덮어쓰므로 `Origin` 을 함께 포함한다(rulebook 05-test).
