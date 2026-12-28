# 03 서비스

## service 함수의 모양

```ts
export async function 동사명사(ctx: Ctx, input: Input): Promise<Dto> {
  // 1 객체 인가
  // 2 트랜잭션 안에서 상태 변경 + 이력 기록
  // 3 dto 로 변환해 반환
}
```

`ctx` 는 항상 첫 인자다. 누가 호출했는지 모르면 인가를 확인할 수 없다.

## 함수 이름 접두어

내보내는 service 함수는 아래 접두어로 시작한다. **같은 일을 두 가지로 부르지 않는다** — `delete` 8곳 옆에 `remove` 1곳, `update` 11곳 옆에 `set` 1곳이 가장 늦게 만든 자리에서 튀어나왔다(리뷰 01 R-6 다). `tests/arch/service.test.ts` 가 이 표를 읽어 검사한다.

| 접두어 | 뜻 |
|---|---|
| `list` | 여러 건 조회 |
| `get` | 한 건 조회. 없으면 `NotFound` 를 던진다 |
| `find` | 조건으로 찾는 조회. 없는 것이 정상이라 `null` 을 돌려준다 |
| `count` | 건수 |
| `create` | 새로 만든다 |
| `update` | 있는 것을 고친다. `set`·`change`·`modify` 로 쓰지 않는다 — 단, 아래 도메인 동작은 예외 |
| `delete` | 지운다. `remove` 로 쓰지 않는다 |
| `upsert` | 있으면 고치고 없으면 만든다. **실제로 그럴 때만** 쓴다 |

상태 전이처럼 **이벤트 이름이 있는 동작**은 그 동사를 쓴다(03-flows 의 이벤트 목록). CRUD 로 뭉개면 무엇이 일어나는지 이름에서 안 보인다.

| 접두어 | 쓰는 곳 |
|---|---|
| `assign` · `release` · `record` | 계정 할당·해제, 공용계정 명단 기록, **자동 차단 해제**(`BLOCK_RELEASE`), 기기 반출 · 반입 기록(`CARRY_OUT` · `CARRY_IN`, 03-flows 29 · 리뷰 R-194) |
| `register` · `run` | 자산 등록, 자산 상태 전이 실행·일일 작업 |
| `terminate` · `archive` · `adjust` | 계약 해지·보관, 월 환산 보정 |
| `rebuild` | 예전 규칙으로 남은 월 환산을 계약 개월 수로 다시 만듦(`rebuildStaleMonths`, 리뷰 R-34 — `scripts/contract-months-rebuild.ts` 가 한 번 부른다). 계약을 저장할 때의 다시 만들기는 `create` · `update` 안에서 돈다 |
| `change` | 임직원 상태 전이(`PERSON_STATUS`) |
| `confirm` | 지원 종료 판정 확인, IP 제한 확인(`IP_GUARD_CONFIRM`), 접속 위치 미확인 줄 확인(`ACCESS_LOCATION_REVIEW`, 03-flows 30 · 리뷰 R-195) |
| `escalate` | 자동 차단을 영구 차단으로 올림(`BLOCK_PERMANENT`) |
| `report` · `dismiss` | 분실 신고(`LOST_REPORT`) · 분실 종결(`LOST_DISMISS`). 확정은 `confirm`(`LOST_CONFIRM`) |
| `check` · `close` | 실사 항목 확인(`AUDIT_CHECK`) · 실사 회차 마감(`AUDIT_ROUND_CLOSE`). 회차 열기는 `create` |
| `apply` · `discard` · `revert` | CSV 가져오기 적용(`IMPORT_APPLY`) · 버리기(`IMPORT_DISCARD`) · 되돌리기(`IMPORT_REVERT`). 올리기는 `create`(`IMPORT_UPLOAD`). 퇴사 되돌리기(`revertPersonLeft`, `PERSON_STATUS`, R-23)도 `revert` 다. 접속 위치 가져오기의 적용(`applyAccessImport`, `ACCESS_LOCATION_IMPORT`)도 `apply` 다 — 미리보기는 `get` |
| `regrade` | 등급 재산정 |
| `extend` | 보조저장매체 대여 연장(`LOAN_EXTEND`, 03-flows 28 · 리뷰 R-193) · 반입 연장(`CARRY_EXTEND`, 03-flows 29 · 리뷰 R-194). 예정일만 바꾼다 — 칸 고치기(`update`)와 나눈다 |
| `move` | 분류를 다른 상위 아래로 옮김(`CLASS_MOVE`, 03-flows 20) — 상위와 하위 전체의 단계를 바꾼다. 이름 · 코드 수정(`update`)과 나눈다. 옮기기 전 미리보기는 `get`(`getClassMoveImpact`) |
| `dispose` | 퇴사자 파기(`PERSON_DISPOSE`) — 보유기간이 지난 사람의 이름 · 이메일을 되돌릴 수 없게 가린다(2026-11-19, 03-flows 18). 지우는 것이 아니라 `delete` 가 아니다 |
| `handle` · `reject` · `cancel` | 할당·해제 요청 처리(할당 · 해제는 `ACCOUNT_ASSIGN` · `ACCOUNT_RELEASE`) · 거절(`ACCOUNT_REQUEST_REJECT`) · 요청한 사람의 취소(`ACCOUNT_REQUEST_CANCEL`). 관리 책임 이관의 거절 · 최고 관리자의 지정 취소도 `reject` · `cancel` 이고, 이관 확인은 `confirm` 이다(`permission_change` `MANAGER` — 2026-11-24 단계 U-5, 03-flows 21) |
| `link` | 클라우드 목록 대조의 연결 후보를 기존 자산에 잇기 — 자산 속성 `resource_id` 를 채움(03-flows 31 "연결" · 리뷰 R-265). 후보에서 빼기는 `dismiss` |

새 동사가 필요하면 이 표에 먼저 적는다.

**트랜잭션 클라이언트의 이름은 `tx` 다.** `$transaction(async (tx) => …)` 의 콜백 인자도, 조각 함수가 받는 `Prisma.TransactionClient` 인자도 `tx` 로 적는다. 층 가드가 `prisma.<표>` 와 `tx.<표>` 를 찾아 남의 표를 만지는지 보므로, 다른 이름으로 받으면 그 접근이 판정 밖으로 나간다 — `tests/arch/layer.test.ts` 가 이름을 본다(리뷰 01 R-13).

**모듈은 `prisma.$transaction` 을 직접 쓴다.** `UnitOfWork` 는 자산(`asset`·`asset_event`)에만 쓴다 — 이미 그렇게 만들어져 있고 상태 전이가 복잡해 가짜 저장소를 끼울 값이 있기 때문이다. 모듈마다 저장소 인터페이스와 구현을 두 벌씩 더 만들면 14개 모듈에서 파일 28개가 늘고, 그 대가로 얻는 "DB 없는 테스트" 는 순수 판단을 `rules.ts` 로 빼면 이미 얻어진다.

`uow` 를 쓰는 자산 쪽에서는 두 번째 인자로 받거나 모듈 상단에서 import 한다.

| 무엇 | 어디 |
|---|---|
| `UnitOfWork` 인터페이스 | `core/domain/asset/repo.ts` |
| Prisma 구현 (`unitOfWork`) | `core/infra/prisma/asset-repo.ts` |
| `Ctx` 타입 | `core/domain/auth/ctx.ts` |
| `requireCtx()` | `core/auth/require-ctx.ts` — 세션에서 Ctx 를 만든다 |

저장소 메서드 이름은 `findById` · `findByAssetNo` · `save` 다. `find` 라고 쓰지 않는다.

```ts
export type Ctx = {
  userId: string
  role: 'USER' | 'ADMIN' | 'SUPERADMIN'
  personId: string | null
}
```

## 트랜잭션 경계

상태를 바꾸는 함수는 반드시 `uow.run` 안에서 끝낸다.

```ts
// 올바름
return uow.run(async ({ asset, event }) => {
  const before = await asset.findById(id)
  const after = assign(before, holderId, cia)
  await asset.save(after)
  await event.append({ assetId: id, type: 'ASSIGN', before, after, actorId: ctx.userId, source: 'ui' })
  return after
})
```

```ts
// 금지 — 이력이 트랜잭션 밖에 있다
await uow.run(({ asset }) => asset.save(after))
await logEvent(...)   // 여기서 실패하면 이력 없는 변경이 남는다
```

읽기만 하는 조회는 트랜잭션에 넣지 않는다. 잠금이 길어진다.

### 만든 뒤 같은 트랜잭션에서 잇는 일 (2026-11-30, 03-decisions 13-93 · 리뷰 R-42)

아래 층 모듈이 만든 줄에 위 층 모듈이 **같은 트랜잭션**으로 이어 써야 할 때가 있다 — 직무(`directory`, 층 0)를 만들면서 그 직무의 기본 라이선스(`account`, 층 1)를 함께 만드는 일이다. 남의 표를 직접 쓰면 층 규칙과 표의 주인 가드에 걸리고, 두 번 보내면 하나만 들어갈 수 있다. 그래서 core 의 창구 `onCreate` 를 쓴다(04-architecture "모듈이 core 에 맡기는 것").

```ts
// 만드는 쪽(directory) — 자기 트랜잭션 안에서, 이력까지 남긴 뒤 부른다. extra 는 열어 보지 않는다
await prisma.$transaction(async (tx) => {
  const row = await tx.jobRole.create({ data })
  await writeChangeLog(tx, ctx, { entity: 'job_role', entityId: row.id, type: 'ROLE_CREATE', … })
  await runCreateHooks('job_role', tx, ctx, row.id, input.extra)
})

// 잇는 쪽(account) — modules/account/hooks.ts. 받은 tx 로만 쓴다
export const onJobRoleCreate: CreateHook = async (tx, ctx, id, extra) => {
  const items = parseJobDefaultItems(extra)          // 모양 검사(rules.ts — 순수 함수)
  if (items.length === 0) return
  await writeJobDefaultsTx(tx, ctx, id, items)       // updateJobDefaults 와 같은 규칙 함수
}
```

- **갈고리는 받은 `tx` 로만 쓴다.** `modules/<이름>/hooks.ts` 에 두고, 그 파일은 `prisma` 를 부르지 않는다. 갈고리가 부르는 service 함수는 이름이 `…Tx` 로 끝나고 첫 인자로 `tx` 를 받으며, 그 몸통에도 `prisma.` 가 없다(`tests/arch/hooks.test.ts`).
- **규칙은 한 곳에 둔다.** 모양 검사 · 권한 · 막기 규칙은 따로 쓰는 service 함수(예: `updateJobDefaults`)와 갈고리가 같은 `…Tx` 함수를 지난다.
- **던지면 모두 되돌아간다.** 갈고리가 `Invalid` · `Forbidden` 을 던지면 만드는 쪽의 줄과 이력도 남지 않는다.
- **`extra` 는 모듈 id 로 나뉜다.** 화면이 보낸 `extra` 는 `{ <모듈 id>: 값 }` 모양이고 core 가 그 모듈 몫만 넘긴다. 등록된 갈고리가 없는 모듈 id 가 오면 core 가 `Invalid` 로 막는다 — 모르는 값을 말없이 버리지 않는다.
- 갈고리의 등록은 `slot.ts` 의 `onCreate` 칸(지연 로더)이고, `modules/index.ts` 를 거친다(절대 규칙 4).

## 변경 이력을 남긴다

**상태를 바꾸는 service 함수는 같은 트랜잭션에서 이력을 남긴다.** 자산은 `asset_event`, 그 밖은 `change_log` 다. 기록이 실패하면 변경도 되돌아간다 — 절대 규칙 6.

사람이 누르지 않은 변경(일일 작업의 보관 기간 정리 등)은 `writeSystemChangeLog` 로 남긴다. 수행자가 없고 `source` 가 `system` 이다. 가드는 `writeChangeLog` 와 같은 것으로 센다 — 트랜잭션 안에서, 쓰기와 같은 경계에서.

**관리 책임자 지정 · 이관의 대기 칸**(`managerPendingId`)을 바꾸는 일은 `permission_change`(`MANAGER`)가 이력이다(03-flows 21 — 요청 · 거절 · 취소는 그 표에만 남는다). core 의 `recordManagerChange` 로 남기고, 가드는 이것도 같은 것으로 센다(2026-11-24 단계 U-5). 트랜잭션을 받는 조각(`…Tx(tx, …)`)이 남긴 이력도 그 조각을 부른 함수의 것으로 센다 — 쓰기를 조각까지 따라가 세는 것과 같다.

**로그 표를 기간이 지나 한 번에 지울 때**(`asset_event` · `login_log` · `notification_log`)는 행마다가 아니라 **한 번에 한 줄**을 남긴다. `entityId` 는 기준일(`YYYY-MM-DD`), `before` 는 `{ count, before }` 다. 지운 것이 없으면 남기지 않는다 — 날마다 도는 작업이 빈 기록을 쌓지 않고, 이어서 두 번 돌아도 결과가 같다. 지운 내용(시도한 아이디·알림 본문)을 이력에 다시 적지 않는다.

일일 작업은 쓰기를 하지 않아도 `service.ts` 에 `run` 접두어로 두고 `slot.ts` 의 `jobs` 에 등록한다. 기준 시각은 `now = new Date()` 인자로 받는다 — 테스트가 시각을 넘겨 경계를 본다. 날짜 계산은 `core/domain/day.ts` 로만 한다(`kstToday` · `shiftDayYears` · `kstDayStart` · `dayIndex`).

### 이력을 따로 남기지 않는 자리

**그 표 자체가 이력일 때**와 **파생값일 때**는 `change_log` 를 쓰지 않는다. 같은 사실을 두 표에 넣으면 어긋날 자리만 생긴다.

| 자리 | 왜 | 정한 날 |
|---|---|---|
| `eol_review` (`confirmEol`) | 행 하나가 곧 "누가 언제 무엇으로 확인했다" 는 기록이다. 판정·확인자·시각·확인 당시 OS 를 전부 들고 있다 | 2026-11-07 |
| `cost_accrual` | 월 환산 파생값이다. 원인인 계약·결제 변경이 이미 `change_log` 에 남으므로, 파생값마다 또 남기면 계약 한 번 수정에 이력 수십 건이 생긴다 | 단계 4 |
| `plan_seat_month` | 플랜의 달별 좌석 · 단가 파생값이다(02-data-model, 03-decisions 13-121). 원인인 플랜 · 계정 변경(`PLAN_*` · `ACCOUNT_*`)이 이미 `change_log` 에 남고, 변화 없는 달을 옮겨 만드는 작업(`plan-seat-month`)은 바뀐 것이 없다 — `cost_accrual` 과 같다 | 2026-12-01 리뷰 R-38 |
| `cpi_rate` | 수집 작업(`cpi-collect`)이 바깥에서 받은 소비자물가를 달마다 한 줄 넣는 표다(02-data-model, 03-decisions 13-189). 사람이 누르지 않고, 이미 있는 달은 바꾸지 않으며, 줄마다 받은 시각(`collectedAt`)과 출처(`source`)를 들고 있다 — 표 자체가 수집 기록이다. 환율 고시(`fx_rate`)와 같은 성격 | 2026-12-08 리뷰 R-101 |
| `training_sync_run` | 보안 교육 · 서약 자동 수집(`training-sync`)의 실행 기록이다(02-data-model, 03-decisions 13-290). 사람이 누르지 않고, 행이 곧 "언제 무엇을 몇 건 받았다 · 실패 까닭" 이라는 기록이다 — `cpi_rate` 와 같은 성격. 실제로 넣은 교육 · 서약 줄은 `TRAINING_SYNC` · `PLEDGE_SYNC` 로 `change_log` 에 남긴다 | 2026-12-23 리뷰 R-244 |
| `training_sync_unknown` | 같은 작업의 마지막 성공 실행에서 원장에 없던 이메일 목록이다. 실행마다 다시 쓰는 파생값이라 `cost_accrual` 과 같다 | 2026-12-23 리뷰 R-244 |
| `seat_sync_run` | 업무 도구 시트 자동 반영(`seat-sync`)의 실행 기록이다(02-data-model, 03-decisions 13-349 · 리뷰 R-293). 사람이 누르지 않고, 행이 곧 "언제 무엇을 몇 건 반영했다" 는 기록이다. 반영된 할당 · 해제는 한 건씩 `change_log`(수행자 "자동 수집")에 남는다 | 2026-12-23 |
| `seat_sync_unmatched` | 같은 작업이 실행마다 다시 쓰는 확인 필요 공급자 배정 목록이다. 파생값이라 `training_sync_unknown` 과 같다. 사람이 연결하면 그 연결(`ACCOUNT_ASSIGN` 등)이 이력에 남는다 | 2026-12-23 |
| `people_sync_run` | 임직원 자동 반영(`people-sync`)의 실행 기록이다(02-data-model, 03-decisions 13-357 · 리뷰 R-300). `seat_sync_run` 과 같다 — 등록된 사람은 한 명씩 `change_log` `PERSON_CREATE`(수행자 "자동 수집")에 남는다 | 2026-12-25 |
| `people_sync_seen` | 같은 작업이 실행마다 다시 쓰는 "공급자에서 보인 주소" 기억이다. 파생값이라 `seat_sync_unmatched` 와 같다 | 2026-12-25 |
| `unlisted_app_run` | 원장에 없는 업무 도구 찾기(`unlisted-apps`)의 실행 기록이다(02-data-model, 03-decisions 13-359 · 리뷰 R-301). `seat_sync_run` 과 같다 | 2026-12-26 |
| `unlisted_app` | 같은 작업이 실행마다 이름 · 사용자 수 · 마지막으로 보인 시각을 새로 쓰고, 정규화 이름이 완전히 같은 소프트웨어에 자동으로 잇는다(03-flows 47 "원장 대조" — 사람의 판정이 아니다). 사람이 한 판정([소프트웨어로 등록] · [대상 아님] · [복원])은 한 건씩 `change_log` 에 남는다 | 2026-12-26 |
| `people_sync_check` | 같은 작업이 실행마다 다시 쓰는 확인 필요 줄이다. 파생값 — 사람이 처리하면(퇴사 처리 · 대상 아님) 그 처리가 `change_log` 에 남는다 | 2026-12-25 |
| `violation_case` | 수집 작업(`runViolationSync`)이 원장의 위반 상태를 따라 열고 닫는 판정 기록이다(03-flows 46 "수집") — 원장 변경이 아니라 `periodic_check_target` 과 같다. 사람이 하는 조치 기록(`recordViolationAction`)은 `VIOLATION_ACTION` 으로 이력에 남긴다 | 2026-12-25 |
| `audit_item` | 행 하나가 곧 "그 회차에 누가 언제 이 자산을 확인했다" 는 기록이다(`checkedBy`·`checkedAt`). 자산 쪽 이력은 `asset_event` 의 `AUDIT_CHECK`·`AUDIT_MISS`·`AUDIT_ESCALATE` 가 남긴다. 회차를 열고 닫는 일은 `change_log` 에 남긴다 | 단계 7 — 위 원칙("그 표 자체가 이력")을 그대로 적용 |

**예외는 여기 적힌 것뿐이다.** `tests/arch/service.test.ts` 의 `LOG_EXEMPT_TABLES` 가 이 목록과 같아야 하고, 더는 위반하지 않는 항목이 남아 있으면 가드가 빨개진다.

```ts
await prisma.$transaction(async (tx) => {
  const before = await tx.classification.findUnique({ where: { id } })
  const after = await tx.classification.update({ ... })
  await writeChangeLog(tx, ctx, {
    entity: 'classification', entityId: id,
    type: 'CLASS_UPDATE', label: `${after.name} (${after.code})`,
    action: 'UPDATE', before, after,
  })
})
```

`label` 에는 목록에서 바로 알아볼 수 있는 값을 넣는다 — 자산번호, 분류 이름과 코드처럼. 이것이 없으면 이력 화면에서 매 건마다 전후 jsonb 를 펼쳐 비교해야 한다.

이벤트 이름은 `docs/design/03-flows.md` 의 목록에서 고른다. 새 이름이 필요하면 그 문서를 먼저 고친다.

## 커밋 후에 할 일

알림 발송·파일 쓰기·외부 호출은 트랜잭션 **밖**에서 한다.

```ts
const result = await uow.run(...)
await queueNotification({ kind: 'ASSIGNED', targetId: result.id })  // 커밋 후
return result
```

메일 서버가 느리면 트랜잭션이 그만큼 열려 있게 되고, 알림 실패가 상태 변경을 되돌리는 것도 맞지 않다.

## 객체 단위 인가

역할 권한과 dto 는 "이 건을 볼 자격"을 확인하지 않는다. 네 지점에서 따로 본다.

| 지점 | 확인 |
|---|---|
| 조회 | `canRead(ctx, asset)` |
| 수정 | `canWrite(ctx, asset)` |
| 첨부 다운로드 | `canReadAttachment(ctx, attachment)` — **첨부 행을 읽어 묻고, 그다음에 파일을 읽는다** |
| 내보내기 | 묶음이면 `canReadExport(ctx, snapshot)` 를 파일보다 먼저. 목록이면 범위를 먼저 좁힌 뒤 조회 |

내려받기 지점의 목록과 정책은 `docs/design/07-permissions.md` "내려받기 지점" 표가 정본이다. `tests/arch/authz.test.ts` 가 그 표와 코드를 맞춰 보고, `[id]` 경로의 service 함수가 정책을 부르는지 본다(단계 8).

```ts
// 금지 — id 만 받아서 그대로 조회
const asset = await repo.findById(input.id)
return toDto(asset)
```

```ts
// 올바름
const asset = await repo.findById(input.id)
if (!asset) throw new NotFound()
if (!canRead(ctx, asset)) throw new Forbidden()
return toDto(asset)
```

없는 것과 권한 없는 것을 구분해 응답하지 않는다. 둘 다 404 로 내보낸다. 존재 여부가 드러난다.

## 파일로 내보내는 CSV

CSV 를 만드는 곳은 `core/domain/csv/write.ts` 하나다(단계 8). 즉시 내보내기의 변경 이력 · 로그인 이력 파일도 이것을 쓴다(2026-11-29 — 변경 이력 화면의 바로 받기는 지웠다, 03-decisions 13-32). `tests/arch/csv.test.ts` 가 다른 파일이 BOM 이나 따옴표 겹치기로 CSV 를 직접 만드는 것을 막는다.

| 무엇 | 왜 |
|---|---|
| UTF-8 BOM, CRLF, 모든 칸을 따옴표로 감쌈 | 엑셀이 한글·쉼표·줄바꿈을 깨뜨리지 않는다 |
| **문자열 칸이 `=` `+` `-` `@` 탭·CR 로 시작하면 앞에 `'`** | 엑셀은 그런 칸을 수식으로 실행한다. 자산 이름·사유 같은 사용자 입력이 그대로 나간다 |
| 숫자는 숫자로 넘긴다 | 음수 금액에 `'` 가 붙으면 엑셀이 글자로 읽는다. 막는 것은 문자열 칸뿐이다 |

## api 가 하는 일

입력을 검증하고 service 를 부르는 것까지다.

```ts
// modules/<이름>/api/assign.ts
export async function POST(req: Request) {
  const ctx = await requireCtx()
  const input = AssignInput.parse(await req.json())   // zod
  const result = await assignAsset(ctx, input)
  return Response.json(result)
}
```

api 에서 권한을 판단하지 않는다. 경로가 늘 때마다 빠뜨릴 자리가 생긴다.

## 에러

| 상황 | 던질 것 | 응답 |
|---|---|---|
| 없음 | `NotFound` | 404 |
| 권한 없음 | `Forbidden` | 404 |
| 입력 오류 | zod 오류 | 400 |
| 상태 전이 불가 | `TransitionDenied` (`Conflict` 의 한 갈래) | 409 |
| 참조 남음 · 먼저 고쳐짐 등 그 밖의 충돌 | `Conflict` | 409 |

에러 메시지에 이름·이메일·토큰을 넣지 않는다. id 만 넣는다.

**상태 전이 오류에는 문장을 적지 않는다(리뷰 50).** `core/domain` 은 `core/locales` 를 읽지 못한다(절대 규칙 5). 그래서
`TransitionDenied` 에 무엇을 하려 했는지(동작) · 지금 상태 · 그 일을 할 수 있는 상태를 **코드로만** 싣고, api 응답 한 곳
(`core/http/respond.ts`)이 `core/locales` 의 `transitionText` 로 화면의 말을 만든다 — "재고인 자산만 할당할 수 있습니다.
지금 상태는 사용 중입니다." 영문 상태 코드(`IN_STOCK` 등)를 메시지에 끼워 넣지 않는다. 화면에 그대로 나간다.

## 로그

```ts
// 금지
logger.info({ user: session.user }, '로그인')     // 이름·이메일이 통째로 들어간다
logger.info({ token: session.token }, '세션')     // 토큰 원문
log.error({ job, err: String(e) }, '작업 실패')   // 오류 본문에 충돌한 행의 값이 들어 있다

// 올바름
logger.info({ userId, ip }, '로그인')
logger.info({ sessionHash: sha256(token) }, '세션')
log.error({ job, ...errFields(e) }, '작업 실패')  // 오류는 이름과 코드(P2002 등)만
```

`core/infra/log.ts` 의 가림막은 열쇠 이름을 포함 관계로 보고 값 안까지 훑지만 **마지막 그물**이다. 호출부가 넘기지 않는 것이 먼저다.

이 규칙은 **애플리케이션 로그**에 대한 것이다. DB 의 `login_log.attemptedId` 는 다르다. 없는 계정으로 시도한 식별자를 남겨야 공격 패턴을 볼 수 있으므로 원문을 저장하고, 보관 1년이 지나면 정리 작업이 지운다. 목적과 보관 기간이 정해진 기록은 로그가 아니라 데이터다.

## 역할은 policy.ts 에서만 읽는다

service·api·화면은 `ctx.role` 을 보지 않는다. `core/domain/auth/policy.ts` 의 `can*` 함수를 거친다.

```ts
// 안 된다
if (ctx.role === 'USER') throw new NotFound()
// 이렇게
if (!canSeeCost(ctx)) throw new NotFound()
```

판정 자리가 늘어도 호출 모양은 같아야 한다. 나중에 커스텀 권한으로 옮길 때 `policy.ts` 안쪽만 바뀌고 호출부는 그대로 남는다(07-permissions "앞으로"). 한 군데라도 역할을 직접 보면 그 코드만 역할 체계에 남아 따로 고쳐야 한다.

`tests/arch/policy.test.ts` 가 이것을 센다. 역할을 읽어도 되는 곳은 그 파일의 `ALLOWED` 에만 있고, 늘리려면 **왜 거기여야 하는지 쓸 수 있어야 한다.**

새 판정을 만들 때 `can*` 은 **동기 함수로** 둔다. 비동기로 바꾸면 호출부가 전부 `await` 가 된다. 판정에 필요한 값은 `requireCtx()` 가 `Ctx` 에 담아 온다.

## zod 스키마에 한국어 문구를 적는다

입력 검증이 막았을 때 화면에 나가는 말은 `zodMessage` 가 고른다. **스키마에 적은 문구가 있으면 그것을 쓰고**, 없으면 `amountKrw 칸의 값이 올바르지 않습니다` 처럼 코드 칸 이름이 그대로 나간다. 사용자에게 `amountKrw` 는 아무 뜻이 없다.

```ts
// 안 된다 — 칸 이름이 그대로 나간다
amountKrw: z.string().regex(/^-?\d{1,12}$/)
// 이렇게
amountKrw: z.string().regex(/^-?\d{1,12}$/, '원화 금액은 정수로 적습니다. 환불은 앞에 - 를 붙입니다.')
```

무엇이 틀렸는지와 **어떻게 적어야 하는지**를 함께 적는다. 자주 쓰는 조각은 `core/http/zod.ts` 에 모여 있고 거기에 이미 문구가 달려 있다.
