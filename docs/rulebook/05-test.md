# 05 테스트

## 무엇을 어디서

| 대상 | 위치 | DB | 언제 |
|---|---|---|---|
| 규칙 함수 (상태 전이, CIDR, 등급 산출) | 대상 옆 `*.test.ts` | 없음 | 저장할 때마다 |
| 층·import 규칙 · 표의 주인(스키마의 모든 모델이 모듈·core·공용 중 한 곳에, 모듈은 남의 표를 직접 만지지 않음 — `prisma.<표>` 든 트랜잭션의 `tx.<표>` 든. 예외는 자리(`파일#함수`)·접근·이유로 적고 상한 다섯, 모듈의 트랜잭션 클라이언트 이름은 `tx` — R-13) | `tests/arch/layer.test.ts` 외 | 없음 | 저장할 때마다 |
| 쓰기는 트랜잭션 안, 같은 경계에서 이력 (절대 규칙 6) | `tests/arch/service.test.ts` | 없음 | 저장할 때마다 |
| 날짜 자르기는 `core/domain/day.ts` 에서만 · `dayOf` 는 `@db.Date` 칸에만 · 칸으로 판정 못 한 인자는 위반(허용은 `파일#함수`·인자·이유로, 사라지면 빨강) | `tests/arch/day.test.ts` | 없음 | 저장할 때마다 |
| 공유 라벨·금액 표기는 한 곳 · service 이름 접두어 | `tests/arch/shared.test.ts` · `service.test.ts` | 없음 | 저장할 때마다 |
| 디자인 토큰 — 선언·리터럴 색·대문자 머리글·문서와 css 일치 | `tests/arch/design.test.ts` | 없음 | 저장할 때마다 |
| `[id]` 화면이 경로 값을 `uuidOr404` 로 받음 | `tests/arch/route.test.ts` | 없음 | 저장할 때마다 |
| 출처 IP 는 `core/http/client-ip.ts` 한 곳 · Better Auth 도 `X-Real-IP` (절대 규칙 8) | `tests/arch/ip.test.ts` | 없음 | 저장할 때마다 |
| 손으로 쓴 마이그레이션의 시각 칸은 `timestamp(3)` · 정정은 UTC 명시 · 표·칸·enum 값의 이름을 바꾸는 문장이 든 마이그레이션은 운영 전의 셋뿐 — 넷째는 실패, 목록의 줄은 까닭을 들고 실제로 이름을 바꿈 (R-19) | `tests/arch/migration.test.ts` | 없음 | 저장할 때마다 |
| `change_log` 예외 표가 03-service 목록과 같음 | `tests/arch/service.test.ts` | 없음 | 저장할 때마다 |
| CSV 가 바꾸는 열이 03-flows 14 의 표와 같음 · 사고·실사·CIA 는 빠짐 | `tests/arch/import-columns.test.ts` | 없음 | 저장할 때마다 |
| 객체 단위 인가 네 지점 — `[id]` 경로가 들여온 service 함수(import 문 전부, 셀 수 없는 모양은 위반)가 정책으로 막음 · 내려받기 지점이 07-permissions 표와 같고 파일보다 정책이 먼저 (절대 규칙 7) | `tests/arch/authz.test.ts` | 없음 | 저장할 때마다 |
| CSV 는 `core/domain/csv/write.ts` 로만 쓴다 | `tests/arch/csv.test.ts` | 없음 | 저장할 때마다 |
| 운영 Compose 는 nginx 443 만 연다 · nginx 세 줄(05-operations)·80 없음 · 워크플로에 앱 비밀 없음 · 헬스체크 공개·한 마디 · 운영 이미지에서 테스트 도구와 그 아래 주인 없는 패키지를 빌드 단계에서 지우고 `tsx`·Next 의 musl 바이너리는 남김, 읽히지 않는 gnu 판은 빌드 단계에서 지움, 기반 이미지는 둘 다 alpine(그 삭제와 musl 검사의 전제), `--omit=optional` 금지 (step-9, R-15) | `tests/arch/deploy.test.ts` | 없음 | 저장할 때마다 |
| 지은 운영 이미지에 주인 없는 패키지 0건 · `@next/swc-linux-*-musl` 있음 — 글자 검사로는 이미지 내용을 알 수 없어 **빌드가 스스로 세고 멈춘다** (R-15) | `Dockerfile` 빌드 단계 끝 | Docker | 이미지를 지을 때마다(배포 잡·로컬) |
| 배포가 끝나면 지난 이미지를 지움 — 남길 것은 상태 파일의 두 벌, 하나라도 비면 지우지 않음, 통째로 지우는 명령·강제 삭제 없음, 정리 실패가 배포 실패가 되지 않음 (R-16) · 문서만 바뀐 푸시는 배포하지 않음 — gate 가 푸시 전체를 판정 스크립트에 넘기고 release 가 그 답을 조건으로 검, 워크플로를 경로로 거르지 않음, 액션은 넷뿐 (R-17) | `tests/arch/deploy.test.ts` | 없음 | 저장할 때마다 |
| 배포를 건너뛸지 정하는 스크립트 — 문서는 `docs/**` 와 `*.md`, 푸시 전체, 이름 바꾸기는 옛 이름도 봄, 판정할 수 없으면 배포 (R-17). 임시 저장소에 커밋을 만들어 돌린다 | `tests/app/release-gate.test.ts` | 없음 (git) | 저장할 때마다 |
| 예약 작업이 05-operations 의 "스케줄 작업"·"보관 기간 정리 작업" 표와 같음 — 이름(양쪽), 도는 시각, 이름 겹침 없음, backup 컨테이너의 작업은 `deploy/backup/crontab` 과 · `slot.ts` 를 둔 모듈이 모두 `modules/index.ts` 에 등록됨 (R-14) | `tests/arch/jobs.test.ts` | 없음 | 저장할 때마다 |
| 용어집(06-glossary)의 "상태값" 표가 정본 — 스키마의 enum 과 값이 빠짐없이 같음 · 값마다 화면의 말과 뜻이 적힘 · 화면 라벨이 표와 같음 · 화면 라벨에 표에 없는 값이 없음 ("이름은 뜻을 담는다", 2026-11-13) · "쓰지 않는 말" 표의 말이 화면에 나가는 글자(`app/` · `core/` · `modules/` 의 주석·테스트 밖 전부 — 메뉴·오류 문구·내보내기 열 머리 포함)에 없음 · 표가 비거나 못 읽으면 실패 · 표의 말이 대신 쓰는 말 안에 들어 있으면 실패 · 용어집 본문이 "쓰지 않는다" 고 적은 말이 표에 있음 · 주석은 TypeScript 파서로 가름 (R-18) | `tests/arch/glossary.test.ts` | 없음 | 저장할 때마다 |
| 사이드바 묶음은 04-ui 번호대 표의 "사이드바 묶음" 칸대로 core(`NAV_SECTIONS`)가 번호로 정함 — 표가 0 부터 끝(`100~` 프로필 메뉴)까지 빈틈 없이 덮음 · 번호대마다 core 와 같은 묶음 · 사이드바 메뉴가 모두 표 안 · 100 이상은 사이드바에 오르지 않고 프로필 메뉴(`profileMenuOf`)에만 듦 · `slot.ts` 가 묶음을 고르면 타입 검사가 막음 (04-usage-feedback 3 · 5, step-U U-1) | `tests/arch/layer.test.ts` | 없음 | 저장할 때마다 |
| core 의 새 창구(step-U U-2) — 조각의 자리는 `PANEL_PLACES` 안 · 정보 공개 범위 열쇠는 모듈끼리 겹치지 않음 · 묶음 · 항목은 core 의 목록(`VISIBILITY_GROUPS` · `AREAS`) 안 · `slot.ts` 는 조각 · service · api 를 정적으로 import 하지 않음(05-questions U2-1). 검사 함수는 일부러 틀린 등록에도 돌려 빈 등록에서 초록인 것이 검사가 쉰 탓이 아님을 보임 | `tests/arch/panels.test.ts` | 없음 | 저장할 때마다 |
| 계정 쓰기는 account 한 곳 — account 밖의 코드(`modules` · `app` · `core`)가 `/api/account/` 주소를 적지 않음 · 할당 묶음 둘(사람 여럿 × 플랜 하나, 사람 하나 × 소프트웨어 여럿)이 같은 요청 `sendAssign` 을 씀 (04-usage-feedback 14 · 16 · 17) | `tests/arch/layer.test.ts` | 없음 | 저장할 때마다 |
| 알림 종류 — 03-flows 17 의 표와 코드가 같음: 10종의 순서 · 화면의 말(`common.notifyKind`) · 받을 수 있는 권한(`canReceive` · `RECEIVE_AREA` — 표의 "받을 수 있는 권한" 칸, 그 단계는 받고 한 단계 아래는 받지 않음, 2026-11-24 05-questions U3-10) · Slack 기본 5종(`app_setting.notifyChannels` 의 기본값과 마이그레이션) (03-decisions 5-2 · E-3) | `tests/arch/notify.test.ts` | 없음 | 저장할 때마다 |
| 권한 판정은 `policy.ts` 한 곳 — 역할 · 실제 권한(`perms`) · 공개 범위(`visibility`) · IP 제한 대상(`ipRestricted`)을 그 밖에서 읽지 않음. 읽는 모양을 잡고 만드는 모양은 지나가는지 함께 본다 (07-permissions "코드", step-U §3, 2026-11-24 U-3) | `tests/arch/policy.test.ts` | 없음 | 저장할 때마다 |
| 권한 단계 — 위가 아래를 포함 · 최고 단계를 넘는 값은 깎임 · 그룹 둘은 항목마다 높은 쪽 · 조회 · 삭제 단계가 나뉨(U3-9) · 옛 ADMIN 의 판정은 자산 담당자도 하고 비용 · 계약 편집만 내려감 · 마이그레이션이 넣는 자산 담당자 단계가 기본값 표와 같음 · `SYSTEM_CTX` (03-decisions 7-1, 05-questions U3-1 · X-4) | `core/domain/auth/policy.test.ts` | 없음 | 저장할 때마다 |
| 정보 공개 범위의 선언 — 모듈이 `slot.ts` 로 넘긴 17줄이 07-permissions 기본값 표와 열쇠 · 묶음 · 기본값 · 항목 · 가진 모듈까지 같음 · 비용 여섯 줄(`cost.*` 다섯 · `software.planPrice`)은 둘 다 기본 숨김(03-decisions 7-6) · 아래 층의 참조용 사본(`directory` 의 `asset.holder`)이 선언과 같고 `slot.ts` 로 넘어가지 않음(05-questions U4-7). 일부러 바꾼 표에도 돌려 검사가 일하는지 보임 (단계 U-4) | `tests/arch/visibility.test.ts` | 없음 | 저장할 때마다 |
| 정보 공개 범위 판정 `canSeeField` — 항목 조회 권한 · 최고 관리자 · 시스템 ctx 는 늘 보임 · 저장값이 없으면 기본값 · 본인 자산의 사용자는 늘 보임(U4-3) · 맡은 객체의 관리 책임자는 관리 책임자 칸(X-7) · 저장값의 모양이 틀린 줄은 버림 (단계 U-4) | `core/domain/auth/policy.test.ts` · `core/domain/auth/visibility.test.ts` | 없음 | 저장할 때마다 |
| 정보 공개 범위 — 일반 사용자 dto 에 남의 자산 사용자 이름 · id · 일련번호, 이메일 · 직무, 남의 보유 자산 수가 없음 · 사용자 · 조직 필터 무시와 일련번호 검색 제외(U4-5) · 이력 수행자는 이메일 없이 이름만 · 지원 종료 · 분실 신고도 lifecycle 이 거른 값을 받음(신고 판정은 그대로) · 비용 여섯 줄은 기본 숨김이고 공개하면 `cost` 권한 없이 보임(X-1) · 좌석 사용자 이름은 공개하면 이름만(U4-2) · 저장은 최고 관리자만 · 사유 필수 · 바뀐 줄만 `permission_change(VISIBILITY)` 한 행 · 개인정보를 공개로 바꾸려면 확인 · 사람 · 대시보드 줄의 관리 책임자 칸은 받지 않음 · 저장값이 다음 ctx 에 실림 (단계 U-4) | `tests/app/visibility.db.test.ts` | 테스트 DB | 커밋 전 |
| 관리 책임자와 할당 · 해제 요청 — 지정은 최고 관리자만 · 로그인 계정이 이어진 재직 · 휴직자만 · 이관 대기 → 받는 사람의 확인 · 거절, 최고 관리자의 취소가 `permission_change(MANAGER)` 에 남고 확인은 객체 이력(`SOFTWARE_MANAGER_CHANGE`)에도 남음 · 요청 보내기 · 자기 요청 취소는 `canRequestAccount` — 자기 것만, 남의 것 · 끝난 것 취소는 404(U5-8) · 같은 대기 요청 막음 · 반납 요청은 자기 계정만 · 관리 책임자가 있으면 그에게, 없으면 최고 관리자에게 알림 · **맡지 않은 소프트웨어의 요청 처리는 404** · **관리 책임자가 처리하면 최고 관리자 알림함에 한 건, `software` 권한자가 처리하면 0건** · **요청 · 계정 · 이력은 하나가 실패하면 셋 다 되돌아감** · 자기 요청은 처리 사유 필수, 알림에 사유 · 로그인 아이디 기본값은 그 사람의 이메일(U5-5) · 관리 책임자가 요청 없이 해제해도 보고 · 자산의 관리 책임자는 첨부를 올리되 지우지 못함(U5-3) · 관리 권한이 있는 사람 목록 · 실제 권한 내보내기에 "관리 책임자" · 목록의 "재지정 필요" 거르기(U5-7) (단계 U-5) · 공용 계정의 관리 책임자(`{ managerId: sharedAccountResponsibleId }`)는 맡은 계정의 접근자 명단을 기록 · 보고, 기록하면 보고 · 맡지 않은 계정은 404 · 공용계정 책임자는 최고 관리자 지정 → 받는 사람이 **접근자 명단과 함께** 이관 확인(명단 없으면 막음, U5-9 (ㄱ)) · 거절 · 취소, `permission_change(MANAGER, object shared)` · `SHARED_RESPONSIBLE_CHANGE`, 받는 사람은 공용 계정 목록에서 그 계정을 봄 (단계 U-5b) | `modules/account/tests/requests.db.test.ts` | 테스트 DB | 커밋 전 |
| 하드웨어 자산의 관리 책임자 — 지정은 최고 관리자만 · 이관 대기 → 받는 사람의 확인 · 거절, 최고 관리자의 취소가 `permission_change(MANAGER, object asset)` 에 남고 확인은 `asset_event` 의 `MANAGER_CHANGE`(전 · 후에 자산 전체)에도 남음 · **맡지 않은 자산을 고치면 404**(수정 · 할당) · 맡은 자산의 수정 · 할당 · 회수 · 초기화 완료는 건마다 **최고 관리자 알림함에 한 건**, 이력에 관리 책임자 표시 · `asset` 수정 권한으로 하면 보고 없음 · 수리 입고 · 출고도 맡은 자산이면 함(U5-10 (가)) · **첨부는 올리되 지우지 못함**, 올리면 보고 · 맡은 자산의 사용자 이름은 "관리 책임자" 열(X-7) · 목록의 "재지정 필요" 거르기 · 관리 권한이 있는 사람 목록에 "{자산} 관리 책임자" (단계 U-5b) | `modules/lifecycle/tests/manager.db.test.ts` | 테스트 DB | 커밋 전 |
| 설정 재편 — **한 종류를 받는 두 사람이 모두 끄면 최고 관리자 알림함에 "대신 받음"(`ALL_MUTED`)** · 한 사람만 끄면 남은 사람만(`NONE`) · 받는 계정이 없으면 `NO_RECEIVER` · 최고 관리자 전원 종류는 `NONE` · 다시 켜면 다음 알림부터 · 수신 계정으로 지정되지 않은 종류는 끄지 못함 · 받을 알림 목록의 꼬리표(수신 계정 지정 · 관리 책임자 · 최고 관리자)와 끌 수 있는 줄 · `notify` 조회는 표만(고를 거리 없음) · Slack 발송 켜기 · 끄기가 설정 한 곳과 `SETTING_UPDATE` 에 남고 다음 알림부터 그 채널 · 연결 상태 넷 · **시험 발송 글에 이름 · 이메일 · IP 없음**, 기록하지 않음 · 회사명 · 자산번호 양식 저장과 칸마다 이력, 일련번호 이어짐, `{seq:N}` 없거나 둘이면 막음 · 화면 안내 닫기 · 모두 다시 보기 (단계 U-6) | `tests/app/settings.db.test.ts` | 테스트 DB | 커밋 전 |
| 관리자 설정의 탭과 설정 검색이 **같은 권한**으로 걸러짐(실제 모듈 등록) — **접속 보안 권한이 없으면 그 탭과 검색 결과가 모두 없음** · 접속 보안만 있으면 그 탭 하나 · 조회만이면 "조회" 표시 · 볼 탭이 없으면 프로필 메뉴에도 없음 · **"슬랙" 과 "Slack" 이 같은 결과** (단계 U-6) | `core/app/settings/admin-tabs.test.ts` · `core/domain/settings-search.test.ts` | 없음 | 커밋 전 |
| 자산번호 양식 검사 — `{seq:N}` 정확히 하나, 쓸 수 있는 자리 셋, 자리 밖 글자 · 길이, 미리보기와 발급이 같은 채우기 함수 (단계 U-6, U6-3) | `core/domain/asset-no-format.test.ts` | 없음 | 커밋 전 |
| 세션 정책 — 실제 Better Auth 와 `proxy()` 를 가짜 시계로 · **5분 안 재요청은 만료를 밀지 않음(DB 쓰기 없음), 5분 뒤에는 밂, `createdAt` 은 그대로** · 밀 때 쿠키를 다시 쓰고 proxy 가 그 `Set-Cookie` 를 실음 · **유휴 30분이면 화면은 로그인으로 · api 는 401(`SIGN_IN_REQUIRED`) · 세션 줄 삭제** · 20분마다 쓰는 중에도 **로그인 뒤 8시간이면 401 · 줄 삭제 · 쿠키 지움** · 배포 전 7일짜리 세션도 끊김 · 8시간 직전은 통과 · 값(8시간 · 30분 · 5분)과 화면 문구 (단계 U-6a) | `tests/app/session.db.test.ts` · `core/domain/auth/session.test.ts` | 테스트 DB | 커밋 전 |
| 권한 그룹 · 사용자별 권한 — 저장과 `permission_change` 가 한 트랜잭션 · 사유 필수 · 개인별로 낮출 수 없음 · 권한 부여(계정 · 비밀번호 · 이력 한 트랜잭션, 이름 · 이메일 · 비밀번호는 이력에 없음) · 임시 비밀번호 다시 발급 · 최고 관리자 지정(사람과 이어진 계정만, 기본 계정 막음) · 마지막 한 명 해제 불가 · IP 제한 대상은 목록 밖에서 `BLOCKED` · 그룹 저장 전 확인 · 소속이 있는 그룹은 지울 수 없음 · 실제 권한 내보내기 (03-flows 22 · 2) | `tests/app/permissions.db.test.ts` | 테스트 DB | 커밋 전 |
| 가입은 닫혀 있음 — 운영 인스턴스(`lib/auth.ts`)에 가입을 실제로 시켜 거절(`BAD_REQUEST`)을 본다. 설정 글자를 읽지 않는다 (03-decisions S-1, 07-pitfalls 74) | `tests/arch/sign-up.test.ts` | 없음 | 저장할 때마다 |
| 지금 위치 — 경로의 앞이 가장 길게 맞는 메뉴, 마디 단위, 대시보드는 `/` 일 때만 · 로그인 403 문구는 본문 코드로 가름(R-21) | `core/domain/nav.test.ts` · `core/domain/access/sign-in-error.test.ts` | 없음 | 저장할 때마다 |
| service (인가·트랜잭션 포함) | `modules/<이름>/tests/` | 테스트 DB | 커밋 전 |
| 수행자 표시 — "이름 (이메일)" · "알 수 없음 (앞 8자)" · "시스템", 변경 이력 목록·상세·CSV 와 자산 상세가 같은 말, dto 에 ID 칸 없음 · 월간 내보내기는 이름만(이메일 없음, 대체 규칙은 같음) (04-usage-feedback 1 · 9) | `tests/app/actor-label.db.test.ts` | 테스트 DB | 커밋 전 |
| 자산번호를 바꿀 때 — 분류를 바꿔도 기본은 그대로 · 새 번호는 분류가 바뀔 때만 · 직접 고친 번호는 빈칸 뗌·빈 값·60자 · 다른 자산(폐기 포함)의 번호는 막음 · 둘을 함께 보내면 막음 · `ASSET_NO_CHANGE` 에 바뀌기 전·후 번호 · 일반 임직원은 못 고침 (03-decisions 6-1) | `modules/lifecycle/tests/service.db.test.ts` | 테스트 DB | 커밋 전 |
| 플랜만 덮는 계약 — 대상은 "소프트웨어 · 플랜" · 다른 소프트웨어의 플랜·고르지 않은 소프트웨어의 플랜은 막음 · 대상을 고치면 플랜도 바뀜 · 플랜별 갱신일(플랜 계약 → 소프트웨어 계약, 해지하면 돌아감) · 목록 만료일은 가장 이른 것 · 그 플랜을 가리키는 계약이 있으면 플랜 삭제를 막음 (04-usage-feedback 13) | `modules/cost/tests/service.db.test.ts` · `modules/cost/rules.test.ts` | 테스트 DB · 없음 | 커밋 전 |
| 직무로 고르기 — 직무마다 재직자(`ACTIVE`)만 · 휴직자·직무 없는 재직자는 수로 셈 · 퇴사자는 어디에도 없음 · 재직자 없는 직무는 오르지 않음 · 이름 순 · 이메일 없음 · USER 는 받지 못함 · 직무로 고른 사람에게 한 건씩 — 한 건이 막혀도 나머지는 들어가고 이력도 한 건씩 (04-usage-feedback 17) | `modules/account/rules.test.ts` · `modules/account/tests/service.db.test.ts` | 없음 · 테스트 DB | 커밋 전 |
| 알림 종류와 Slack 글 — 일반 임직원은 받지 않음 · 시스템 운영자는 전부 · 자산 담당자는 IP 자동 차단 · 새 기기 로그인 · 보유기간 경과를 받지 못함 · 설정 값의 모양이 틀리면 Slack 으로 보내지 않음 · Slack 글은 종류 · 건수 · 주소 셋뿐(제목 · 본문을 받는 자리가 없음) | `core/domain/notify/kinds.test.ts` | 없음 | 커밋 전 |
| 알림함 — 받는 계정이 없으면 시스템 운영자 전원 · 정해진 계정만 · 권한이 줄어든 계정은 건너뜀 · 바꿔도 이미 들어간 알림은 그대로 · 같은 열쇠의 두 번째 알림은 알림함 줄도 없음 · 남의 줄은 읽음이 안 됨 · 읽음은 변경 이력에 없음 · 1년 정리에 알림함 줄도 지워짐 · 받는 계정은 `notify` 수정 권한으로, 볼 권한이 있는 계정만 정함 · 바꾸면 변경 이력에 전과 후 · Slack 은 종류별로 묶고 제목 · 본문 · 이름 · IP 를 보내지 않음 · 웹훅 실패 글에 주소가 없음 (03-flows 17) | `tests/app/inbox.db.test.ts` · `tests/app/notify.db.test.ts` | 테스트 DB | 커밋 전 |
| 퇴사자 계정과 파기 — 퇴사 때 같은 이메일(대소문자 무시)의 로그인 계정을 막고 세션을 끊음 · 막힌 계정은 비밀번호가 맞아도 거부(`ACCOUNT_LOCKED`) · 자기 계정 · 마지막 시스템 운영자는 막지 않음(퇴사 처리 전체가 되돌아감) · 파기는 사람 · 계정의 이름 · 이메일을 가리고 `person_disposal` 한 줄 · 이력에 이름 · 이메일 없음 · 조건(퇴사 · 보유기간 지남 · 처음) · 시스템 운영자만 · 변경 이력 3년 정리는 `*_PURGE` 를 남김 · 비밀번호 비상 명령(옛 비밀번호 거부 · 새 비밀번호 통과 · 변경 강제 · 세션 없음 · 이력 한 줄 · 비밀번호 · 이메일이 이력에 없음) · 퇴사 되돌리기(R-23 — 재직 · 보유기한 비움 · 막음 지움 · 세션은 되살리지 않음 · 실제 로그인 통과 · 이력에 사유 · 파기한 사람 거절 · 시스템 운영자만 · 사유 필수) (03-flows 18 · 19) | `tests/app/disposal.db.test.ts` | 테스트 DB | 커밋 전 |
| 분류 옮기기 — 하위와 함께 단계가 바뀜(중 → 대 면 소 → 중) · 순서는 새 상위 아래 맨 끝 · 코드 · 자산번호 · 속성 값은 그대로 · 이력 `CLASS_MOVE` 한 줄(하위 단계 포함) · **막는 경우** 3단계 초과 · 자산이 붙은 말단(폐기 자산만 있어도) · 자기 자신 · 자기 하위 · 같은 상위 · 낙관적 잠금 · 분류를 고칠 수 없는 사람 — 막히면 아무것도 바뀌지 않음 · 미리보기의 영향 자산 수 · 빠지는 속성(값 있는 자산 수, 공백은 빈 값) · 새로 필수(빈 자산 수) · 형식이 바뀌는 속성 · 하위가 같은 키를 가지면 차이 없음 · 빠진 값은 보관되고 다시 옮기면 보임 (03-flows 20) | `modules/classification/rules.test.ts` · `modules/classification/tests/class-move.db.test.ts` | 없음 · 테스트 DB | 커밋 전 |
| 일일 작업이 이어서 두 번 돌아도 결과가 같음 — 등록된 작업을 **이름으로 꺼내** 돌린다(시계 고정). 경계(보관 기간·한국 날짜·이틀 간격)는 주인 모듈의 `jobs.db.test.ts` (R-14) | `tests/app/jobs.db.test.ts` · `modules/<이름>/tests/jobs.db.test.ts` | 테스트 DB | 커밋 전 |
| 스키마 제약 (CHECK·부분 인덱스) | `tests/schema/` | 테스트 DB | 마이그레이션을 건드릴 때 |
| 브라우저 경로 | `e2e/` | 테스트 DB | 배포 전 |

DB 테스트의 정리는 `tests/db/clean.ts` 의 `cleanDb()` 하나를 쓴다. 파일마다 따로 적으면 테이블을 더할 때 한 곳을 빠뜨려, 자기 코드와 무관한 이유로 다른 스위트가 빨개진다.

## 규칙 함수 테스트

순수 함수만 테스트한다. DB 를 붙이면 느려져서 안 돌리게 된다.

```ts
it('초기화를 완료한 시점에 등급이 하급으로 돌아간다', () => {
  const r = completeWipe(acceptReturn(assign(base, 'p1', high)))
  expect(r.cia).toEqual({ c: 1, i: 1, a: 1 })
})
```

설계 결정 하나당 테스트 하나를 만든다. 위 테스트가 깨지면 "초기화 완료 시점에 등급이 떨어진다"는 결정이 깨진 것이다.

## service 테스트에서 반드시 볼 것

```ts
it('남의 자산은 조회되지 않는다', async () => {
  await expect(assetService.get(otherCtx, myAssetId)).rejects.toThrow()
})

it('상태 변경이 실패하면 이력도 남지 않는다', async () => {
  // 일부러 실패시키고 asset_event 가 비어 있는지 확인
})
```

인가와 트랜잭션은 눈으로 보고 넘어가기 쉬우므로 테스트로 못 박는다.

## 층 테스트가 실제로 잡는지 확인

통과만 보면 테스트가 비어 있어도 모른다. 일부러 어겨보고 실패하는지 확인한 뒤 되돌린다.

```bash
# core/domain 아무 파일에 import { z } from 'zod' 를 넣고
npm run test:arch   # 실패해야 함
# 되돌리고
npm run test:arch   # 통과해야 함
```

## 쓰지 않는 테스트

- 스냅샷 테스트. 깨지면 그냥 갱신하게 되어 의미가 없다.
- 커버리지 수치 목표. 숫자를 채우려고 의미 없는 테스트가 생긴다.
- Prisma 자체를 테스트하는 것. 우리 코드가 아니다.
