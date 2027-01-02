# 03 서비스

## service 함수의 형식

```ts
export async function 동사명사(ctx: Ctx, input: Input): Promise<Dto> {
  // 1 객체 인가
  // 2 트랜잭션 안에서 상태 변경 + 이력 기록
  // 3 dto 로 변환해 반환
}
```

`ctx` 는 항상 첫 번째 인자로 전달한다. 호출 주체를 식별할 수 없으면 인가를 검증할 수 없기 때문이다.

## 함수 이름 접두어

export 하는 service 함수의 이름은 아래 접두어로 시작한다. **같은 동작에 접두어를 둘 이상 사용하지 않는다** — `delete` 8곳과 `remove` 1곳, `update` 11곳과 `set` 1곳이 혼용된 사례가 가장 최근에 작성한 코드에서 발견되었다(리뷰 01 R-6 다). `tests/arch/service.test.ts` 가 이 표를 읽어 검사한다.

| 접두어 | 설명 |
|---|---|
| `list` | 여러 건 조회 |
| `get` | 단건 조회. 없으면 `NotFound` 를 발생시킨다 |
| `find` | 조건 조회. 결과가 없는 것도 정상이므로 `null` 을 반환한다 |
| `count` | 건수 |
| `create` | 생성 |
| `update` | 기존 데이터 수정. `set`·`change`·`modify` 는 사용하지 않는다 — 단, 아래 도메인 동작은 예외 |
| `delete` | 삭제. `remove` 는 사용하지 않는다 |
| `upsert` | 있으면 수정하고 없으면 생성한다. **두 경로가 모두 존재할 때만** 사용한다 |

상태 전이처럼 **이벤트 이름이 있는 동작**은 해당 동사를 사용한다(03-flows 의 이벤트 목록). CRUD 접두어로 일반화하면 함수 이름에서 도메인 동작을 식별할 수 없다.

| 접두어 | 용도 |
|---|---|
| `assign` · `release` · `record` | 계정 할당·해제, 공용계정 명단 기록, **자동 차단 해제**(`BLOCK_RELEASE`), 기기 반출 · 반입 기록(`CARRY_OUT` · `CARRY_IN`, 03-flows 29 · 리뷰 R-194) |
| `register` · `run` | 자산 등록, 자산 상태 전이 실행·일일 작업 |
| `terminate` · `archive` · `adjust` | 계약 해지·보관, 월 환산 보정 |
| `rebuild` | 예전 규칙으로 남은 월 환산을 계약 개월 수로 재생성(`rebuildStaleMonths`, 리뷰 R-34 — `scripts/contract-months-rebuild.ts` 가 한 번 호출한다). 계약 저장 시의 재생성은 `create` · `update` 내부에서 실행된다 |
| `change` | 임직원 상태 전이(`PERSON_STATUS`) |
| `confirm` | 지원 종료 판정 확인, IP 제한 확인(`IP_GUARD_CONFIRM`), 접속 위치 미확인 줄 확인(`ACCESS_LOCATION_REVIEW`, 03-flows 30 · 리뷰 R-195) |
| `escalate` | 자동 차단을 영구 차단으로 올림(`BLOCK_PERMANENT`) |
| `report` · `dismiss` | 분실 신고(`LOST_REPORT`) · 분실 종결(`LOST_DISMISS`). 확정은 `confirm`(`LOST_CONFIRM`) |
| `check` · `close` | 실사 항목 확인(`AUDIT_CHECK`) · 실사 회차 마감(`AUDIT_ROUND_CLOSE`). 회차 열기는 `create` |
| `apply` · `discard` · `revert` | CSV 가져오기 적용(`IMPORT_APPLY`) · 버리기(`IMPORT_DISCARD`) · 되돌리기(`IMPORT_REVERT`). 올리기는 `create`(`IMPORT_UPLOAD`). 퇴사 취소(`revertPersonLeft`, `PERSON_STATUS`, R-23)도 `revert` 다. 접속 위치 가져오기의 적용(`applyAccessImport`, `ACCESS_LOCATION_IMPORT`)도 `apply` 다 — 미리보기는 `get` |
| `regrade` | 등급 재산정 |
| `extend` | 보조저장매체 대여 연장(`LOAN_EXTEND`, 03-flows 28 · 리뷰 R-193) · 반입 연장(`CARRY_EXTEND`, 03-flows 29 · 리뷰 R-194). 예정일만 변경한다 — 일반 필드 수정(`update`)과 구분한다 |
| `move` | 분류를 다른 상위 아래로 옮김(`CLASS_MOVE`, 03-flows 20) — 상위와 하위 전체의 단계를 변경한다. 이름 · 코드 수정(`update`)과 구분한다. 이동 전 미리보기는 `get`(`getClassMoveImpact`) |
| `dispose` | 퇴사자 파기(`PERSON_DISPOSE`) — 보유기간이 지난 사람의 이름 · 이메일을 복원할 수 없게 비식별 처리한다(2026-11-19, 03-flows 18). 행을 삭제하지 않으므로 `delete` 를 사용하지 않는다 |
| `handle` · `reject` · `cancel` | 할당·해제 요청 처리(할당 · 해제는 `ACCOUNT_ASSIGN` · `ACCOUNT_RELEASE`) · 거절(`ACCOUNT_REQUEST_REJECT`) · 요청한 사람의 취소(`ACCOUNT_REQUEST_CANCEL`). 관리 책임 이관의 거절 · 최고 관리자의 지정 취소도 `reject` · `cancel` 이고, 이관 확인은 `confirm` 이다(`permission_change` `MANAGER` — 2026-11-24 단계 U-5, 03-flows 21) |
| `link` | 클라우드 목록 대조의 연결 후보를 기존 자산에 연결 — 자산 속성 `resource_id` 를 채움(03-flows 31 "연결" · 리뷰 R-265). 후보에서 제외는 `dismiss` |

새 동사가 필요하면 이 표에 먼저 등록한다.

**트랜잭션 클라이언트의 이름은 `tx` 다.** `$transaction(async (tx) => …)` 의 콜백 인자와 보조 함수가 받는 `Prisma.TransactionClient` 인자 모두 `tx` 로 명명한다. 층 가드는 `prisma.<표>` 와 `tx.<표>` 패턴으로 다른 모듈의 테이블 접근을 검출하므로, 다른 이름을 사용하면 검사 대상에서 누락된다 — `tests/arch/layer.test.ts` 가 이름을 검사한다(리뷰 01 R-13).

**모듈은 `prisma.$transaction` 을 직접 쓴다.** `UnitOfWork` 는 자산(`asset`·`asset_event`)에만 사용한다 — 기존 구현이 이 패턴을 따르고, 상태 전이가 복잡해 테스트용 가짜 저장소(fake repository)를 주입할 가치가 있기 때문이다. 모든 모듈에 저장소 인터페이스와 구현을 추가하면 14개 모듈에서 파일 28개가 증가한다. DB 없는 단위 테스트라는 이점은 판정 로직을 순수 함수로 `rules.ts` 에 분리하는 것만으로 확보할 수 있다.

`uow` 를 사용하는 자산 코드에서는 두 번째 인자로 주입받거나 모듈 상단에서 import 한다.

| 대상 | 위치 |
|---|---|
| `UnitOfWork` 인터페이스 | `core/domain/asset/repo.ts` |
| Prisma 구현 (`unitOfWork`) | `core/infra/prisma/asset-repo.ts` |
| `Ctx` 타입 | `core/domain/auth/ctx.ts` |
| `requireCtx()` | `core/auth/require-ctx.ts` — 세션에서 Ctx 를 생성한다 |

저장소 메서드 이름은 `findById` · `findByAssetNo` · `save` 다. `find` 는 사용하지 않는다.

```ts
export type Ctx = {
  userId: string
  role: 'USER' | 'ADMIN' | 'SUPERADMIN'
  personId: string | null
}
```

## 트랜잭션 경계

상태를 변경하는 함수는 반드시 `uow.run` 안에서 완료한다.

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
await logEvent(...)   // 여기서 실패하면 이력이 누락된 변경이 커밋된다
```

읽기 전용 조회는 트랜잭션에 포함하지 않는다. 트랜잭션 유지 시간이 길어져 잠금 경합이 증가한다.

대상 수가 데이터 양에 따라 증가하는 저장은 `updateMany` · `createMany` 로 일괄 처리하고 제한 시간을 지정한다. Prisma 의 기본 제한 시간은 5초다(`07-pitfalls` 77).

### 만든 뒤 같은 트랜잭션에서 잇는 일 (2026-11-30, 03-decisions 13-93 · 리뷰 R-42)

하위 층 모듈이 생성한 행에 상위 층 모듈이 **같은 트랜잭션**에서 연관 데이터를 추가해야 하는 경우가 있다 — 직무(`directory`, 층 0)를 생성하면서 그 직무의 기본 라이선스(`account`, 층 1)를 함께 생성하는 경우다. 다른 모듈의 테이블에 직접 쓰면 층 규칙과 테이블 소유권 가드를 위반하고, 요청을 두 번으로 분리하면 한쪽만 저장되어 원자성이 깨질 수 있다. 이를 위해 core 의 확장점 `onCreate` 를 사용한다(04-architecture "모듈이 core 에 맡기는 것").

```ts
// 만드는 쪽(directory) — 자기 트랜잭션 안에서, 이력까지 기록한 뒤 호출한다. extra 는 해석하지 않고 전달한다
await prisma.$transaction(async (tx) => {
  const row = await tx.jobRole.create({ data })
  await writeChangeLog(tx, ctx, { entity: 'job_role', entityId: row.id, type: 'ROLE_CREATE', … })
  await runCreateHooks('job_role', tx, ctx, row.id, input.extra)
})

// 연결하는 쪽(account) — modules/account/hooks.ts. 전달받은 tx 로만 쓰기를 수행한다
export const onJobRoleCreate: CreateHook = async (tx, ctx, id, extra) => {
  const items = parseJobDefaultItems(extra)          // 형식 검증(rules.ts — 순수 함수)
  if (items.length === 0) return
  await writeJobDefaultsTx(tx, ctx, id, items)       // updateJobDefaults 와 같은 규칙 함수
}
```

- **훅은 전달받은 `tx` 로만 쓰기를 수행한다.** `modules/<이름>/hooks.ts` 에 두고, 이 파일은 `prisma` 를 호출하지 않는다. 훅이 호출하는 service 함수는 이름이 `…Tx` 로 끝나고 첫 번째 인자로 `tx` 를 받으며, 함수 본문에도 `prisma.` 호출이 없어야 한다(`tests/arch/hooks.test.ts`).
- **검증 규칙은 한 곳에 둔다.** 형식 검증 · 권한 · 제한 규칙은 독립 service 함수(예: `updateJobDefaults`)와 훅이 같은 `…Tx` 함수를 공유한다.
- **예외가 발생하면 전체가 롤백된다.** 훅이 `Invalid` · `Forbidden` 을 발생시키면 생성하는 쪽의 행과 이력도 커밋되지 않는다.
- **`extra` 는 모듈 id 로 구분한다.** 화면이 전송한 `extra` 는 `{ <모듈 id>: 값 }` 형식이고 core 가 해당 모듈의 값만 전달한다. 등록된 훅이 없는 모듈 id 가 포함되면 core 가 `Invalid` 로 거부한다 — 처리할 수 없는 값을 오류 없이 폐기하지 않는다.
- 훅의 등록은 `slot.ts` 의 `onCreate` 칸(지연 로더)이고, `modules/index.ts` 를 거친다(절대 규칙 4).

## 변경 이력을 남긴다

**상태를 변경하는 service 함수는 같은 트랜잭션에서 이력을 남긴다.** 자산은 `asset_event`, 그 밖은 `change_log` 다. 이력 기록이 실패하면 상태 변경도 롤백된다 — 절대 규칙 6.

사용자 조작이 아닌 변경(일일 작업의 보관 기간 정리 등)은 `writeSystemChangeLog` 로 남긴다. 수행자가 없고 `source` 가 `system` 이다. 가드는 이를 `writeChangeLog` 와 동일한 이력 기록으로 인정하며, 쓰기와 같은 트랜잭션 경계 안에 있어야 한다.

**관리 책임자 지정 · 이관의 대기 필드**(`managerPendingId`) 변경은 `permission_change`(`MANAGER`)에 이력을 기록한다(03-flows 21 — 요청 · 거절 · 취소는 이 테이블에만 남는다). core 의 `recordManagerChange` 로 기록하고, 가드는 이것도 이력 기록으로 인정한다(2026-11-24 단계 U-5). 트랜잭션을 전달받는 보조 함수(`…Tx(tx, …)`)가 기록한 이력은 이를 호출한 함수의 이력으로 인정한다 — 쓰기 검사도 같은 방식으로 보조 함수까지 추적한다.

**보관 기간이 지난 로그 테이블을 일괄 삭제할 때**(`asset_event` · `login_log` · `notification_log`)는 행 단위가 아니라 **실행 1회당 1건**의 이력을 기록한다. `entityId` 는 기준일(`YYYY-MM-DD`), `before` 는 `{ count, before }` 다. 삭제한 행이 없으면 기록하지 않는다 — 일일 작업이 빈 이력을 누적하지 않고, 연속으로 두 번 실행해도 결과가 같다(멱등성). 삭제한 내용(시도한 아이디·알림 본문)은 이력에 복제하지 않는다.

일일 작업은 쓰기가 없어도 `service.ts` 에 `run` 접두어로 구현하고 `slot.ts` 의 `jobs` 에 등록한다. 기준 시각은 `now = new Date()` 인자로 받는다 — 테스트에서 시각을 주입해 경계 조건을 검증한다. 날짜 계산은 `core/domain/day.ts` 만 사용한다(`kstToday` · `shiftDayYears` · `kstDayStart` · `dayIndex`).

### 이력을 따로 남기지 않는 자리

**테이블 자체가 이력인 경우**와 **파생값인 경우**에는 `change_log` 에 기록하지 않는다. 같은 사실을 두 테이블에 저장하면 데이터 불일치가 발생할 수 있다.

| 대상 | 이유 | 결정일 |
|---|---|---|
| `eol_review` (`confirmEol`) | 행 하나가 곧 "누가 언제 무엇으로 확인했다" 는 기록이다. 판정·확인자·시각·확인 당시 OS 를 모두 포함한다 | 2026-11-07 |
| `cost_accrual` | 월 환산 파생값이다. 원인인 계약·결제 변경이 이미 `change_log` 에 남으므로, 파생값까지 기록하면 계약 1회 수정에 이력 수십 건이 생성된다 | 단계 4 |
| `plan_seat_month` | 플랜의 월별 시트 · 단가 파생값이다(02-data-model, 03-decisions 13-121). 원인인 플랜 · 계정 변경(`PLAN_*` · `ACCOUNT_*`)이 이미 `change_log` 에 남고, 변화 없는 달을 옮겨 만드는 작업(`plan-seat-month`)은 변경된 것이 없다 — `cost_accrual` 과 같다 | 2026-12-01 리뷰 R-38 |
| `cpi_rate` | 수집 작업(`cpi-collect`)이 외부에서 받은 소비자물가를 달마다 한 줄 넣는 표다(02-data-model, 03-decisions 13-189). 사람이 실행하지 않고, 이미 있는 달은 변경하지 않으며, 줄마다 받은 시각(`collectedAt`)과 출처(`source`)를 보유하고 있다 — 표 자체가 수집 기록이다. 환율 고시(`fx_rate`)와 같은 성격 | 2026-12-08 리뷰 R-101 |
| `training_sync_run` | 보안 교육 · 서약 자동 수집(`training-sync`)의 실행 기록이다(02-data-model, 03-decisions 13-290). 사람이 실행하지 않고, 행이 곧 "언제 무엇을 몇 건 받았다 · 실패 이유" 이라는 기록이다 — `cpi_rate` 와 같은 성격. 실제로 넣은 교육 · 서약 줄은 `TRAINING_SYNC` · `PLEDGE_SYNC` 로 `change_log` 에 남긴다 | 2026-12-23 리뷰 R-244 |
| `training_sync_unknown` | 같은 작업의 마지막 성공 실행에서 원장에 없던 이메일 목록이다. 실행마다 다시 쓰는 파생값이라 `cost_accrual` 과 같다 | 2026-12-23 리뷰 R-244 |
| `seat_sync_run` | 업무 도구 시트 자동 반영(`seat-sync`)의 실행 기록이다(02-data-model, 03-decisions 13-349 · 리뷰 R-293). 사람이 실행하지 않고, 행이 곧 "언제 무엇을 몇 건 반영했다" 는 기록이다. 반영된 할당 · 해제는 한 건씩 `change_log`(수행자 "자동 수집")에 남는다 | 2026-12-23 |
| `seat_sync_unmatched` | 같은 작업이 실행마다 다시 쓰는 확인 필요 공급자 할당 목록이다. 파생값이라 `training_sync_unknown` 과 같다. 사람이 연결하면 그 연결(`ACCOUNT_ASSIGN` 등)이 이력에 남는다 | 2026-12-23 |
| `people_sync_run` | 임직원 자동 반영(`people-sync`)의 실행 기록이다(02-data-model, 03-decisions 13-357 · 리뷰 R-300). `seat_sync_run` 과 같다 — 등록된 사람은 한 명씩 `change_log` `PERSON_CREATE`(수행자 "자동 수집")에 남는다 | 2026-12-25 |
| `people_sync_seen` | 같은 작업이 실행마다 다시 쓰는 "공급자에서 보인 주소" 기억이다. 파생값이라 `seat_sync_unmatched` 와 같다 | 2026-12-25 |
| `unlisted_app_run` | 원장에 없는 업무 도구 찾기(`unlisted-apps`)의 실행 기록이다(02-data-model, 03-decisions 13-359 · 리뷰 R-301). `seat_sync_run` 과 같다 | 2026-12-26 |
| `unlisted_app` | 같은 작업이 실행마다 이름 · 사용자 수 · 마지막으로 보인 시각을 새로 쓰고, 정규화 이름이 완전히 같은 소프트웨어에 자동으로 연결한다(03-flows 47 "원장 대조" — 사람의 판정이 아니다). 사람이 한 판정([소프트웨어로 등록] · [대상 아님] · [복원])은 한 건씩 `change_log` 에 남는다 | 2026-12-26 |
| `people_sync_check` | 같은 작업이 실행마다 다시 쓰는 확인 필요 줄이다. 파생값 — 사람이 처리하면(퇴사 처리 · 대상 아님) 그 처리가 `change_log` 에 남는다 | 2026-12-25 |
| `violation_case` | 수집 작업(`runViolationSync`)이 원장의 위반 상태를 따라 열고 닫는 판정 기록이다(03-flows 46 "수집") — 원장 변경이 아니라 `periodic_check_target` 과 같다. 사람이 하는 조치 기록(`recordViolationAction`)은 `VIOLATION_ACTION` 으로 이력에 남긴다 | 2026-12-25 |
| `audit_item` | 행 하나가 곧 "그 회차에 누가 언제 이 자산을 확인했다" 는 기록이다(`checkedBy`·`checkedAt`). 자산 쪽 이력은 `asset_event` 의 `AUDIT_CHECK`·`AUDIT_MISS`·`AUDIT_ESCALATE` 가 남긴다. 회차를 열고 닫는 일은 `change_log` 에 남긴다 | 단계 7 — 위 원칙("테이블 자체가 이력")을 그대로 적용 |

**예외는 위 표에 등록된 항목으로 한정한다.** `tests/arch/service.test.ts` 의 `LOG_EXEMPT_TABLES` 가 이 목록과 같아야 하고, 더 이상 예외가 필요하지 않은 항목이 남아 있어도 가드가 실패한다.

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

`label` 에는 목록에서 대상을 식별할 수 있는 값을 저장한다 — 자산번호, 분류 이름과 코드 등. 값이 없으면 이력 화면에서 건마다 변경 전후 jsonb 를 직접 비교해야 한다.

이벤트 이름은 `docs/design/03-flows.md` 의 목록에서 선택한다. 새 이름이 필요하면 그 문서를 먼저 수정한다.

## 커밋 후 처리

알림 발송·파일 쓰기·외부 호출은 트랜잭션 **밖**에서 한다.

```ts
const result = await uow.run(...)
await queueNotification({ kind: 'ASSIGNED', targetId: result.id })  // 커밋 후
return result
```

트랜잭션 안에서 발송하면 메일 서버의 응답 지연만큼 트랜잭션이 유지되고, 알림 실패가 상태 변경의 롤백으로 이어진다.

외부 요청은 `core/infra/outbound.ts` 의 공통 함수로 보낸다(2027-01-02, 03-decisions 13-460). 기준과 적용 시점은 `docs/design/06-tech-choices.md` "외부 요청 공통 함수" 에 있다.

## 조회 건수 제한

`take` 로 건수를 제한한 조회의 결과는 **화면에 표시할 행**으로만 사용한다. 합계 · 건수 · 비율 · 순위는 조건에 맞는 모든 행으로 계산한다(2026-12-31, 03-decisions 13-401 · 리뷰 R-353).

| 용도 | 구현 |
|---|---|
| 화면에 표시하는 건수 | `count` 또는 `groupBy`. 목록의 `length` 를 사용하지 않는다 |
| 합계 · 비율 · 순위 | `aggregate` · `groupBy`, 또는 필요한 열만 `select` 한 전체 조회 |
| 행이 계속 증가하는 목록 | `pageRange` 로 계산한 `skip` · `take` 와 전체 건수, 화면은 `Pager`(04-ui "쪽 이동") |
| 최근 n건 · 검색 후보 | `take` 를 사용할 수 있다. 전체가 아님을 화면에 표시하고, 건수 계산에 사용하지 않는다 |

자료가 적으면 두 방식의 결과가 같으므로 테스트가 검출하지 못한다. DB 테스트는 제한 값을 초과하는 행을 준비한다.

## 객체 단위 인가

역할 기반 권한과 dto 만으로는 특정 객체에 대한 접근 권한을 검증할 수 없다. 아래 네 지점에서 객체 단위로 검증한다.

| 지점 | 확인 |
|---|---|
| 조회 | `canRead(ctx, asset)` |
| 수정 | `canWrite(ctx, asset)` |
| 첨부 다운로드 | `canReadAttachment(ctx, attachment)` — **첨부 행을 조회해 인가를 확인한 뒤 파일을 읽는다** |
| 내보내기 | 묶음이면 파일을 읽기 전에 `canReadExport(ctx, snapshot)` 를 확인한다. 목록이면 조회 범위를 먼저 제한한 뒤 조회한다 |

다운로드 지점의 목록과 정책은 `docs/design/07-permissions.md` "내려받기 지점" 표가 정본이다. `tests/arch/authz.test.ts` 가 해당 표와 코드를 대조하고, `[id]` 경로의 service 함수가 정책 함수를 호출하는지 검사한다(단계 8).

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

존재하지 않는 경우와 권한이 없는 경우를 구분해 응답하지 않는다. 구분하면 객체의 존재 여부가 노출되므로 둘 다 404 를 반환한다.

## 파일로 내보내는 CSV

CSV 생성은 `core/domain/csv/write.ts` 로 일원화한다(단계 8). 즉시 내보내기의 변경 이력 · 로그인 이력 파일도 이 모듈을 사용한다(2026-11-29 — 변경 이력 화면의 바로 받기는 삭제했다, 03-decisions 13-32). `tests/arch/csv.test.ts` 가 다른 파일에서 BOM 추가나 따옴표 이스케이프로 CSV 를 직접 생성하는 코드를 검출한다.

| 규칙 | 이유 |
|---|---|
| UTF-8 BOM, CRLF, 모든 필드를 따옴표로 감쌈 | 엑셀에서 한글·쉼표·줄바꿈이 손상되지 않는다 |
| **문자열 필드가 `=` `+` `-` `@` 탭·CR 로 시작하면 앞에 `'` 를 추가** | CSV 수식 주입(formula injection)을 차단한다. 엑셀은 해당 필드를 수식으로 실행하며, 자산 이름·사유 같은 사용자 입력이 그대로 출력되기 때문이다 |
| 숫자는 숫자 타입으로 전달 | 음수 금액에 `'` 가 추가되면 엑셀이 문자열로 인식한다. 이스케이프는 문자열 필드에만 적용한다 |

### 가져오는 CSV

CSV 해석은 `core/domain/csv/parse.ts` 로 일원화한다. 내보내기와 가져오기는 서로 역함수여야 한다: 내보낸 자산 목록을 수정하지 않고 가져오면 변경이 0건이다(2026-12-31, 03-decisions 13-402).

| 규칙 | 이유 |
|---|---|
| 수식 방지 기호 `'` 는 파서가 제거 | 제거하지 않으면 다시 가져올 때마다 값 앞에 `'` 가 저장된다 |
| 날짜는 `core/domain/day.ts` 의 함수 하나로 해석하고, 화면의 날짜 입력 칸(`parseDateInput`)도 같은 함수를 사용(13-455) | 정규식을 따로 작성하면 같은 날짜가 가져오기 종류나 화면에 따라 오류가 된다 |
| 수식 오류 값(`#N/A` · `#REF!` 등)은 저장하지 않음(13-455) | 찾기 수식으로 작성한 대장에 자주 있는 값이고, 텍스트 칸은 형식 검사가 없어 그대로 저장된다 |
| 지수 표기(`3.56938E+14`)는 텍스트 칸에 저장하지 않음 | 스프레드시트가 원래 숫자를 잃은 값이라 복구할 수 없다 |
| CP949 로 해석한 파일의 `?` 는 기존 값과 대조하고, 대조할 수 없으면 저장하지 않음(13-454) | 엑셀은 CP949 에 없는 글자를 `?` 로 대체해 저장한다. 글자를 저장하는 칸이 있는 가져오기를 추가하면 같은 판정 함수를 사용한다 |
| 내보내기의 열을 추가하거나 값의 표기를 변경하면 왕복 테스트를 함께 확인 | 한쪽만 변경하면 내보낸 파일을 가져올 수 없게 된다 |

## api 의 책임

입력 검증과 service 호출까지로 한정한다.

```ts
// modules/<이름>/api/assign.ts
export async function POST(req: Request) {
  const ctx = await requireCtx()
  const input = AssignInput.parse(await req.json())   // zod
  const result = await assignAsset(ctx, input)
  return Response.json(result)
}
```

api 에서 권한을 판정하지 않는다. 경로가 추가될 때마다 검증이 누락될 위험이 커진다.

## 입력 글자의 정규화 (2027-01-01, 13-436)

화면에 같게 표시되는 글자는 저장 값도 같아야 한다. 저장과 비교 전에 `core/domain` 의 함수 하나로 변환한다. 모듈마다 따로 변환하지 않는다.

| 글자 | 변환 |
|---|---|
| 분리형 한글(NFD) 등 여러 형식으로 표현되는 글자 | 결합형(NFC) |
| 폭 없는 공백(U+200B) · BOM(U+FEFF) · 방향 표시(U+200E · U+200F · U+202A ~ U+202E · U+2066 ~ U+2069) · 소프트 하이픈(U+00AD) · 단어 결합(U+2060) | 삭제 |
| 줄바꿈 없는 공백(U+00A0) · 좁은 공백(U+202F) · 전각 공백(U+3000) 등 유니코드의 공백 문자(`\p{Zs}`) | 일반 공백 |
| 줄바꿈이 없는 값의 탭과 연속한 공백(13-441) | 공백 하나. 줄바꿈이 있는 값(메모 등)은 그대로 유지한다 |

| 적용 위치 | 대상 |
|---|---|
| `core/http` `handler()` | 요청 본문(JSON)의 모든 문자열 |
| `core/domain/multi-filter.ts` `queryText` | 주소의 조회 조건과 검색어 |
| `core/domain/csv/parse.ts` `parseCsv` | CSV 의 열 제목과 값 |
| 파일 이름 정리 함수 | 업로드한 파일의 이름. 경로와 제어 문자를 삭제하고, 200자를 넘으면 확장자를 유지하고 이름을 자른다 |

- 저장 값에는 호환 정규화(NFKC)를 사용하지 않는다. 전각 문자와 원문자가 다른 글자로 변환된다. 판정용 비교에서 사용하는 기존 코드(`unlisted-apps.ts` · `report-flags.ts`)는 유지한다.
- 폭 없는 결합 문자(U+200C · U+200D)는 유지한다. 이모지와 일부 언어의 표기에 필요하다.
- 검색어의 `·` 는 변환하지 않는다. 저장된 이름의 `·` 가 그대로이므로 검색어에서만 변환하면 그 이름을 찾을 수 없다(13-441).
- 비밀번호는 정규화하지 않는다. 이미 저장한 해시와 달라져 로그인할 수 없게 된다. 비밀번호는 Better Auth 경로로만 전송되어 위 위치를 거치지 않는다.
- 외부 연동의 응답과 업로드 양식의 메모 칸(네트워크 구성도의 변경된 점 · 보안 조항의 메모)은 대상이 아니다. 메모 칸의 값은 검색과 중복 확인에 사용하지 않는다.

## 숫자 입력의 해석 (2027-01-01, 13-440)

금액 · 환율 · 시트 수는 화면에 표시되는 형식으로 붙여 넣는 경우가 많다. `core/domain/money-input.ts` 의 함수 하나로 해석하고, 화면은 저장 요청과 환산 줄에, CSV 가져오기는 판정에 사용한다. api 의 검사(`zMoney` · `zWon` · `zFxRate`)는 쉼표와 기호가 없는 값만 허용한다.

| 입력 | 처리 |
|---|---|
| 앞뒤 공백, 세 자리마다 있는 쉼표 | 제외한다 |
| 그 칸에서 선택한 통화의 기호(`currencySymbol`) 또는 통화 코드, 원화의 "원" | 제외한다. 부호는 기호 앞에 있어도 된다(`-₩12,000`) |
| 원 단위 칸과 시트 수의 `.00` | 제외한다. 0이 아닌 소수는 반올림하지 않고 거절한다 |
| 다른 통화의 기호, 세 자리가 아닌 쉼표(`12,00`), 그 밖의 글자 | 변환하지 않고 그대로 전송해 기존 문구로 거절한다 |

- 입력 중에 글자를 삭제하지 않는다. 구매가 칸의 쉼표만 예외다(13-407). 삭제하면 사용자가 입력한 값과 다른 숫자가 오류 없이 저장된다.
- `type="number"` 를 사용하지 않는다. 붙여 넣은 쉼표와 기호를 브라우저가 먼저 삭제해 위 규칙을 적용할 수 없다(Chromium 은 `12,00` 을 `1200` 으로 변환한다). 원 단위 칸과 시트 수는 `inputmode="numeric"`, 소수를 허용하는 칸은 `inputmode="decimal"` 이다.

## 에러

| 상황 | 발생시킬 오류 | 응답 |
|---|---|---|
| 없음 | `NotFound` | 404 |
| 권한 없음 | `Forbidden` | 404 |
| 입력 오류 | zod 오류 | 400 |
| 저장할 수 없는 글자(널 문자 · 짝이 없는 서로게이트) | `core/http` 가 요청 본문에서 일괄 판정한다. api 마다 검사하지 않는다(13-427 ⑤) | 400 |
| 상태 전이 불가 | `TransitionDenied` (`Conflict` 의 하위 타입) | 409 |
| 참조 남음 · 먼저 수정됨 등 그 밖의 충돌 | `Conflict` | 409 |

에러 메시지에 이름·이메일·토큰을 포함하지 않는다. 식별자는 id 만 사용한다.

**상태 전이 오류에는 문장을 포함하지 않는다(리뷰 50).** `core/domain` 은 `core/locales` 를 참조할 수 없다(절대 규칙 5). 따라서
`TransitionDenied` 에는 시도한 동작 · 현재 상태 · 허용 상태를 **코드 값으로만** 담고, api 응답을 처리하는 단일 지점
(`core/http/respond.ts`)이 `core/locales` 의 `transitionText` 로 화면 문구를 생성한다 — "재고인 자산만 할당할 수 있습니다.
지금 상태는 사용 중입니다." 영문 상태 코드(`IN_STOCK` 등)를 메시지에 포함하지 않는다. 화면에 그대로 노출된다.

## 로그

```ts
// 금지
logger.info({ user: session.user }, '로그인')     // 이름·이메일이 모두 기록된다
logger.info({ token: session.token }, '세션')     // 토큰 원문
log.error({ job, err: String(e) }, '작업 실패')   // 오류 본문에 충돌한 행의 값이 포함된다

// 올바름
logger.info({ userId, ip }, '로그인')
logger.info({ sessionHash: sha256(token) }, '세션')
log.error({ job, ...errFields(e) }, '작업 실패')  // 오류는 이름과 코드(P2002 등)만
```

`core/infra/log.ts` 의 마스킹 처리는 키 이름의 부분 일치와 중첩된 값까지 검사하지만 **최후의 방어 수단**이다. 호출부에서 민감 정보를 전달하지 않는 것이 우선이다.

이 규칙은 **애플리케이션 로그**에 적용한다. DB 의 `login_log.attemptedId` 는 예외다. 존재하지 않는 계정으로 시도한 식별자가 있어야 공격 패턴을 분석할 수 있으므로 원문을 저장하고, 보관 기간 1년이 지나면 정리 작업이 삭제한다. 목적과 보관 기간이 정의된 기록은 로그가 아니라 데이터로 분류한다.

## 역할은 policy.ts 에서만 참조한다

service·api·화면은 `ctx.role` 을 직접 참조하지 않고 `core/domain/auth/policy.ts` 의 `can*` 함수를 사용한다.

```ts
// 금지
if (ctx.role === 'USER') throw new NotFound()
// 올바름
if (!canSeeCost(ctx)) throw new NotFound()
```

판정 지점이 추가되어도 호출 방식은 동일해야 한다. 이후 사용자 정의 권한으로 전환할 때 `policy.ts` 의 내부 구현만 변경하고 호출부는 유지하기 위해서다(07-permissions "앞으로"). 역할을 직접 참조하는 코드가 있으면 전환 시 해당 코드를 개별로 수정해야 한다.

`tests/arch/policy.test.ts` 가 직접 참조를 검출한다. 역할 참조가 허용되는 위치는 이 파일의 `ALLOWED` 목록으로 한정하며, 추가하려면 **해당 위치에서 참조해야 하는 근거를 기재해야 한다.**

새 판정을 만들 때 `can*` 은 **동기 함수로** 둔다. 비동기로 변경하면 모든 호출부에 `await` 가 필요하다. 판정에 필요한 값은 `requireCtx()` 가 `Ctx` 에 미리 로드한다.

## zod 스키마에 한국어 오류 문구를 지정한다

입력 검증이 실패했을 때 화면에 표시할 문구는 `zodMessage` 가 결정한다. **스키마에 지정한 문구가 있으면 이를 사용하고**, 없으면 `amountKrw 칸의 값이 올바르지 않습니다` 처럼 코드 필드 이름이 그대로 노출된다. 사용자는 `amountKrw` 의 의미를 알 수 없다.

```ts
// 금지 — 필드 이름이 그대로 노출된다
amountKrw: z.string().regex(/^-?\d{1,12}$/)
// 올바름
amountKrw: z.string().regex(/^-?\d{1,12}$/, '원화 금액은 정수로 적습니다. 환불은 앞에 - 를 붙입니다.')
```

오류 원인과 **올바른 입력 형식**을 함께 안내한다. 공통 스키마는 `core/http/zod.ts` 에 문구와 함께 정의되어 있다.
