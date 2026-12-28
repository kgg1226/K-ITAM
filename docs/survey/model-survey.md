# 모델 정리 조사 (기획 후보 P-3)

> v1.0 · 2026-12-14 · 기획 판단 조사 문서. 2026-12-14 현황 리뷰가 "모델 55개로 복잡도가 늘었다"고 짚은 것을 확인했다.
> 결론: **뺄 모델은 없다.** 합칠 후보 둘은 효과가 작아 진행하지 않는다. 남은 정리 거리는 이미 "따로 지운다"고 적어 둔 빈 칸 하나라 지적 R-170 으로 넘긴다.

## 1. 숫자 맞추기

| 무엇 | 개수 |
|---|---|
| `prisma/schema/*.prisma` 의 model | 55 |
| Better Auth 가 만드는 표(`session` · `account` · `verification`) | 3 |
| Better Auth 표지만 칸을 더한 `user` | 1 |
| 우리가 만든 표 | 51 |

02-data-model 머리는 "51개(= 우리 표 50 + `user`)" 로 적혀 있었다. 단계 표에 `cpi_rate`(2026-12-04, 13-189)가 빠져 있었다 — 우리 표는 51, `user` 를 더해 **52** 가 맞다. 이 PR 에서 머리 숫자와 단계 표를 바로잡는다(화면과 무관, 기획 판단).

## 2. 모델별 사용처

괄호 안 숫자는 그 모델을 직접 읽거나 쓰는 코드 파일 수다(테스트 파일 제외, `core` · `modules` · `lib` · `app` · `scripts` 검색, 2026-12-14 main).

| 스키마 파일 | 개수 | 모델(파일 수) |
|---|---|---|
| `account` | 7 | Software(3), LicensePlan(2), SoftwareAccount(3), SharedAccountAccess(1), AccountRequest(1), JobDefaultPlan(1), PlanSeatMonth(1) |
| `auth` | 4 | User(12), Session(4), Account(3), Verification(0) |
| `classification` | 2 | Classification(4), AttrDef(1) |
| `core-asset` | 2 | Asset(11), AssetEvent(5) |
| `core-auth` | 12 | LoginLog(4), LoginLock(6), PermissionChange(3), PermGroup(1), PermGroupGrant(1), UserPermGroup(4), UserPermGrant(3), IpRestrictedUser(2), IpAllowlist(2), IpSetting(4), Block(5), DeviceCookie(1) |
| `core-file` | 1 | StoredFile(1) |
| `core-person` | 2 | Org(5), Person(10) |
| `core-record` | 8 | Attachment(2), NotificationLog(2), NotificationReceiver(3), NotificationInbox(2), NotificationMute(2), UserPref(1), PersonDisposal(1), ChangeLog(1) |
| `core-setting` | 1 | AppSetting(7) |
| `cost` | 6 | Contract(2), ContractTarget(2), Payment(2), CostAccrual(1), CpiRate(1), FxRate(4) |
| `directory` | 1 | JobRole(3) |
| `eol` | 3 | OsEol(2), HwSupport(1), EolReview(1) |
| `evidence` | 1 | ExportSnapshot(1) |
| `feedback` | 1 | Feedback(1) |
| `integrity` | 2 | ImportBatch(1), ImportConflict(1) |
| `inventory-audit` | 2 | AuditRound(1), AuditItem(1) |

- **코드에서 안 쓰는 모델은 없다.** 0 인 `Verification` 은 Better Auth 가 직접 쓰는 표다.
- 파일 하나에서만 쓰는 모델이 많다(예: `AuditItem` · `ImportConflict` · `HwSupport`). 쓰임이 적다는 뜻이 아니라 모듈 하나가 원장을 들고 있다는 뜻이다(CLAUDE.md "원장을 들고 있는 모듈이 아래").

## 3. 합칠 후보 검토

| 후보 | 합치면 | 판단 |
|---|---|---|
| 알림 넷(`notification_log` · `_receiver` · `_inbox` · `_mute`) + `user_pref` | `notification_mute` 를 `user_pref` 의 배열 칸으로 | **진행하지 않음.** 표 하나가 줄지만 알림 생성(03-flows 17)이 받는 계정을 고를 때 쓰는 조인이 배열 검사로 바뀐다. `notification_mute` 는 칸 셋, 마이그레이션 · 백업 부담은 거의 같다 |
| 접근 통제 여섯(`ip_allowlist` · `ip_setting` · `ip_restricted_user` · `block` · `login_lock` · `device_cookie`) | `ip_setting`(한 줄짜리 설정)을 `app_setting` 으로 | **진행하지 않음.** 02-data-model 이 "`ip_setting` 은 접근 통제 전용, `app_setting` 은 일반 설정" 으로 일부러 나눴다. `proxy.ts` 가 매 요청 읽는 표라 일반 설정과 섞지 않는 편이 안전하다 |
| 권한 그룹 넷(`perm_group` · `_grant` · `user_perm_group` · `user_perm_grant`) | — | 그룹 · 그룹 권한 · 사람의 그룹 · 사람의 개별 권한은 흔한 역할 기반 권한 모양이다. 합칠 것이 없다 |
| 환율 · 물가(`fx_rate` · `cpi_rate`) | — | 키(통화 · 날짜 / 해)와 쓰는 계산이 다르다 |

## 4. 남은 정리 거리 → 지적

- `ip_setting.noticeMutedAt` 은 2026-11-27(단계 U-12b) 부터 쓰지 않는 칸이다. 02-data-model 이 "칸을 지우는 것은 앞으로만 가는 마이그레이션 규칙대로 따로 한다" 고 적어 두었다. 코드에는 스키마 한 줄 · 변경 이력 이름표 한 줄 · 주석 한 줄만 남았다.
- 운영 DB 가 생기기 전(rulebook 02-data "운영 DB 가 생기기 전에는 이 제약을 적용하지 않았다")이라 지금은 마이그레이션 한 번으로 지울 수 있다. 운영 배포 뒤에는 두 번에 나눠야 하므로 **지금 지우는 편이 작업이 적다** → 13-237 · R-170.

## 5. 복잡도에 대한 의견

모델 수는 기능 수를 따라 늘었고(단계 1 ~ 9 · U · 리뷰), 쓰지 않는 표는 없다. 1인 운영의 실제 부담은 표 개수보다 **운영 배포 절차(P-2)** 와 **보존 기간이 표마다 다른 점**(02-data-model "보존 기간" 표)에서 온다. 표를 줄이는 정리는 지금 하지 않고, 새 기능을 더할 때 "새 표 대신 기존 표의 칸으로 되는가" 를 먼저 묻는 것으로 갈음한다.
