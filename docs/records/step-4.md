# 단계 4 — 소프트웨어 · 계정 · 계약 · 비용

`docs/roadmap.md` 의 단계 4 를 실제로 만드는 순서. 모듈 본보기와 복제 절차는 `step-2.md` 가 정본이므로 여기서 다시 적지 않는다. 이 문서는 **무엇을 어떤 순서로 만들고, 무엇이 이미 정해졌는지**만 적는다.

완료 조건: **월간 엑셀 수기 작업을 대체할 수 있다.**

## 시작 전에 정해진 것

단계 4 를 짜면서 설계에 빈 자리가 다섯 군데 드러났고 전부 답을 받았다. 코드를 쓰기 전에 설계 문서를 먼저 고쳤다.

| 무엇 | 정한 것 | 고친 문서 |
|---|---|---|
| 계약 ↔ 소프트웨어 연결 | `contract_target` **하나로만** 잇는다. `software.contractId` 를 두지 않는다 | 02-data-model |
| 라이선스 종류의 이름 | **"플랜"**(`license_plan`). "등급" 은 CIA 등급과 섞인다 | 06-glossary |
| 중도 해지 | 삭제가 아니라 `terminatedAt`. 다음 달부터 월 환산 0 | 02-data-model · 03-flows 12 |
| 계약 보관 | `archivedAt`. 목록에서 치우기만 하고 **비용은 그대로** | 03-flows 12 |
| 계약 삭제 | **결제가 하나도 없을 때만.** 결제가 있으면 DB 가 막는다 | 03-flows 12 |
| 환불 | 음수 결제 행으로 남긴다. 전표와 1:1 | 02-data-model |
| 플랜 없는 계정의 좌석 | 좌석을 쓴다고 적으려면 플랜이 있어야 한다 (CHECK) | 03-flows 10 |
| 같은 플랜 중복 보유 | 막는다. 다른 플랜 둘은 허용 | 03-flows 10 |
| 상한 없는 플랜 표시 | 막대 없이 `12 / 무제한` | screens · design-system |
| 퇴사자의 SaaS 계정 | 퇴사 처리를 **막지 않고** "회수 대기" 로 올린다 (자산은 막는다 — 기준이 다른 것이 의도다) | 03-flows |
| 좌석 초과 할당 | **경고하고 허용**한다. 막으면 원장을 거치지 않고 SaaS 에서만 추가한다 | 03-flows |
| 월 환산(`cost_accrual`) 생성 | **계약을 저장할 때 기간 전체를 한 번에** 만든다. 스케줄로 매월 쌓지 않는다 | 02-data-model |
| 모듈 층 | `cost`·`eol` → 층 2, `expiry` → 층 3. 전부 층 1 이면 같은 층끼리 부르게 되어 만들 수 없다 | 04-architecture · CLAUDE.md · roadmap |

### 모듈 층과 호출 방향

```
expiry (3)  ─┬→ cost (2)      계약 갱신일
             ├→ eol (2)       지원 종료        ← 단계 5 에서 붙는다
             └→ lifecycle (1) 보증 만료
cost (2)    ─┬→ lifecycle (1) 계약 대상이 자산
             └→ account (1)   계약 대상이 소프트웨어
account (1) ─→  directory (0) 계정 사용자
```

`expiry` 는 단계 4 에서 **보증 만료와 계약 갱신만** 본다. 지원 종료는 `eol` 이 단계 5 에 생기므로 그때 한 줄 더 붙인다.

## 순서

표를 먼저 다 만들고 화면을 나중에 붙인다. 스키마가 한 번에 드러나야 테이블 사이 제약을 빠뜨리지 않는다.

| 조각 | 내용 | 끝났다고 보는 기준 |
|---|---|---|
| **4-A** | 테이블 8개 · 마이그레이션 · 시드 | `migrate deploy` 가 빈 DB 에서 끝까지 돌고, 제약이 의도대로 막는지 psql 로 확인 |
| **4-B** | `account` 모듈 — service · reads · dto · api | DB 테스트로 좌석 집계와 회수 대기가 맞는지 |
| **4-C** | `cost` 모듈 — service · reads · dto · api | 계약 저장이 월 환산을 만들고, 대상 이름이 양쪽(자산·소프트웨어)에서 나오는지 |
| **4-D** | 화면 6개 | 브라우저로 끝까지 눌러보기 |
| **4-E** | `expiry` 모듈 + 스케줄러 토대 | 만료 알림이 하루치를 모아 한 통으로 남는지 |

조각마다 `docs/implementation/verify.md` 대로 돌리고 리뷰를 받는다. 4-A 는 화면이 없으므로 psql 과 DB 테스트가 검증의 전부다.

## 4-A · 테이블 8개

`prisma/schema/` 에 두 파일로 나눈다 — `account.prisma`, `cost.prisma`. 모듈과 파일을 맞춰 두면 모듈을 지울 때 무엇을 지울지 분명하다.

### software

| 칸 | 타입 | 비고 |
|---|---|---|
| id | uuid | |
| name | string | 유일 |
| vendor | string? | |
| type | enum | `saas` / `internal` / `package` |
| note | text? | |
| version | int | 낙관적 잠금 |

계약을 가리키는 칸이 없다. "지금 유효한 계약" 은 `contract_target` 을 타고 `contract.endDate` 로 고른다.

### license_plan

| 칸 | 타입 | 비고 |
|---|---|---|
| id | uuid | `(id, softwareId)` 유일 — 복합 외래키를 받친다 |
| softwareId | uuid | → software |
| name | string | `(softwareId, name)` 유일 |
| seatTotal | int? | **없을 수 있다** — 뷰어처럼 상한 없는 플랜 |
| unitPrice | decimal? | 참고값. 돈의 정본은 계약 금액이다 |
| currency | string? | ISO 4217 세 자리 |
| order | int | 화면 순서 |
| version | int | |

`seatTotal` 이 `null` 이면 막대를 그리지 않고 이용자 수만 센다. `0` 과 `null` 은 다르다 — `0` 은 "좌석을 다 뺐다", `null` 은 "상한이 없다".

### software_account

| 칸 | 타입 | 비고 |
|---|---|---|
| id | uuid | |
| softwareId | uuid | → software |
| planId | uuid? | → license_plan. `(planId, softwareId)` 복합 외래키 |
| personId | uuid? | 공용계정이면 없음 |
| isAdmin | bool | 권한 |
| consumesSeat | bool | **좌석 집계는 이것만 센다** |
| isShared | bool | 공용계정 |
| sharedAccountResponsibleId | uuid? | 공용계정 책임자 → person |
| loginId | string? | 그 서비스에서의 계정 식별자 |
| status | enum | `ACTIVE` / `SUSPENDED` / `RELEASED` |
| version | int | |

- `isAdmin` 과 `consumesSeat` 는 별개 축이다 (03-flows 10). 관리자이면서 좌석을 쓰지 않는 계정이 실제로 있다.
- **"회수 대기" 칸을 두지 않는다.** `personId` 가 가리키는 사람이 `LEFT` 인데 `status = ACTIVE` 면 그것이 회수 대기다. 칸으로 두면 두 값이 어긋날 자리가 생긴다.
- CHECK: `isShared = true` 면 `personId IS NULL`, `isShared = false` 면 `personId IS NOT NULL`.
- 인덱스: `(softwareId, planId)`, `(personId)`, `(sharedAccountResponsibleId)`, 부분 인덱스 `(personId) WHERE status = 'ACTIVE'`.
- CHECK: 공용계정에 책임자가 있고 개인 계정에는 없다. `consumesSeat` 를 켜려면 `planId` 가 있다.
- 부분 유니크: `(softwareId, personId, planId) WHERE status <> 'RELEASED'` — 같은 플랜 중복 보유 차단.

### shared_account_access

| 칸 | 타입 | 비고 |
|---|---|---|
| id, accountId, personId | | → software_account, person |
| recordedAt, recordedBy | | 기록 시각과 기록한 사람 |

**시점마다 행이 쌓인다.** 현재 명단을 덮어쓰지 않는다 (03-flows 11). 연 1회 실사와 책임자 변경 때 기록한다. 그래서 유니크 제약을 걸지 않는다 — 같은 사람이 여러 시점에 나온다.

### contract

| 칸 | 타입 | 비고 |
|---|---|---|
| id | uuid | |
| name | string | |
| vendor | string? | |
| cycle | enum | `annual` / `monthly` / `onetime` |
| amount | decimal | 계약 금액 (외화 그대로) |
| currency | string | |
| startDate, endDate | date | |
| renewDate | date? | 갱신 기준일. 없으면 `endDate` 를 쓴다 |
| autoRenew | bool | |
| terminatedAt | date? | **중도 해지일.** 적으면 다음 달부터 월 환산 0 |
| archivedAt | timestamptz? | **보관 시각.** 목록에서 치우기만 한다. 비용에 영향 없음 |
| version | int | |

계약은 **업체와의 약속**이다. 라이선스 이름·수량·단가는 `license_plan`, 계약서 파일은 `attachment` 에 있다.

### contract_target

| 칸 | 타입 | 비고 |
|---|---|---|
| id, contractId | | → contract |
| assetId | uuid? | → asset |
| softwareId | uuid? | → software |

**CHECK 로 둘 중 정확히 하나만 채운다.** 폴리모픽 FK 를 쓰지 않는 이유는 외래키 제약과 Prisma relation 을 잃기 때문이다 (02-data-model). 유니크: `(contractId, assetId)`, `(contractId, softwareId)`.

### payment

| 칸 | 타입 | 비고 |
|---|---|---|
| id, contractId | | |
| paidAt | date | |
| amountForeign | decimal? | 외화 금액 |
| currency | string? | |
| fxRate | decimal? | **수기 입력** |
| fxSource | string? | 환율을 어디서 봤는지 적는 칸. 자유 입력 |
| amountKrw | decimal(14,**0**) | 원화 확정 금액. 원에 소수점이 없다 |
| note | text? | 환불 이유 등 |

`(id, contractId)` 유니크 — 월 환산이 같은 계약의 결제만 가리키게 받친다. **환불은 음수 행으로 남긴다**(전표와 1:1). 외화를 적었으면 통화·환율도 적어야 한다(CHECK).

**환율은 한국수출입은행 공시를 자동으로 가져온다** — 4-C 에서 결정이 바뀌었다. 처음에는 수탁자를 늘리지 않으려 사람이 적기로 했으나, 매 계약마다 고시를 찾아 적는 공수가 실수를 부른다고 판단했다. 보내는 값은 **통화 코드와 날짜뿐**이므로 개인정보가 나가지 않고 수탁자에 해당하지 않는다(05-operations 외부 연동 표).

계약마다 **환율 자동 적용** 체크가 있다. 켜면 저장할 때 기준일 고시를 가져오고, 끄면 사람이 적는다. 수기로 적은 환율은 재생성이 덮지 않는다. 자동 적용은 **7일 안의 고시만** 쓴다 — 수집이 끊겼을 때 오래된 환율로 조용히 환산하지 않는다.

### cost_accrual

| 칸 | 타입 | 비고 |
|---|---|---|
| id, contractId | | |
| paymentId | uuid? | 실제 결제와 묶인 행 |
| period | string | `YYYY-MM` |
| amountKrw | decimal | |
| note | text? | 수기 보정 이유 |

**계약을 저장할 때 계약 기간 전체를 한 번에 만든다.** 유니크 `(contractId, period)`. 계약을 고쳐 저장하면 그 계약의 기간 행을 다시 만들되 **`paymentId` 가 붙은 행은 남긴다** — 이미 회계와 맞춰 둔 숫자를 지우지 않는다.

`(paymentId, contractId)` 복합 외래키는 **Restrict** 다. 월 환산이 물고 있는 결제는 지워지지 않는다 — `SetNull` 이면 "이 행은 남긴다" 는 표시가 조용히 풀리고, 그 뒤 계약 삭제로 함께 사라졌다(4-A 리뷰 치명 2).

해지하면 해지일 다음 달부터 금액을 **0 으로 고치고 `note` 에 이유를 적는다.** 행을 지우지 않는다.

### 마이그레이션 주의

- 폴더 이름은 **만드는 날 기준**으로 둔다. 미래 날짜를 손으로 적으면 이후 생성물이 그 앞에 끼어들어 빈 DB 배포가 깨진다 (07-pitfalls 20).
- CHECK 제약은 Prisma 스키마 문법으로 선언할 수 없다. 마이그레이션 SQL 에 직접 적고, **제약이 실제로 막는지 psql 로 넣어 본다** (verify.md 3단계와 같은 방식).
- 금액은 `Decimal` 로 둔다. 부동소수점으로 두면 월 환산 합계가 계약 금액과 어긋난다.

## 4-B · account 모듈 (층 1)

```
modules/account/
  slot.ts  reads.ts  dto.ts  service.ts  api/  pages/  locales/  tests/
```

`reads.ts` 가 공개할 것 — 층 2 의 `cost` 가 이것만 부른다.

| 함수 | 쓰는 곳 |
|---|---|
| `listSoftware(ctx)` | 계약 대상 고르기, 소프트웨어 현황 |
| `getSoftware(ctx, id)` | 계약 목록의 대상 이름 |
| `countSeats(ctx, softwareId)` | 현황의 좌석 바 (`consumesSeat` 만 센다) |
| `listReclaimPending(ctx)` | 회수 대기 — 퇴사자가 들고 있는 활성 계정 |

service 가 지킬 것:

- 좌석 초과는 **막지 않고** 결과에 초과 수를 담아 돌려준다. 화면이 경고를 띄운다.
- 좌석은 `consumesSeat` 가 켜진 **`ACTIVE`** 계정만 센다. 정지(`SUSPENDED`)는 세지 않는다.
- **계정 목록은 `USER` 에게 자기 것만 보낸다**(07-permissions). 질의에서 좁힌다 — 화면이 거르게 두지 않는다. 접근자 명단과 회수 대기는 담당자만 본다.
- 금액은 `canSeeCost` 가 없으면 dto 에서 필드를 **아예 뺀다.** 0 과 구분되어야 한다.
- 공용계정 책임자를 바꿔 저장할 때 **접근자 명단 입력을 요구한다** (03-flows 11). 명단 없이 저장되는 길을 두지 않는다.
- 계정 할당·해제와 `change_log` 기록을 같은 트랜잭션에 둔다. 자산이 아니므로 `asset_event` 가 아니라 `change_log` 다.
- 퇴사 처리는 `directory` 가 그대로 통과시킨다. `account` 는 회수 대기 목록을 **파생으로** 계산한다.

## 4-C · cost 모듈 (층 2)

`reads.ts` 가 공개할 것 — 층 3 의 `expiry` 가 부른다.

| 함수 | 쓰는 곳 |
|---|---|
| `listRenewals(ctx, within)` | 만료 알림 |
| `monthlyCost(ctx, target)` | 소프트웨어 현황의 월 비용 열 |

service 가 지킬 것:

- 계약 저장 → `cost_accrual` 기간 행 생성이 **한 트랜잭션**이다. 금액만 저장되고 별표가 비는 상태를 만들지 않는다.
- 갱신일 질의에 `coalesce(renewDate, endDate)` 를 쓰면 **두 인덱스를 모두 못 쓴다.** `renewDate is not null and renewDate between …` 과 `renewDate is null and endDate between …` 로 쪼개면 둘을 다 쓴다.
- 계약 삭제는 결제 건수를 먼저 세어 막고, 사람이 읽을 메시지를 준다. DB 도 막지만 메시지가 없다.
- 목록 기본 조회는 `archivedAt is null` 이다. 비용 집계는 **보관 여부를 보지 않는다** — 보관은 표시일 뿐이다.
- 월 환산 행이 많아질 수 있다(연 계약 12행, 3년 계약 36행). `createMany` 한 번으로 넣으므로 루프 질의가 아니다 — 30년 계약(360행) 생성 230ms, 재생성 117ms 로 질의는 넷뿐이다. 07-pitfalls 25 의 대상이 아니다.
- **목록 상한은 조용하다.** 계약 500건, 월 환산 2000행에서 잘린다. 비용 화면은 기간 필터를 필수로 둬 상한에 닿지 않게 한다(4-D).
- 대상 이름은 `lifecycle.reads` 와 `account.reads` 로 읽는다. 두 테이블을 직접 조인하지 않는다.
- 화면에 "월 비용"이라고만 적지 않는다. **실제 지출(`payment`)과 관리용 월 환산(`cost_accrual`)에 각각 이름을 붙인다** (03-flows 12).

## 4-D · 화면 6개

모두 만들었다. 계약은 목록만으로 쓸 수 없어 **상세와 등록·수정 폼**을 함께 붙였다.

| 화면 | 경로 | 소유 모듈 | 비고 |
|---|---|---|---|
| 소프트웨어 현황 | `/[locale]/software` | **cost** | 좌석(account.reads) + 월 비용·만료일(자기 테이블). 조합 화면이라 층 2 가 소유 |
| 소프트웨어 상세 | `/[locale]/software/[id]` | cost | 등급별 좌석, 계정 목록, 계약·결제 이력, 공용계정 책임자 |
| 계정 관리 | `/[locale]/accounts` | account | 양방향 조회, 관리자·좌석 토글 **각각**, 맨 위에 회수 대기 |
| 공용계정 | `/[locale]/accounts/shared` | account | 책임자 변경 시 명단 입력 요구 |
| 비용 대시보드 | `/[locale]/costs` | cost | 실제 지출과 월 환산을 **나란히** |
| 계약 목록 | `/[locale]/contracts` | cost | 대상(자산 또는 소프트웨어), 갱신일, 자동 갱신 |
| 계약 상세 | `/[locale]/contracts/[id]` | cost | 결제·월 환산 이력, 해지·보관·삭제 |
| 계약 등록·수정 | `/[locale]/contracts/new`, `/[id]/edit` | cost | 환율 자동 적용 체크, 대상 고르기 |

좌석 바는 사용률 5단계, D-day 는 `60/30/15` 네 단계다 (`design-system.md`). D-day 는 단계 3 에서 만든 `dayClass`·`dayText` 를 그대로 쓴다.

## 4-E · expiry 모듈 (층 3) 과 스케줄러

단계 4 에서 **스케줄 작업이 처음 생긴다.** `05-operations.md` 의 규정대로 만든다.

- `node-cron` 을 app 컨테이너 안에서 돌린다. 컨테이너를 늘리지 않는다.
- 작업마다 `pg_try_advisory_lock(hashtext('job:...'))` 을 잡고 시작한다. 배포 중 구·신 컨테이너가 60초쯤 함께 떠 있어 **인스턴스가 하나라는 가정이 깨진다.**
- 알림은 **외부 발송과 시스템 내 기록을 분리한다.** 메일이 못 가도 `notification_log` 에는 남아 로그인하면 알림함에서 보인다.
- 발송 경로는 `core/app/notify/` 에 둔다. 여러 모듈이 알림을 쓰므로 모듈 안에 두면 서로 부르게 된다.

만료 알림(매일 09:00)이 단계 4 에서 보는 것: 자산 보증 만료(`lifecycle.reads`), 계약 갱신일(`cost.reads`). 지원 종료는 단계 5.

## 완료 조건

| 확인 | 기준 |
|---|---|
| 소프트웨어와 등급을 등록하고 계정을 할당 | 좌석 수가 `consumesSeat` 만 세어 움직인다 |
| 좌석을 넘겨 할당 | 저장되고 현황에 `10석 중 11 사용` 으로 드러난다 |
| 관리자 토글만 켜기 | 좌석 수가 **변하지 않는다** |
| 퇴사 처리 | 자산은 막히고, 계정은 통과하며 회수 대기에 올라온다 |
| 공용계정 책임자 변경 | 접근자 명단을 적지 않으면 저장되지 않는다 |
| 연 396만원 계약을 저장 | `cost_accrual` 12행이 생기고 합계가 396만원이다 |
| 3월에 396만원 결제 입력 | `payment` 는 3월에 396만, 월 환산은 매월 33만 |
| 비용 대시보드 | 두 숫자가 각각 이름을 달고 나란히 보인다 |
| 390px | 여섯 화면 모두 가로 스크롤 없음 |

**내보내기는 이 단계가 아니다.** `screens.md` 는 내보내기 화면 `/[locale]/exports` 를 페이즈 3(단계 8 `evidence`)에 두었고, `03-flows.md` 15 의 월간 내보내기도 거기서 만든다. 단계 4 에서 보는 것은 **화면에서 다 보이는지**까지다 — 엑셀을 파일로 대체하는 것은 단계 8 이다. 여기서 비용 CSV 를 따로 만들면 단계 8 에서 같은 것을 두 번 만들게 된다.

## 미리 아는 함정

1. **`seatTotal = null` 과 `0` 을 같게 다루면** 내부 시스템에 좌석 바가 그려지거나 "좌석 없음" 과 "좌석 소진" 이 같은 화면이 된다.
2. **`consumesSeat` 대신 계정 수를 세면** 관리자 계정 때문에 좌석 수가 틀린다. 집계 질의에 조건을 넣는다.
3. **CHECK 제약을 Prisma 스키마에 적으려 하면** 조용히 빠진다. 마이그레이션 SQL 에 적고 psql 로 확인한다.
4. **금액을 `Float` 로 두면** 월 환산 12행 합계가 계약 금액과 1원씩 어긋난다. `Decimal` 과 나머지 보정(마지막 달에 잔액을 몰아주기)을 함께 쓴다.
5. **계약을 고쳐 저장할 때 월 환산을 전부 지우고 다시 만들면** 이미 결제와 묶어 둔 행이 사라진다. `paymentId` 가 있는 행은 남긴다.
6. **회수 대기를 칸으로 두면** 퇴사 처리와 계정 상태가 어긋난다. 파생으로 계산한다.
7. **`cost` 가 `asset`·`software` 를 직접 조인하면** 층 검사는 통과하지만(같은 DB) 모듈 경계가 깨진다. `reads` 로만 읽는다.
8. **스케줄 작업에 잠금을 걸지 않으면** 배포 중 알림이 두 번 간다.

9. **원화에 소수점을 두면** 월 환산 12행 합계가 계약 금액과 1원씩 어긋난다. `Decimal(14,0)` 과 **마지막 달에 잔액 몰아주기**를 함께 쓴다.
10. **플랜을 "등급" 이라 적으면** CIA 등급과 섞여 화면 라벨과 코드 변수가 둘 다 모호해진다. 룰북 06 의 용어를 따른다.
11. **해지된 계약의 월 환산 행을 지우면** 왜 0 인지 알 수 없다. 행을 남기고 금액만 0 으로 하고 `note` 에 이유를 적는다.

12. **보관을 비용에서 빼면** 치운 계약의 지출이 사라져 회계와 맞지 않는다. 보관은 `archivedAt` 으로 목록만 거르고, 비용 집계 질의에는 그 조건을 넣지 않는다.

13. **금액 정수부 상한을 보지 않으면** `Decimal(14,2)` 를 넘기는 값이 DB 까지 내려가 **400 이 날 자리에서 500 이 나간다.** `core/http/zod.ts` 의 `zMoney` 와 service 의 상한 검사를 함께 쓴다. `respond.ts` 에 `P2020`·`P2000` 도 400 으로 넣어 뒀다.
14. **부분 유니크는 NULL 을 비껴간다.** `(software_id, person_id, plan_id)` 로는 플랜 없는 계정의 중복을 막지 못한다. 플랜 없는 개인 계정만 겨냥한 인덱스를 따로 둔다 — `NULLS NOT DISTINCT` 를 쓰면 공용계정끼리 충돌한다.
15. **판단에 쓰는 값은 다른 모듈의 `reads` 를 거친다.** 이름을 함께 읽는 조인은 허용이지만(함정 30), 퇴사 여부처럼 **판단에 쓰는 상태**를 직접 읽으면 그 모듈이 뜻을 바꿀 때 조용히 어긋난다. `directory.reads.getPersonStatus` 를 쓴다.
16. **목록 상한에 걸린 사실을 숨기면** 알림이 틀린 수를 말한다. "비어야 정상" 인 목록은 건수를 `count()` 로 따로 센다.
