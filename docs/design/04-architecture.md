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

`cost` 가 층 2 인 것도 같은 이유다. 계약 대상이 자산이거나 소프트웨어이므로(`contract_target`) 둘을 모두 읽어야 한다. 그래서 **소프트웨어 현황 화면(좌석 + 월 비용 + 만료일)은 `cost` 가 소유한다** — 좌석은 `account.reads` 로, 비용은 자기 테이블로 그린다. `account` 는 비용을 모른다.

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
