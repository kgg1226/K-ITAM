# 04 아키텍처

## 계층

호출은 위에서 아래로만 간다.

| 계층 | 책임 | 하지 않는 것 |
|---|---|---|
| `app/[locale]` | 라우트와 화면 조립 | 로직, Prisma 호출 |
| `modules/*/api` | 입력 검증 후 service 호출 | 권한 판단 |
| `modules/*/service` | 객체 인가 → 로직 → 트랜잭션 → 이력 | — |
| `core/app` | 등록·배정·회수·폐기 공통 응용 | 모듈 import |
| `core/domain` | 규칙. 순수 함수 | 외부 라이브러리 import |
| `core/infra` | Prisma 호출 | — |

## 의존 역전

`core/domain` 만 화살표가 거꾸로다. 저장소 인터페이스를 domain 이 선언하고 infra 가 구현한다.

```
core/domain/asset/repo.ts     interface AssetRepo { findById, findByAssetNo, save }
                              interface UnitOfWork { run(fn) }
        ↑ implements
core/infra/prisma/asset-repo.ts   class PrismaAssetRepo
```

이렇게 두면 규칙 테스트에 DB 가 필요 없고, 저장소를 바꿔도 규칙은 그대로다.

## 모듈 층

낮은 번호만 참조할 수 있다. 같은 층끼리도 금지다. 순환이 구조적으로 불가능해진다.

| 층 | 모듈 | 성격 | 제거 난이도 |
|---|---|---|---|
| 3 | evidence, asset-map, pii-flow, **expiry** | 여러 곳을 모아 본다 | 바로 제거 가능 |
| 2 | **cost**, **eol**, loss, inventory-audit, integrity, ip-guard | 아래 원장을 읽어 판단한다 | 층 3 만 확인 |
| 1 | lifecycle, account | 원장을 들고 있다 | 층 2·3 확인 |
| 0 | classification, directory | 토대. 아무것도 참조하지 않는다 | 사실상 코어. 제거 대상 아님 |

**층 번호는 중요도가 아니라 호출 방향이다.** 포함 관계도 아니다 — 층 3 의 `expiry` 가 층 2 의 `cost` 를 품는 것이 아니라 `cost` 의 `reads` 를 부른다. 각 모듈은 자기 폴더와 자기 테이블을 따로 갖는다.

`expiry` 가 가장 위인 것은 부가 기능이기 때문이 아니라, 매일 09:00 알림 한 통을 만들려고 **보증 만료(lifecycle) · 계약 갱신(cost) · 지원 종료(eol) 를 모아 읽어야** 하기 때문이다. 읽는 쪽은 반드시 위에 있어야 한다. 그러면서 층 3 이므로 폴더째 지워도 나머지는 그대로 돈다.

```
expiry (3)  ─┬→ cost (2)      계약 갱신일
             ├→ eol (2)       지원 종료
             └→ lifecycle (1) 보증 만료
cost (2)    ─┬→ lifecycle (1) 계약 대상이 자산
             └→ account (1)   계약 대상이 소프트웨어
eol (2)      →  lifecycle (1) 자산의 OS·모델로 판정
```

`cost` 가 층 2 인 것도 같은 이유다. 계약 대상이 자산이거나 소프트웨어이므로(`contract_target`) 둘을 모두 읽어야 한다. 그래서 **소프트웨어 현황 화면(좌석 + 월간 비용 + 만료일)은 `cost` 가 소유한다** — 좌석은 `account.reads` 로, 비용은 자기 테이블로 그린다. `account` 는 비용을 모른다.

## 모듈 간 호출

상대 모듈의 `reads.ts` 에 선언된 함수만 부른다. **다른 모듈의** `service.ts` 직접 접근은 금지다. 자기 모듈 안에서는 `pages` 가 `service` 를 직접 불러도 된다.

```ts
// modules/account/reads.ts — 다른 모듈이 쓸 수 있는 전부
import type { Ctx } from '@/core/domain/auth/ctx'

export const accountReads = {
  listByPerson(ctx: Ctx, personId: string): Promise<AccountSummary[]>,
  countSeats(ctx: Ctx, softwareId: string): Promise<SeatCount>,
  isAdmin(ctx: Ctx, accountId: string): Promise<boolean>,
}
```

`ctx` 를 받는 이유는 service 와 같다. 호출자가 누구인지 모르면 인가를 확인할 수 없다.

`reads.ts` 는 **`service.ts` 와 함께 Prisma 직접 호출이 허용되는 두 파일**이다. 자기 모듈의 service 를 불러 감싸도 되고 저장소를 직접 써도 된다. 층 검사 테스트가 이 두 파일을 예외로 둔다.

읽기만 공개하고 쓰기는 공개하지 않는다. 한 모듈이 다른 모듈의 데이터를 바꾸면 이력의 책임 소재가 흐려진다.

## 모듈 등록

코어는 `modules/index.ts` 한 파일만 import 한다.

```
modules/*/slot.ts  →  modules/index.ts  →  core/slots.ts  →  사이드바 링크·층 번호
```

**라우트는 여기서 만들어지지 않는다.** Next.js 는 파일시스템 라우팅이므로 `app/[locale]/<경로>/page.tsx` 가 모듈 화면을 re-export 하는 얇은 파일로 존재해야 한다. 모듈을 지울 때 그 파일도 함께 지운다.

모듈을 추가할 때 코어를 고치지 않는다. 폴더를 만들고 `index.ts` 에 한 줄 넣으면 된다.

## 모듈이 core 에 맡기는 것 (2026-11-23, 단계 U)

**아래 층의 화면에 위 층 모듈의 내용을 보일 때는 core 가 모아 준다.** 탭(`tabsOf`)과 자산 상세의 동작(`assetActionsOf`)이 쓰던 방식을 넓힌 것이다. 화면은 core 만 부르고 상대 모듈을 모른다 — 층 규칙(절대 규칙 3)이 그대로 지켜진다.

| `Slot` 칸 | 무엇을 맡기나 | core 가 내주는 함수 | 쓰는 화면 |
|---|---|---|---|
| `navs` (있던 것) | 메뉴 · 탭. **`order` 100 이상은 사이드바가 아니라 프로필 메뉴**에 든다(rulebook 04-ui 번호대). 선택 칸 `tab`(탭에 보일 이름 — 메뉴 이름과 다를 때, 예: "비용·계약" 의 탭 "월별 비용") · `icon`(그림 이름 — 그림은 core 가 그린다)(2026-11-24, U-1) | `navSections` · `tabsOf` · `profileMenuOf` | 사이드바 · 탭 · 프로필 메뉴 |
| `assetActions` (있던 것) | 자산 상세의 동작 링크 | `assetActionsOf` | 자산 상세 |
| **`feature`** (2026-12-23, 03-decisions 13-339 · 13-341 · 리뷰 R-287) | 이 모듈의 등록이 속한 **기능**(03-flows 37). 모듈 전체의 기본값이고, 메뉴 · 작업 · 조각 · 자산 동작 · 설정 검색 항목은 줄마다 `feature` 로 바꿀 수 있다(예: 내보내기 화면은 기본, 월간 묶음 작업은 운영 "월간 내보내기"). 기능 목록 · 묶음 · 주소 꼴은 `core/domain/features.ts` 한 곳 | 모든 모음 함수가 꺼진 기능의 줄을 뺀다. 켠 기능은 `ctx.features`(요청마다 한 번), 예약 작업은 돌 때마다 읽는다. 보관 기간 정리 작업(`Job.purge`)은 기능과 관계없이 돈다(13-345). 정기 점검 줄의 기능은 `CHECK_FEATURE`(`core/domain/periodic-check.ts`) | 사이드바 · 탭 · 대시보드 · 자산 상세 · 검색 · 예약 작업 |
| **`assetDays`** (2026-12-17, 03-decisions 13-252 · 리뷰 R-190) | 자산 상세 "라이프사이클" 축에 올릴 **위 층 모듈의 날**. `(ctx, assetId) => Promise<AssetDay[]>`, `AssetDay = { key, role: 'start' \| 'end', label, day, help? }`(`help` 는 이름의 `title` 로 두는 정의 한 줄) — `start` 는 축의 왼쪽 끝(취득일, `cost`), `end` 는 축 위 ◆(보안 지원 종료, `eol`). 모듈이 자기 조회 권한 · 공개 범위로 거른다 — **이 사람에게 숨김이면 그 날을 돌려주지 않고, 보이지만 비어 있으면 `day: null`**(없는 것과 숨긴 것을 가른다). `slot.ts` 는 안에서 `import()` 한다(`managedBy` 와 같은 방식). 한 모듈이 실패하면 그 날만 빼고 화면은 그린다 | `assetDaysOf(ctx, assetId)` | 자산 상세 |
| **`panels`** | 다른 모듈 화면에 끼울 **화면 조각**. `place`(어느 화면의 어느 자리) · `order` · `can` · `render(ctx, locale, subjectId?)` — `locale` 은 조각 안의 링크용(단계 U-7). 선택 칸 **`tab`**(탭 열쇠 · 이름 · 건수 — 아래 "조각을 탭으로", 2026-11-28 03-decisions 13-22) | `panelsOf(ctx, place)` · 탭은 `PanelTabs`(`core/ui/panels.tsx`) | 대시보드 · 임직원 상세(탭) · 직무 및 보안 등급 · 조직 · 분류 · 자산 상세 |
| **`settings`** | 설정 검색에 오를 항목. `label` · `path`(어느 설정 › 어느 탭) · `description`(한 줄 설명 — screens.md "설정 검색", 2026-11-24 U-6) · `href` · `keywords` · `can`. core 의 설정(일반 설정 · 회사 정보 · 알림 · Slack · 최고 관리자 설정)도 같은 모양으로 core 가 적는다 | `settingsOf(ctx)` — core 와 모듈의 항목을 합쳐 **권한으로 거른 목록만** 내준다 | 설정 검색창 |
| **`visibility`** | 이 모듈이 가진 정보의 공개 범위 선언(`FieldSpec`: 키 · 항목(`Area`) · 라벨 · 묶음 · 묶음 안 순서(`order`) · 설명(`description?`) · 기본값(`{ general, manager }`) · 개인정보). 묶음의 순서는 core 가 정한다(07-permissions 기본값 표 순서). `Area` 는 U-2 에서 먼저 정의한다(05-questions U2-3) | `visibilityFieldsOf()` | 최고 관리자 설정 › 정보 공개 범위 |
| **`managedBy`** | 사람들이 관리 책임자로 맡은 객체 목록. 칸은 여러 사람 단위로 받는다 — `(ctx, personIds) => Map<personId, Item[]>`, `Item = { kind: 'asset' \| 'software' \| 'shared', id, label, href }`(05-questions U2-2) | `managedByOf(ctx, personIds)` | 최고 관리자 설정 › 사용자별 권한 |
| **`vendorNames`** (2026-12-24, 03-flows 45 · 리뷰 R-276) | 업체 이름 제안 목록 — 계약에 등록된 업체 이름(중복 없이, 가나다순). `(ctx) => Promise<string[]>` — 그 계약을 볼 수 없는 사람(`cost` 조회 없음)에게는 빈 목록. 한 모듈(cost)만 | `vendorNamesOf(ctx)` | 자산 상세 · 목록 "작업 기록" 창의 외부 업체 칸(lifecycle — 층 1 이라 cost 를 직접 읽지 못한다) |
| **`search`** (U-10) | 전체 검색에 오를 **객체** 찾기. `kind`(자산 · 사람 · 소프트웨어) · `order` · `load`(지연 로더 — `(ctx, q, limit) => Promise<SearchHit[]>`), `SearchHit = { kind, id, label, sub?, href }`. 모듈이 **자기 목록 화면과 같은 조회 권한 · 같은 공개 범위**로 거른다 — 숨긴 칸으로는 찾지 않는다(U4-5 와 같음) | `searchOf(ctx, q)` | 상단 전체 검색 |
| **`onCreate`** (2026-11-30, 03-decisions 13-93 · 리뷰 R-42) | **만든 뒤 같은 트랜잭션에서 잇는 일.** 아래 층 모듈이 자기 표에 한 줄을 만들 때, 위 층 모듈이 그 **같은 트랜잭션**에서 자기 표에 이어 쓴다 — 표의 주인이 다른 두 줄을 한 트랜잭션으로 묶는 유일한 창구다. 칸은 `onCreate.<표>` 이고 값은 **지연 로더**(`() => Promise<CreateHook>`, 조각 · 작업과 같은 방식). `CreateHook = (tx, ctx, id, extra: unknown) => Promise<void>` — `id` 는 방금 만든 줄, `extra` 는 그 모듈 몫의 값(화면이 `extra.<모듈 id>` 로 보낸 것)이고 만드는 모듈은 열어 보지 않는다. 지금 쓰는 곳은 둘 — `onCreate.job_role`(account, 직무 추가 칸의 기본 라이선스) · `onCreate.asset`(cost, 자산 등록 칸의 취득일을 그 자산의 개별 취득일로 — 2026-12-08, 03-decisions 13-198 · 리뷰 R-112. 권한은 자산 상세 "구매 정보" 와 같은 판정이고, 쓰기는 core 창구 `changePurchase` 와 같은 길이라 구매 정보 변경 이력도 같은 트랜잭션에 남는다). 쓰는 법은 rulebook 03-service "만든 뒤 같은 트랜잭션에서 잇는 일" | `runCreateHooks(table, tx, ctx, id, extra)` — 만드는 모듈의 service 가 자기 트랜잭션 안에서 부른다 | 직무 추가 칸(`job.new` 조각과 함께) · 자산 등록 칸(`asset.new` 조각과 함께) |
| **`checkCounts`** (2026-12-18, 03-decisions 13-259 · 리뷰 R-197) | **정기 점검 완료 때 함께 남길 건수.** 정기 점검(core, 03-flows 26)이 저장 트랜잭션 안에서 부르고, 건수는 `periodic_check.counts` 에 완료 기록과 같은 경계로 남는다. 칸은 `checkCounts.<업무>` 이고 값은 **지연 로더**(`() => Promise<CheckCounter>`, `onCreate` 와 같은 방식). `CheckCounter = (tx, period) => Promise<건수>` — 받은 `tx` 로만 읽는다. `period` 는 완료하는 대상 기간(`YYYY-Qn` 등) — 그 기간 안의 기록을 세는 업무만 쓰고 나머지는 무시한다(2026-12-24 리뷰 R-276)(`tests/arch/hooks.test.ts` 가 `hooks.ts` 와 그것이 부르는 `…Tx` 를 본다). 업무 이름은 core 의 `COUNTED_CHECKS` 만, 한 업무에 한 모듈만(둘이거나 없으면 막는다). 지금 쓰는 곳은 아홉 — `checkCounts.ACCOUNT_REVIEW`(account, 계정 · 관리 전용 · 확인 필요 수, 계정 화면 필터 버튼과 같은 조건) · `checkCounts.TRAINING_REVIEW`(directory, 재직자의 올해 이수 · 미이수, 리뷰 R-238) · `checkCounts.SOFTWARE_REVIEW`(account, 소프트웨어 · 검토 없음 · 조건부 수, 리뷰 R-239) · `checkCounts.KEY_ROLE_REVIEW`(directory, 주요 직무자 수 · 1등급 직무 수, 리뷰 R-255) · `checkCounts.DR_TEST`(lifecycle, 핵심 자산 · 복구 계획 없음 · 테스트 기록 없음 · 테스트 1년 지남 · 목표 밖 수, 리뷰 R-256) · `checkCounts.PUBLIC_SERVER_REVIEW`(lifecycle, 외부 공개 자산 · 관리 포트 열림 수 — 판정은 core 의 `core/app/asset/public` 창구, 리뷰 R-271) · `checkCounts.INSTALL_LOCATION_REVIEW`(lifecycle, 위치별 대수 · 위치 미지정 수, 리뷰 R-268 — 완료 창 표도 같은 함수를 미리 불러 그린다) · `checkCounts.WIRELESS_REVIEW`(lifecycle, 무선 AP · 약한 설정 수와 용도별 수, 리뷰 R-272 — 완료 창 표도 같은 함수를 미리 불러 그린다) · `checkCounts.WORKPLACE_REVIEW`(lifecycle, 공용 기기 대수와 공용 PC 의 보안 상태 미수집 · 미준수 수 — PC 보안 상태는 core 의 `core/app/endpoint/read` 창구, 리뷰 R-273 — 완료 창 표도 같은 함수를 미리 불러 그린다) · `checkCounts.INTERNET_CONTROL_REVIEW`(lifecycle, 대상자 · 대상 단말 · 단말 없는 대상자 수 — 대상자는 directory 의 `reads.ts` 와 core 의 `core/app/access` 창구, 리뷰 R-274 — 완료 창 자동 입력 줄도 같은 함수를 미리 불러 그린다) · `checkCounts.SITE_WORK_REVIEW`(lifecycle, 그 분기의 작업 기록 수 · 외부 업체 수 · 종류별 수 — `period` 를 쓰는 첫 업무, 리뷰 R-276 — 완료 창 표도 줄의 기간으로 같은 함수를 불러 그린다) · `checkCounts.INCIDENT_DRILL_REVIEW`(loss, 그 해 훈련 수 · 판정 수 · 걸린 시간 합과 표의 줄 — 0건이면 core 가 결과를 이상 있음으로 정하고 메모를 받는다, 리뷰 R-289 — 완료 창 표도 줄의 해로 같은 함수를 불러 그린다) | `runCheckCounts(task, tx, period)` | 기록 › 정기 점검(계정 검토 · 교육 이수 확인 · 도입 소프트웨어 재검토 · 주요 직무자 재검토 · 재해 복구 테스트 · 공개 서버 점검 · 설치 위치 현행화 줄) |
| **`checkTargets`** (2026-12-23, 03-decisions 13-326 ① · 리뷰 R-278) | **정기 점검 업무의 대상이 있는가.** 대상 자체가 없으면 정기 점검(core, 03-flows 26 "대상 없음")이 그 줄을 그리지 않고 "대상 없음 n건" 에 모은다. 칸은 `checkTargets.<업무>` 이고 값은 **지연 로더**(`() => Promise<CheckTargetProbe>`), `CheckTargetProbe = () => Promise<boolean>`(있으면 true). 건수 · 이름은 돌려주지 않는다 — 있고 없음만. 업무 이름은 core 의 `TARGETED_CHECKS` 만, 한 업무에 한 모듈만(둘이거나 없으면 막는다). 사유 글은 core 의 locales(`checks.noTarget`). 지금 쓰는 곳은 여덟 — `checkTargets.REMOVABLE_MEDIA_REVIEW`(classification, 보조저장매체 표시 분류가 있는가) · `checkTargets.KEY_ROLE_REVIEW`(directory, 주요 직무자가 한 명이라도 있는가, 리뷰 R-255) · `checkTargets.DR_TEST`(lifecycle, 핵심 자산이 한 대라도 있는가, 리뷰 R-256) · `checkTargets.PUBLIC_SERVER_REVIEW`(lifecycle, 외부 공개 자산이 한 대라도 있는가, 리뷰 R-271) · `checkTargets.SECURITY_SYSTEM_REVIEW`(lifecycle, 보안시스템 대상 자산이 한 대라도 있는가, 리뷰 R-266) · `checkTargets.INSTALL_LOCATION_REVIEW`(lifecycle, 설치 위치 목록이 하나라도 있는가, 리뷰 R-268) · `checkTargets.PROTECTIVE_EQUIPMENT_REVIEW`(lifecycle, 점검 주기를 적은 보호설비가 한 대라도 있는가, 리뷰 R-269) · `checkTargets.WIRELESS_REVIEW`(lifecycle, 무선 AP 분류가 하나라도 있는가, 리뷰 R-272) · `checkTargets.INTERNET_CONTROL_REVIEW`(lifecycle, 기준이 켜졌고 대상자가 한 명이라도 있는가, 리뷰 R-274). 13-300 ~ 13-325 가 더하는 줄(무선 AP · 보호설비 · 공개 서버 등)은 그 지적이 여기에 더한다 | `checksWithoutTarget(tasks)` | 기록 › 정기 점검(대상 없음 n건) · 대시보드 정기 점검 원 |
| **`checkItems`** (2026-12-24, 03-decisions 13-314 · 리뷰 R-266) | **정기 점검 완료 창에 미리 채울 대상 자산 줄.** 정기 점검(core, 03-flows 26 "보안시스템 정책 검토 줄")이 완료 창 표와 저장 때 맞춤에 쓴다. 칸은 `checkItems.<업무>` 이고 값은 **지연 로더**(`() => Promise<CheckItemLoader>`), `CheckItemLoader = (tx, today) => Promise<{assetId, assetNo, name, kind?, kindTitle?, user?}[]>` — **받은 `tx` 로만 읽는다**(저장 때 같은 트랜잭션에서 다시 읽는다). `today` 는 한국 날짜(주기가 돌아온 설비를 가르는 기준), `kind` · `kindTitle` 은 완료 창 종류 칸과 그 `title`(보호설비만). 업무 이름은 core 의 `ITEMIZED_CHECKS` 만, 한 업무에 한 모듈만(둘이거나 없으면 막는다). 지금 쓰는 곳은 둘 — `checkItems.SECURITY_SYSTEM_REVIEW`(lifecycle, 보안시스템 표시 분류의 폐기하지 않은 자산, 자산번호 순) · `checkItems.PROTECTIVE_EQUIPMENT_REVIEW`(lifecycle, 주기가 돌아온 보호설비, 자산번호 순, 리뷰 R-269) · `checkItems.INTERNET_CONTROL_REVIEW`(lifecycle, 대상자의 폐기하지 않은 PC, 자산번호 순 — 줄마다 화면용 사용자 이름 `user` 와 대상 이유 `kind`, 리뷰 R-274) | `checkItemsOf(task, tx)` | 기록 › 정기 점검(완료 창 표) |
| **`checkPeople`** (2026-12-24, 03-decisions 13-358 · 리뷰 R-274) | **정기 점검 완료 창에 펼칠 사람 줄.** 정기 점검(core)이 완료 창 자동 입력 줄 아래 펼침 목록에 쓴다 — 화면용이라 기록에 남기지 않는다. 칸은 `checkPeople.<업무>` 이고 값은 **지연 로더**(`() => Promise<CheckPeopleLoader>`), `CheckPeopleLoader = (tx) => Promise<{personId, name, org, reason}[]>`(조직 순 → 이름 순, `org` 는 없으면 null) — **받은 `tx` 로만 읽는다**(`tests/arch/hooks.test.ts`). 업무 이름은 core 의 `PEOPLE_CHECKS` 만, 한 업무에 한 모듈까지(둘이면 막는다, 없으면 빈 목록). 지금 쓰는 곳은 하나 — `checkPeople.INTERNET_CONTROL_REVIEW`(lifecycle, 배정된 PC 가 없는 인터넷 통제 대상자 — 사람 이름 · 조직은 directory reads 로 읽는다) | `checkPeopleOf(task, tx)` | 기록 › 정기 점검(인터넷 접속 통제 확인 완료 창) |
| **`checkDone`** (2026-12-24, 03-decisions 13-317 · 리뷰 R-269) | **정기 점검 완료 기록과 같은 트랜잭션에서 잇는 일.** 정기 점검(core)이 `periodic_check` 한 줄을 만든 뒤 같은 `tx` 로 부른다 — 던지면 완료 기록도 되돌아간다. 칸은 `checkDone.<업무>` 이고 값은 **지연 로더**(`() => Promise<CheckDoneHook>`), `CheckDoneHook = (tx, items, day) => Promise<void>` — `items` 는 저장한 대상 자산 줄, `day` 는 완료일(한국 날짜). **받은 `tx` 로만 쓴다**(`tests/arch/hooks.test.ts`). 업무 이름은 `ITEMIZED_CHECKS` 가운데 core 의 `DONE_CHECKS` 만, 한 업무에 한 모듈까지(둘이면 막는다, 없으면 아무것도 하지 않는다). 지금 쓰는 곳은 하나 — `checkDone.PROTECTIVE_EQUIPMENT_REVIEW`(lifecycle, 그 설비들의 마지막 점검일 `last_inspected` 을 완료일로) | `runCheckDone(task, tx, items, day)` | 기록 › 정기 점검(보호설비 점검 완료) |
| **`checkNotes`** (2026-12-23, 03-decisions 13-290 ④ · 리뷰 R-244) | **정기 점검 줄 상태 뒤에 붙일 건수.** 업무 줄이 미완료일 때 모듈이 가진 "확인할 것" 의 숫자를 줄에 붙인다. 칸은 `checkNotes.<업무>` 이고 값은 **지연 로더**(`() => Promise<CheckNoteProbe>`), `CheckNoteProbe = () => Promise<CheckNotes[업무] \| null>`(보일 것이 없으면 null). 업무 이름은 core 의 `NOTED_CHECKS` 만, 한 업무에 한 모듈만. 등록의 기능(`slot.feature`)이 꺼져 있으면 부르지 않는다. 글자는 core 의 locales(`checks.notes`). 지금 쓰는 곳은 둘 — `checkNotes.LOG_REVIEW`(directory, 자동 수집에서 처음 보인 지 30일 넘은 원장에 없는 이메일 수) · `checkNotes.SOFTWARE_REVIEW`(account, 판정 안 한 원장에 없는 앱 수 — 03-flows 47 · 리뷰 R-301, 화면은 링크) | `checkNotesOf(ctx, task)` | 기록 › 정기 점검 "로그 점검" · "도입 소프트웨어 재검토" 줄 |

**`render` 는 지연 로더로 둔다**(칸 이름은 `load`, 2026-11-24 U-2 — `slot.ts` 가 조각 · service · api · dto · reads · ui 를 정적으로 import 하면 `tests/arch/panels.test.ts` 가 막는다)(`load: () => import('./pages/x-panel')`, 스케줄 작업과 같다). `slot.ts` 가 조각을 정적으로 import 하면 DB 없는 아키텍처 검사가 깨진다. 조각 하나가 실패하면 그 자리만 "불러오지 못했습니다" 로 두고 화면은 그대로 그린다(05-questions U2-1).

**오늘 할 일은 조각이 아니라 `today` 등록이다**(2026-12-26, 03-decisions 13-376 · 리뷰 R-308). 대시보드 "오늘 할 일" 은 구역(조치 필요 · 확인 필요)과 순서를 core 가 정해야 해서 모듈이 그린 조각을 받지 않고 값을 받는다 — `Slot.today` 에 `{ zone, order, can?, feature?, load }` 를 적고, 로더(`load: () => import('./pages/today-x')`, 지연 로더)의 default 가 항목 배열(`label · count · sub · href`, 필요하면 `tone · numWarn · title`)을 돌려준다. `zone` 은 `action`(조치 필요) · `check`(확인 필요) · `error`(외부 연동 오류 — 항목이 아니라 카드 맨 아래 한 줄, 항목의 `label` 은 짧은 이름) 셋뿐이고, core(`core/domain/today.ts` · `core/ui/today-board.tsx`)는 구역 이름 셋만 안다 — 항목 이름 목록이나 항목별 분기를 두지 않는다. 모음 함수는 `todayOf`(켠 기능 · `can` · 순서). 0건 판정(`isZero`)과 구역 안 순서(기한 지남 → 건수 있음 → 0건, 13-378) · 접기(0건 항목은 늘, 건수가 있는 항목은 6개를 넘으면)는 `todayZones` · `zoneFold` 한 곳이다. 등록 하나를 불러오지 못하면 그 구역에 "불러오지 못했습니다." 한 칸 — 나머지는 그대로 보인다. 모듈에 속하지 않는 항목(정기 점검 · PC 보안 · 도메인 · 클라우드 · 보안 업데이트와 그 연동 오류)은 core 의 `coreToday` 목록에 같은 꼴로 적는다(`core/ui/today-*.ts` 일곱 — 업무가 여러 모듈에 걸쳐 core 가 센다, 13-249 · R-188 의 `corePanels` 를 대신함).

**`panels` 의 자리**(`place`)는 core 가 정한 이름만 쓴다 — `dashboard.cards`(오늘 할 일 아래 카드 줄 넷 — 2026-12-01, 03-decisions 13-102) · `dashboard.soon`(U-7b) · `dashboard.main` · `person.detail` · `job.detail` · `org.summary` · `class.detail`(분류 상세의 "이 분류의 자산" — 2026-11-29, 03-decisions 13-45) · `asset.detail` · `job.new`(직무 추가 칸 안의 기본 라이선스 고르기 — 2026-11-30, 03-decisions 13-93. 이 자리의 조각은 폼 안에 그려지고, 고른 값을 `extra.<모듈 id>` 이름의 숨은 칸으로 폼에 싣는다) · `asset.new`(자산 등록 칸 안의 "취득일" — 2026-12-08, 03-decisions 13-198 · 리뷰 R-112. `cost` 가 구매 정보와 같은 판정일 때만 그리고, 적은 날을 `extra.cost` 숨은 칸으로 폼에 싣는다. 내용연수 만료 미리 채움에 쓰도록 적은 날을 core 의 `AcquiredOnBridge`(`core/ui/asset-new-bridge.tsx`)로 등록 칸에 알린다 — 등록 칸(lifecycle)은 `cost` 를 import 하지 않는다) · `person.leave`(임직원 상세 퇴사 칸 위의 퇴사 정리 상자 — 2026-12-03, 03-decisions 13-161 · 리뷰 R-68. `lifecycle`(회수할 자산) · `cost`(해제할 계정 — 줄마다 그 플랜의 월간 비용을 붙이려고 금액을 가진 층 2 가 그린다. 줄 · 해제 판정과 단추는 `account.reads` · `account.ui` 그대로, 2026-12-07 03-decisions 13-179 · 리뷰 R-94) · `account`(맡은 것 · 상자 아래 한 줄)가 그리고, 모두 비면 `Panels` 의 `empty` 한 줄) · `top.actions`(머리 오른쪽 위, 알림 종 버튼과 프로필 사이 — 2026-12-01, 리뷰 R-46. `feedback` 의 "의견 보내기" 단추와 창. 레이아웃이 그려 머리(`core/ui/top-bar.tsx`, 클라이언트)에 넘긴다 — 머리는 모듈을 import 하지 않는다). 자리를 늘릴 때 core 의 목록에 먼저 적는다. 조각은 서버 컴포넌트이고, 자기 모듈의 service 만 부른다.

**조각을 탭으로**(2026-11-28, 03-decisions 13-22 — 임직원 상세 "보유 자산 n · 계정 · 라이선스 n", 정본 Ex06). 한 자리의 조각들을 탭으로 나눠 보일 때 조각 등록에 `tab` 을 적는다. 아래 층 화면은 탭 이름도 건수도 모르고 core 의 `PanelTabs` 만 부른다 — 층 규칙(절대 규칙 3)이 그대로다.

| `tab` 칸 | 무엇 |
|---|---|
| `key` | 주소 `?tab=` 의 값(영문 소문자 · 하이픈). 한 자리 안에서 겹치지 않는다 |
| `label` | 탭 이름(화면의 말) |
| `count(props)` | 탭 옆 건수를 내는 **지연 로더** — `load` 와 같은 방식으로 service 를 그때 불러온다(`slot.ts` 가 service 를 정적으로 import 하지 않는다). **조각과 같은 조회 권한 · 같은 정보 공개 범위**를 지나고, 조각이 그려지지 않을 사람에게는 `null` 을 돌려준다 — 그 탭은 없다(숨긴 것의 건수가 새지 않는다) |

- `PanelTabs`(`core/ui/panels.tsx`)는 그 자리의 탭 달린 조각의 건수를 모두 읽어 탭 줄을 그리고, **고른 탭의 조각 하나만** 불러 그린다. `?tab=` 이 없거나 모르는 값(숨겨진 탭 포함)이면 보이는 첫 탭이다. 탭 줄은 링크다 — 고른 탭이 주소에 남아 새로 고침 · 공유에도 같은 탭이 열린다.
- 건수를 읽다 실패하면 그 탭은 남기고 건수만 비운다(조각 하나의 실패가 화면을 깨지 않는다 — 05-questions U2-1 과 같은 규칙). 보이는 탭이 없으면 아무것도 그리지 않는다.
- `tab` 이 없는 조각은 `Panels` 가 지금처럼 위아래로 그린다. 같은 모양을 소프트웨어 상세(U-12j "개요 · 계정 · 계약 · 변경 이력") · 조직 상세가 다시 쓴다.

**누가 무엇을 갖나** — 단계 U 에서 생기는 것.

| 기능 | 가진 곳 | 읽는 것 | 왜 거기인가 |
|---|---|---|---|
| 권한 그룹 · 실제 권한 · 정보 공개 범위 값 | core (`core/domain/auth`, `core/app/access`) | — | `requireCtx()` 가 요청마다 읽는다. 접근 통제 표를 core 에 둔 것과 같다(02-data-model) |
| 일반 · 관리자 · 최고 관리자 설정 화면의 틀 | core (`app/[locale]/settings/*` · `app/[locale]/admin/*`) | `navs` · `settings` · `visibility` · `managedBy` | 여러 모듈의 항목을 모아 그린다 |
| 회사 정보 · 받을 알림(끈 알림) · 화면 안내 (U-6) | core (`core/app/settings`) | `managedBy`(받을 알림의 "관리 책임자" 꼬리표) | `app_setting` · `notification_mute` · `user_pref` 가 core 표다. 화면 안내 조각은 `core/ui` 에 두고 모듈 화면이 끼운다 |
| 접속 보안 탭 | `ip-guard` (층 2) | — | 지금 IP 제한 화면 그대로. 탭의 `group` 만 관리자 설정으로 옮긴다 |
| 알림 · 메신저 탭 | core (`core/app/notify`) | — | 받는 계정 · 채널 설정이 core 표다 |
| 소프트웨어 관리 책임자 · 할당·해제 요청 · 기본 라이선스 · 직무 기본 라이선스 요청(스케줄 작업, 7-9) | `account` (층 1) | `directory.reads` | 계정·플랜을 가진 모듈. 입사 · 직무 변경을 `directory` 가 알리지 않고 `account` 가 `jobAssignedAt` 을 읽어 만든다 — 아래 층이 위 층을 부르지 않는다 |
| CIA 점수 기준 문구 (7-7) | `directory` (층 0) — 값은 core 의 `app_setting.ciaCriteria`, 쓰기는 core 설정 저장소와 `change_log` 를 한 트랜잭션으로 | — | 보안 등급을 가진 모듈. 설정 표가 core 다(구매가를 `cost` 가 core 자산 저장소로 쓰는 것과 같다) |
| IP 제한 대상 (7-8) | core (`ip_restricted_user`) · 화면은 최고 관리자 설정 › 사용자별 권한 | — | `requireCtx()` 와 로그인 훅이 읽는다. 접근 통제 표를 core 에 둔 것과 같다 |
| 하드웨어 관리 책임자 | core (`asset.managerId`) · 화면은 `lifecycle` (층 1) | — | 자산 표가 core 다 |
| 대시보드 비용 카드 · 자산 상세의 구매 정보 · 조직의 월간 비용 · 퇴사 정리 상자의 해제할 계정(줄마다 월간 비용, 리뷰 R-94) | `cost` (층 2) → `panels` | `account.reads` · `lifecycle.reads` · `directory.reads` · `classification.reads` | 계약과 월 환산을 가진 모듈 |
| 자산의 개별 구매가 (`asset.purchasePrice`, 2026-11-24) | `cost` (층 2) — 쓰기는 core 의 자산 저장소와 `asset_event` 를 한 트랜잭션으로 | — | 자산 표는 core 다. 구매가는 돈이라 `cost` 권한으로 쓰고, 계약 연동과 개별 값 가운데 무엇을 쓸지도 `cost` 가 정한다 |
| 소프트웨어의 내년 예상 인상률 — 관리 책임자의 입력 (`software.expectedRaisePct`, 2026-12-09, 03-decisions 13-221 · 리뷰 R-122) | `cost` (층 2) — 판정 · 쓰기는 `cost` 의 service, 소프트웨어 표 쓰기와 `change_log` 는 core 창구(`core/app/software/raise.ts`)로 한 트랜잭션 | — | 소프트웨어 표는 `account`(층 1)의 것이고, 관리 책임자가 쓸 수 있는지 가르는 자동 값(갱신 기록 · 회사 평균 · 소비자물가)은 `cost` 의 계약에서 나온다. 판정과 쓰기를 한 경계에 두려고 개별 구매가와 같은 길로 간다. `software` 수정 권한자의 소프트웨어 수정 칸은 지금대로 `account` 가 쓴다 |
| 대시보드의 오늘 할 일 카드 | 그 일을 가진 모듈 → `panels` | — | 분실은 `loss`, 실사는 `inventory-audit`, 만료는 `expiry` |
| 대시보드의 카드 줄 (2026-12-01, 03-decisions 13-102 · 리뷰 R-49) | 하드웨어 자산은 `lifecycle` (층 1), 소프트웨어 월 환산 · 연 비용 · 90일 안 계약 갱신은 `cost` (층 2) → `panels`(`dashboard.cards`) | `classification.reads`(대분류 이름) | 그 숫자를 가진 모듈. 한 조각이 카드 여럿을 그리면 카드 줄의 조각 상자는 칸을 만들지 않는다(`display: contents`) — 카드가 한 줄에 넷으로 선다 |
| 머리의 의견 보내기 (2026-12-01, 03-decisions 13-71 · 리뷰 R-46) | `feedback` (층 1) → `panels`(`top.actions`) | `directory.reads`(적은 사람의 직무 이름) | `feedback`. 의견함은 프로필 메뉴(`navs` order 115)다. 이슈 본문의 거름 목록(이름 · 자산번호 · 시리얼)은 core/app 이 읽고(core 는 어느 표든 읽는다 — 같은 층의 `lifecycle` 을 부르지 않으려는 것), 거르는 순수 함수는 core/domain 에 둔다 |
| 대시보드의 곧 만료 (U-7b) | `expiry` (층 3) → `panels`(`dashboard.soon`) | `lifecycle.reads`(보증) · `cost.reads`(계약) | 만료를 모아 보는 모듈 |
| 대시보드의 최근 변경 (U-7b) | `asset-map` (층 3) → `panels`(`dashboard.soon`) | `lifecycle.reads`(자산 이력) · `account.reads`(소프트웨어 할당 · 해제) | 자산과 소프트웨어 이력을 함께 모은다 — 같은 층 1 끼리는 서로 읽지 못하므로 위 층이 모은다(05-questions U7-7). 사용자 이름은 그 이력을 가진 모듈의 `reads` 가 정보 공개 범위로 거른 값을 받는다 |
| 임직원 상세 | `directory` (층 0) + 자산·라이선스 조각(`lifecycle` · `account` → `panels`) | — | 사람 화면은 층 0. 위 층의 내용은 조각으로 |
| 조직 구성원 표의 계정 수 (2026-11-29, 03-decisions 13-18) | core (`core/app/software/held.ts` — 사람별 활성 계정 수) · 화면은 `directory` (층 0) | — | 계정 표는 `account`(층 1)의 것이라 층 0 이 읽지 못한다. 임직원 목록의 보유 자산 수(05-questions U4-7)와 같은 길 — 공개 범위는 `directory/visibility.ts` 의 `software.holder` **참조용 사본**으로 판정하고 테스트가 `account` 의 선언과 대조한다(07-permissions) |
| 분류 상세의 "이 분류의 자산" (2026-11-29, 03-decisions 13-45) | `lifecycle` (층 1) → `panels`(`class.detail`) | `classification.reads`(그 분류 아래 말단 분류) | 분류 화면은 층 0, 자산과 사용자 이름(`asset.holder`)은 층 1 의 것이다. 분류 트리의 자산 수는 `classification` 이 core 창구(`core/app/asset/by-class.ts`)로 센다 — 분류 삭제 · 옮기기가 자산 수를 세는 길과 같다 |
| 속성 정의 수정의 적용 범위 · 빈 자산 (2026-11-30, 03-decisions 13-69 · 13-95, 리뷰 R-43) | `classification` (층 0) — 자산 값은 core 창구(`core/app/asset/by-class.ts`)로 읽는다. 자산 목록의 `?attrEmpty=` 는 `lifecycle` (층 1) | `classification.reads`(값이 빈 자산 id) | 정의와 적용 범위를 가진 모듈이 판정한다 — 필수 막는 문구 · "빈 자산 n대 보기" 의 수 · 걸러진 목록이 **판정 함수 하나**를 지난다. 자산 목록은 받은 id 를 다른 거르기와 AND 로 건다 |
| CSV 예시 파일 | `integrity` (층 2) | `classification.reads` | 가져오기를 가진 모듈 |

```
대시보드 (lifecycle, 층 1)
  └ panelsOf('dashboard.cards') ← lifecycle(하드웨어 자산) · cost(월 환산 · 연 비용 · 90일 안 계약 갱신)
  └ panelsOf('dashboard.main') ← core/slots ← cost.slot.panels  (층 2)
                                              ← expiry.slot.panels (층 3)
임직원 상세 (directory, 층 0)
  └ PanelTabs('person.detail') ← lifecycle(tab assets) · account(tab licenses) — 고른 탭의 조각만 그림
  └ Panels('person.leave') ← lifecycle(10) · cost(15, 해제할 계정 + 월간 비용) · account(20, 맡은 것)
분류 관리 (classification, 층 0)
  └ panelsOf('class.detail') ← lifecycle — 이 분류의 자산 최근 10건 + 자산 목록에서 보기
```

**쓰기는 조각이 자기 모듈의 api 로 보낸다.** 임직원 상세의 "라이선스 부여" 는 `account` 의 조각이 `account` 의 api 를 부른다. 아래 층의 화면은 무엇이 쓰이는지 모른다.

## 트랜잭션 경계

service 함수 하나가 트랜잭션 하나다.

```
트랜잭션 {
  1 객체 인가 확인
  2 상태 변경 (asset)
  3 이력 기록 (asset_event)
}
커밋
→ 알림 발송 · 파일 쓰기 · 외부 호출   (트랜잭션 밖)
```

실패하면 세 단계가 전부 되돌아가므로 **상태만 바뀌고 이력이 없는 자산이 생기지 않는다.** 구 시스템의 변경이력이 115건에 그친 원인이 이것이다.

알림을 커밋 후로 뺀 이유는 두 가지다. 메일 서버가 느리면 트랜잭션이 그만큼 열려 있고, 알림 실패가 상태 변경을 되돌리는 것도 맞지 않다.

## 객체 단위 인가

역할 권한은 메뉴와 버튼을 가리고, dto 는 보내는 필드를 거른다. **둘 다 "이 건을 볼 자격"은 확인하지 않는다.**

조회 권한만 가진 사용자가 `/api/assets/47` 을 직접 호출하면 service 와 dto 를 모두 거치고도 남의 자산이 응답된다. 네 지점에서 따로 확인한다.

| 지점 | 확인 |
|---|---|
| 조회 | `canRead(ctx, asset)` |
| 수정 | `canWrite(ctx, asset)` |
| 첨부 다운로드 | `canReadAttachment(ctx, attachment)` — 계약 첨부는 비용 권한을 따름 |
| 내보내기 | 범위를 먼저 좁힘 |

없는 것과 권한 없는 것을 구분해 응답하지 않는다. 둘 다 404 다.

## 모듈 하나의 파일 구성

| 파일 | 역할 |
|---|---|
| `slot.ts` | 사이드바 항목·화면 경로·층 번호 등록 |
| `reads.ts` | 다른 모듈에 공개하는 읽기 함수만 |
| `dto.ts` | 주고받을 값의 모양 |
| `service.ts` | 로직 + 객체 인가 + 트랜잭션 |
| `api/` | 요청을 받아 service 로 넘김 |
| `pages/` | 화면 |
| `locales/` | 번역 문구 |
| `tests/` | 모듈 테스트 |

여덟 개가 다 있어야 한다. 쓸 내용이 없으면 빈 파일에 주석으로 이유를 적는다.

## 규칙을 강제하는 방법

문서에 적는 대신 테스트가 막는다. `tests/arch/layer.test.ts` 가 import 그래프를 읽어 아래를 검사한다.

1. 모듈은 자기보다 낮은 층만 참조
2. 모듈 간 호출은 `reads` 만
3. core 는 모듈을 import 하지 않음 (`slots.ts` 예외)
4. `core/domain` 은 외부 라이브러리를 import 하지 않음
5. 화면과 api 는 Prisma 를 직접 쓰지 않음

DB 를 쓰지 않으므로 저장할 때마다 돌려도 부담이 없다.
