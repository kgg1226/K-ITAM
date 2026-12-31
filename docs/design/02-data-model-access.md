# 02 데이터 모델 — 로그인 · 권한 · 접근 통제

> v1.1 · 2026-12-29 · 문체 정리(03-decisions 13-384) · `02-data-model.md` 에서 분리했다(03-decisions 13-382). 다른 절의 위치는 그 문서의 "문서 구성" 표에 있다.

### user — 시스템 계정 (Better Auth 생성)

Better Auth 가 만들고 `additionalFields` 로 아래를 추가한다.

| 추가 컬럼 | 비고 |
|---|---|
| role | USER / SUPERADMIN. **`ADMIN` 은 2026-11-23 에 없앴다** — 그 계정들은 마이그레이션이 기본 권한 그룹 "자산 담당자" 에 넣는다(07-permissions "사용자 종류") |
| mustChangePassword | 최초 로그인 시 강제 변경 |
| personId | person 연결. 없을 수 있음 |

`person` 과 `user` 는 다르다. 모든 임직원이 사용자는 아니고, 퇴사자의 로그인 이력은 남아야 한다.

### login_log — 로그인 이력 · ISMS-P 2.9.4 · 2.9.5

id, userId?, attemptedId?, ip, userAgent?, **sessionHash?**, result(SUCCESS/FAIL/BLOCKED/ENDED), failReason?, **deviceId?**, **newDevice**, **deviceKeyId?**, at

토큰 원문을 남기지 않는다. 해상도·언어·지문도 수집하지 않는다. 수정·삭제하지 않는다. **DB 권한으로 차단한다(13-268)** — 앱 역할은 이 테이블에 INSERT · SELECT 만 있고, 보관 기간 정리는 소유 역할의 정리 함수 `ledger_purge_log`(허용 목록 셋 · 기준일보다 이른 행만)로만 삭제한다 — 그 함수도 보관 기간 안의 행은 삭제하지 않는다(05-operations "DB 접속 역할"). 보관 1년.

`deviceId`·`newDevice` 는 단계 6 에서 추가했다. 성공한 로그인이 어느 기기(`device_cookie`)에서 왔는지, 그 로그인으로 처음 등록된 기기인지를 기재한다. 실패·거부는 기기를 등록하지 않으므로 비어 있다. `failReason` 은 Better Auth 의 오류 코드(`INVALID_EMAIL_OR_PASSWORD` 등)나 거부 사유(`IP_BLOCKED` · `IP_NOT_ALLOWED`)다.

**2026-12-23(13-348 · 리뷰 R-292)** — 결과에 **`ENDED`**(앱이 세션을 끝냄)를 추가하고 **`deviceKeyId?`** 를 추가했다. `ENDED` 행의 `sessionHash` 는 끝난 세션이고 `failReason` 은 끝낸 이유다 — `SIGNED_IN_ELSEWHERE`(같은 사람이 다른 곳 · 같은 등록 기기에서 새로 로그인) · `DEVICE_REVOKED`(등록 기기 해제) · `ACCOUNT_LOCKED`(사용 중지 · 퇴사). 이 테이블은 수정하지 않으므로(INSERT 만) 끝낸 사실은 새 행으로 남는다 — 심사 때 "강제 종료 기록" 이 이 행이다. 끝난 쪽 브라우저가 다시 오면 `proxy.ts` 가 쿠키의 세션 해시로 이 행을 찾아 로그인 화면의 안내 줄을 선택한다. `deviceKeyId` 는 멀티 디바이스로 접속한 성공 로그인의 `device_key.id` 다 — 같은 기기의 이전 세션 · 해제한 기기의 세션을 이 컬럼으로 찾는다.

### permission_change — 권한 변경 이력 · ISMS-P 2.5.1 · 2.5.6

id, **kind**, targetUserId?, targetGroupId?, **before**, **after**, **reason**, changedBy?, **source**(USER / SYSTEM), at — 보관 5년. `changedBy` 는 `source = SYSTEM` 일 때만 비운다(마이그레이션 · 스케줄 작업 — 05-questions U3-4).

2026-11-23 에 넓혔다(03-decisions U-7 · U-11). 역할 한 컬럼(`beforeRole`·`afterRole`)으로는 그룹 소속·그룹 구성·개별 권한·정보 공개 범위의 변경을 담을 수 없다. 기존 행은 `kind = ROLE` 로 옮기고 `before`·`after` 에 `{ "role": … }` 를 넣는다.

| `kind` | 변경 내용 | 대상 |
|---|---|---|
| `ROLE` | 최고 관리자 지정·해제 | `targetUserId` |
| `GROUP_MEMBER` | 사람을 권한 그룹에 넣거나 제외 | `targetUserId` · `targetGroupId` |
| `GROUP_GRANT` | 권한 그룹의 이름·설명·항목별 단계 | `targetGroupId` |
| `USER_GRANT` | 개별 추가 권한 | `targetUserId` |
| `VISIBILITY` | 정보 공개 범위 | — |
| `IP_RESTRICT` | IP 제한 대상 지정 · 해제 (2026-11-24, 03-decisions 7-8) | `targetUserId` |
| `SUPERADMIN` | 최고 관리자 지정 · 해제 (2026-11-24, 03-decisions 8-2) | `targetUserId` |
| `ACCOUNT_DELETE` | 로그인 계정 삭제 (2026-12-31, 03-decisions 13-423). 권한이 없는 계정도 한 줄을 남긴다. 회수한 권한은 같은 트랜잭션의 `SUPERADMIN` · `GROUP_MEMBER` · `USER_GRANT` · `IP_RESTRICT` 줄에 기재한다 | `targetUserId` |
| `MANAGER` | 관리 책임자 지정 요청 · 이관 확인 · 거절 · 취소 (2026-11-24, 03-decisions 8-3). `before` · `after` 에 객체 종류 · id · 사람 id 와 단계(요청 / 확인 / 거절 / 취소 / 지정)를 기재한다. "지정" 은 임직원과 연결되지 않은 최고 관리자가 공용 계정을 만들며 책임자를 바로 지정한 줄이다(13-416). 확인 · 거절은 받는 사람이 하므로 `changedBy` 가 그 사람이다 | — |

`before`·`after` 는 변경된 부분의 전·후 전체(jsonb)다. **`reason` 은 비울 수 없다**(화면의 "변경 사유 (필수)"). 그룹 구성을 변경하면 행은 하나이고, 그로써 실제 권한이 변경된 사람의 목록을 `after.affected` 에 함께 기재한다 — "그 변경으로 누가 무엇을 얻었나" 를 나중에 다시 계산하지 않아도 되게.

### login_lock — 로그인을 막은 계정 (2026-11-19, 03-decisions F-1)

userId, personId?, reason, lockedAt, lockedBy?. **기본 키는 userId** — 한 계정에 한 행.

퇴사 처리 때 같은 이메일의 로그인 계정을 차단한다(03-flows 18). 행이 있으면 비밀번호가 맞아도 로그인이 거부된다. 행은 퇴사를 되돌릴 때(파기 전, 01-structure R-23)와 삭제한 임직원의 계정을 다시 생성할 때(13-423)만 삭제한다.

| 컬럼 | 설명 |
|---|---|
| `userId` | 차단한 로그인 계정(`user.id`). 외래 키를 설정하지 않는다 — `user` 는 Better Auth 가 다시 만드는 테이블이다(`notification_receiver` 와 같다) |
| `personId` | 막게 된 사람(`person.id`). 기록용 |
| `reason` | `PERSON_LEFT`(퇴사 처리) · `ACCOUNT_DELETED`(최고 관리자가 계정을 삭제함 — 03-flows 22 "계정 삭제", 2026-12-31 13-423. 퇴사를 되돌려도 해제하지 않는다) · `DEFAULT_ACCOUNT`(2026-12-31 이전에 자동 차단 규칙으로 차단된 연결되지 않은 최고 관리자 계정. 13-422 로 규칙을 삭제해 더 이상 저장하지 않는다) |
| `lockedBy` | 차단한 최고 관리자의 `user.id` |

`user` 테이블에 컬럼을 추가하지 않는 이유는 `auth.prisma` 머리의 "수동으로 고치지 않는다" 다. 로그인 거부는 로그인 뒤처리(`core/app/access/sign-in.ts`)가 이 테이블을 보고 한다.

### 권한 그룹 넷 (2026-11-23, 03-decisions U-7) · ISMS-P 2.5.1 · 2.5.6

권한은 core 의 테이블에 둔다. **`requireCtx()` 가 요청마다 이 표들을 읽어 실제 권한을 `Ctx` 에 저장하기 때문이다** — 접근 통제 테이블을 core 에 둔 것과 같은 이유다(아래 "접근 통제 표는 core 에 둔다"). 파일은 `prisma/schema/core-auth.prisma` 다.

| 테이블 | 컬럼 | 설명 |
|---|---|---|
| `perm_group` | id, name(유일), description?, builtIn, version, createdAt, updatedAt | 권한 그룹. `builtIn` 은 마이그레이션이 만든 "자산 담당자" 표시일 뿐 — 이름·구성 모두 변경할 수 있다(U-7) |
| `perm_group_grant` | groupId, area, level | 그룹이 항목마다 주는 단계. 기본 키 (groupId, area). `level` 은 1(조회) · 2(수정) · 3(삭제)이고 위 단계가 아래를 포함한다(03-decisions 7-1). 없음은 행을 두지 않는다. 그 항목의 최고 단계보다 높은 값은 CHECK 가 아니라 service 가 차단한다 — 최고 단계는 core 의 항목 목록에 있다 |
| `user_perm_group` | userId, groupId, assignedBy, assignedAt | 사람의 그룹 소속. 기본 키 (userId, groupId) |
| `user_perm_grant` | userId, area, level, grantedBy, grantedAt | 개별 추가 권한. 기본 키 (userId, area). **추가만 한다** — 그룹보다 낮은 값은 뜻이 없으므로 service 가 받지 않는다 |

- `area` 는 07-permissions "권한 항목" 의 코드 열셋 가운데 하나다. CHECK 로 차단한다 — 철자가 틀린 항목은 아무 판정에도 해당하지 않아 경고 없이 권한이 사라진다.
- `userId` · `assignedBy` · `grantedBy` 에 외래 키를 설정하지 않는다 — `user` 는 Better Auth 가 다시 만드는 테이블이다(`notification_receiver` 와 같다).
- **소속 인원이 있는 그룹은 삭제할 수 없다**(화면의 "그룹 삭제" 가 차단된다). 그룹을 삭제하면 사람의 권한이 경고 없이 줄어든다.
- 모든 변경은 같은 트랜잭션에서 `permission_change` 에 한 행을 남긴다(절대 규칙 6).

### ip_allowlist — 허용 IP · ISMS-P 2.6.1 · 2.6.2 · 2.5.5

id, cidr, note?, createdBy, createdAt. IPv4 만.

### ip_setting — IP 제한 설정 · ISMS-P 2.6.1 · 2.6.2 · 2.5.5

id(고정 1), enabled, scope, **pendingUntil**, **confirmedAt**, noticeMutedAt, version

`noticeMutedAt` 은 **더 쓰지 않는다**(2026-11-27, 단계 U-12b) — 설정 권유의 "30일 동안 보지 않기" 를 모두가 함께 쓰던 컬럼이다. 03-decisions ⑩ S-14 로 끄기가 사람마다(`user_pref.dismissedGuides`)가 되었다. 컬럼을 삭제하는 것은 앞으로만 가는 마이그레이션 규칙(rulebook 02-data "앞으로만 가는 마이그레이션")대로 따로 한다. → 운영 DB 가 생기기 전이라 한 번에 삭제한다(2026-12-14, 03-decisions 13-237 · 리뷰 R-170).

`pendingUntil` 과 `confirmedAt` 이 15분 유예와 자동 롤백을 담당한다. 잘못 설정해 스스로 잠기는 사고를 차단하는 장치다. **설정이나 목록을 수정할 때마다 `confirmedAt` 을 비우고 `pendingUntil` 을 다시 세운다.** 한 번 확인했다고 영구히 해제되면 장치가 1회용이 된다.

`scope` 는 `SUPERADMIN` 하나다 — 최고 관리자에게 항상 적용하고, **그 밖의 대상은 `ip_restricted_user` 로 추가한다**(2026-11-24, 03-decisions 7-8). 대상을 추가하는 방법은 이 명단 하나뿐이다 — `scope` 에 값을 추가하지 않는다. 검사는 지금처럼 비밀번호가 맞은 뒤에 한다. 로그인 전 검사로는 역할을 알 수 없다.

`version` 은 단계 6 에서 추가했다. 사람이 수정하는 표이고, 자동 롤백이 같은 행을 수정하므로 둘이 동시에 수정해도 나중에 쓴 쪽이 앞의 수정을 경고 없이 덮어쓰지 않게 한다.

### ip_restricted_user — IP 제한 대상 (2026-11-24, 03-decisions 7-8) · ISMS-P 2.6.1 · 2.6.2 · 2.5.5

userId(기본 키), addedBy, addedAt

최고 관리자가 IP 제한을 더 건 사용자다. 최고 관리자 계정은 이 테이블에 넣지 않는다 — 항상 대상이다. `requireCtx()` 가 `Ctx.ipRestricted` 를 채울 때와 로그인 훅이 읽으므로 **core(`core-auth.prisma`)에 둔다**. 지정 · 해제는 `permission_change`(`IP_RESTRICT`, 사유 필수)와 같은 트랜잭션이다. 계정을 삭제하면 함께 삭제한다(`ON DELETE CASCADE`).

### block — 자동 차단

id, ip, userId?, reason, blockedAt, **permanent**, releasedBy?, **releasedAt?**, version

시간이 지나도 자동으로 해제되지 않는다. 사람이 해제하거나 영구로 올린다. `releasedAt` 이 비어 있으면 유효한 차단이다. **IP 당 유효한 차단은 하나** — 부분 유니크 `(ip) WHERE released_at IS NULL`.

**IP 만 차단한다.** `userId` 는 시도의 대상 계정을 기재해 두는 컬럼이고 그 계정을 차단하지 않는다(03-flows 3). `releasedAt` 은 단계 6 에서 추가했다 — 03-flows 3 이 "수행자와 시각" 을 요구하는데 시각 컬럼이 없었다.

### device_cookie — 신뢰된 기기

id, userId, tokenHash, label, registeredAt, lastSeenAt

쿠키에는 무작위 토큰을 넣고 표에는 **SHA-256 만** 남긴다(`tokenHash` 유니크). `label` 은 User-Agent 에서 뽑은 브라우저·OS 이름이다. 지문은 수집하지 않는다.

### passkey — 패스키 (Better Auth 패스키 플러그인, 2026-12-23, 03-decisions 13-348 · 리뷰 R-292) · ISMS-P 2.5.3

id, name?, publicKey, userId, credentialID, counter, deviceType, backedUp, transports?, createdAt?, aaguid?

`@better-auth/passkey` 가 요구하는 테이블이다(`prisma/schema/auth.prisma`, 컬럼 이름은 플러그인 그대로). 서명 검증은 플러그인(SimpleWebAuthn)이 한다. `deviceType` · `backedUp` 은 iCloud · Google 동기화 여부로, 저장만 하고 거절 조건으로 쓰지 않는다(화면의 "동기화" 태그). 패스키만으로는 로그인할 수 없다 — 기기 등록 키가 함께 맞아야 한다(03-flows 1).

### device_key — 등록 기기 (2026-12-23, 03-decisions 13-348 · 리뷰 R-292) · ISMS-P 2.5.3 · 2.6.3

| 컬럼 | 비고 |
|---|---|
| id | 문자열. **공개키의 JWK 지문**(RFC 7638, SHA-256 · base64url) — 브라우저도 같은 값을 계산하므로 따로 알려 주지 않는다 |
| userId | 등록한 계정. 외래 키 없이 `user.id`(login_lock 과 같은 이유). **계정에 연결한다** — 자산과 연결하지 않는다 |
| publicKey | ECDSA P-256 공개키(JWK 문자열). 비밀키는 브라우저 IndexedDB 에 **추출 불가**(`extractable: false`)로만 있다 |
| label | User-Agent 에서 뽑은 브라우저 · OS 이름(`device_cookie.label` 과 같은 함수). 수정하는 컬럼이 없다 |
| passkeyId | 같은 등록에서 만든 `passkey.id`. 해제할 때 그 패스키도 삭제한다(다른 등록 기기가 같은 패스키를 쓰지 않을 때만) |
| createdAt · lastUsedAt? | 등록 · 마지막 로그인 |
| revokedAt? · revokedBy? | 해제. 삭제하지 않는다 — 해제한 기기는 다시 쓸 수 없고, 같은 브라우저는 새로 등록한다 |

### device_code — 기기 등록 코드 (2026-12-23, 03-decisions 13-348 · 리뷰 R-292) · ISMS-P 2.5.3

id, userId, **codeHash**(SHA-256, 유니크), expiresAt(발급 + 15분), usedAt?, createdBy, createdAt

원문은 저장하지 않는다 — 발급 창에 한 번만 보이고 로그 · 변경 이력에도 남기지 않는다(절대 규칙 9). 한 계정에만 쓰이고 한 번 쓰면 `usedAt` 이 찬다. 같은 계정에 새로 발급하면 그 계정의 쓰지 않은 코드는 모두 만료시킨다. Better Auth 의 `verification` 은 쓰지 않는다 — 그 테이블은 라이브러리가 만들고 삭제하는 값이라 발급자 · 사용 시각을 저장할 컬럼이 없다. 비밀번호 단계를 통과한 표시는 테이블이 아니라 **서명한 쿠키**(`ledger_step`, 10분)다(03-flows 1).

### 접근 통제 표는 core 에 둔다

`ip_allowlist` · `ip_setting` · `ip_restricted_user` · `block` · `device_cookie` · `device_key` · `device_code` 는 `prisma/schema/core-auth.prisma` 에 있다. **`proxy.ts` 와 로그인 훅이 이 표들을 읽기 때문이다** — 단계 1 에서 앞의 둘을 core 에 둔 것과 같은 이유다. `ip-guard` 모듈은 화면과 설정·해제 service 를 갖고, 테이블의 집행(차단·검사·기록)은 `core/app/access` 가 한다. 모듈을 삭제해도 집행은 남는다.

### log_review — 로그 점검 기록 · ISMS-P 2.9.5 (2026-12-16, 03-decisions 13-241 · 리뷰 R-177)

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| month | `YYYY-MM`(한국 달), **유일** — 점검한 대상 달 |
| result | `OK` · `ISSUE`(이상 없음 · 이상 있음) |
| memo? | 500자까지. `ISSUE` 이면 비울 수 없다 |
| reviewedBy | 저장한 로그인 계정(`user.id`). 외래 키를 설정하지 않는다 — `feedback.writerUserId` 와 같은 이유(계정을 삭제해도 기록은 남는다) |
| reviewedAt | 저장 시각 |

`core` 의 테이블이다 — `login_log` 와 같은 위치(로그인 이력 화면 · 권한). 수정하거나 삭제하지 않는다. 저장은 `change_log` `LOG_REVIEW` 와 같은 트랜잭션(03-flows 25).

### pi_access_log — 개인정보 접속기록 · ISMS-P 2.9.4 (2026-12-23, 03-decisions 13-289 · 리뷰 R-243)

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| at | 열람 · 내보낸 시각 |
| userId | 접속자(로그인 계정). 외래 키를 설정하지 않는다 — `log_review.reviewedBy` 와 같은 이유 |
| kind | `PEOPLE_LIST`(임직원 목록 열람) · `PERSON_DETAIL`(임직원 상세 열람) · `EXPORT`(가림 끈 즉시 내보내기) |
| personId? | 상세 열람의 대상 사람. 외래 키를 설정하지 않는다 — 사람을 삭제하지 않지만(파기는 가림) 기록이 원장에 종속되지 않게 |
| scope? | 200자까지. 목록이면 필터 범위 글, 내보내기면 대상 글. 이름 · 이메일은 넣지 않는다 |
| reason? | `PiExportReason` — `AUDIT`(심사 제출) · `HR`(인사 요청) · `ASSET_AUDIT`(자산 실사) · `OTHER`(기타). 내보내기만 |
| memo? | 500자까지. `OTHER` 이면 비울 수 없다 |
| changeLogId? | 내보내기의 `EXPORT_GENERATED` 행 id(같은 트랜잭션) |

`core` 의 테이블이다. **수정 · 삭제하지 않는다 — DB 권한으로 차단한다**(13-268, `login_log` 와 같다). 보관 1년, 정리 함수 `ledger_purge_log` 로만 삭제한다. 색인 `(at)` · `(userId, kind, at)`(10분 안 다시 열기 판정). 규칙은 03-flows 36.

### access_location — 접속 위치 기록 (2026-12-17, 03-decisions 13-257 · 리뷰 R-195)

| 컬럼 | 비고 |
|---|---|
| id | uuid |
| at | 접속 일시(원격 접속 기록 CSV 의 값, 한국 시각으로 저장) |
| personId | `person.id` |
| assetId? | `asset.id` — CSV 에 자산번호 · 기기 이름이 있고 찾았을 때만 |
| ip | 출발지 공인 IP(문자열). 1년 뒤 행 단위로 삭제한다 |
| country? · city? | IP 위치 DB 로 변경한 값. 판정 불가면 비움 |
| workLocationId? | 그 일시의 근무지(가져올 때 복사 — 나중에 근무지를 변경해도 판정이 흔들리지 않게) |
| abroad | 해외 여부(기본 false). 가져올 때 `country` 를 그 일시 근무지의 나라와 비교해 정한다 — 근무지가 없으면 `KR` 기준. 기록 탭 "해외" 필터와 가져오기 건수 행의 기준 |
| status | `OK` · `UNCONFIRMED` · `UNKNOWN`(판정 불가) · `REVIEWED` |
| reviewResult? · reviewMemo? · reviewedBy? · reviewedAt? | 확인. 결과 `APPROVED` · `ISSUE`, `ISSUE` 면 메모 필수(500자). `reviewedBy` 는 `user.id`, 외래 키 없음 |
| source | `RemoteAccessSource` — `VPN` · `SECURE_ACCESS`(보안 접속 서비스). 원격 접속 기록을 내보낸 제품의 종류(2026-12-20, 03-decisions 13-281 · 리뷰 R-235). 가져오기 첫 단계에서 선택하고 그 파일의 모든 행에 같은 값. 기본 `VPN` — 출처를 두기 전 기록은 모두 VPN 기록이었다 |
| importBatchId | 적용마다 만든 묶음 값(uuid). `import_batch` 와 연결하지 않는다 — 13-240 임직원 가져오기와 같이 파일을 남기지 않는다 |

(personId, at, ip) 유일. `ip-guard` 모듈(층 2 — 자산 · 임직원을 함께 읽음)의 테이블이다. `work_location` 은 `directory`(층 0). 화면 조각은 임직원 상세(`person.detail`) · 자산 상세에 배치한다.
