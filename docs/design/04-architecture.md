# 04 아키텍처

## 문서 구성

| 문서 | 절 |
|---|---|
| 이 문서 | 계층 · 의존 역전 · 모듈 층 · 모듈 간 호출 · 모듈 등록 · 트랜잭션 경계 · 객체 단위 인가 · 모듈 하나의 파일 구성 · 규칙을 강제하는 방법 |
| `04-architecture-slots.md` | 모듈이 core 에 맡기는 것(`Slot` 필드 · 화면 조각의 자리 · 조각을 탭으로 · 기능별 소유 모듈) |

## 계층

호출은 상위 계층에서 하위 계층 방향으로만 허용한다.

| 계층 | 책임 | 하지 않는 것 |
|---|---|---|
| `app/[locale]` | 라우트와 화면 조립 | 로직, Prisma 호출 |
| `modules/*/api` | 입력 검증 후 service 호출 | 권한 판단 |
| `modules/*/service` | 객체 인가 → 로직 → 트랜잭션 → 이력 | — |
| `core/app` | 등록·배정·회수·폐기 공통 응용 | 모듈 import |
| `core/domain` | 규칙. 순수 함수 | 외부 라이브러리 import |
| `core/infra` | Prisma 호출 | — |

## 의존 역전

의존 역전 원칙(DIP)은 `core/domain` 에만 적용한다. 저장소 인터페이스를 domain 이 선언하고 infra 가 구현하므로 의존 방향이 infra → domain 이 된다.

```
core/domain/asset/repo.ts     interface AssetRepo { findById, findByAssetNo, save }
                              interface UnitOfWork { run(fn) }
        ↑ implements
core/infra/prisma/asset-repo.ts   class PrismaAssetRepo
```

이 구조에서는 도메인 규칙을 DB 없이 단위 테스트할 수 있고, 저장소 구현을 교체해도 도메인 규칙이 영향을 받지 않는다.

## 모듈 층

번호가 낮은 층만 참조할 수 있고 같은 층끼리의 참조도 금지한다. 이 제약으로 순환 의존이 구조적으로 발생하지 않는다.

| 층 | 모듈 | 성격 | 제거 난이도 |
|---|---|---|---|
| 3 | evidence, asset-map, pii-flow, **expiry** | 여러 모듈의 데이터를 집계한다 | 즉시 제거 가능 |
| 2 | **cost**, **eol**, loss, inventory-audit, integrity, ip-guard | 하위 층의 원장을 조회해 판정한다 | 층 3 의 참조만 확인 |
| 1 | lifecycle, account | 원장(원본 데이터)을 소유한다 | 층 2·3 의 참조 확인 |
| 0 | classification, directory | 기반 모듈. 다른 모듈을 참조하지 않는다 | 사실상 코어이므로 제거 대상이 아님 |

**층 번호는 중요도가 아니라 호출 방향이다.** 포함 관계도 아니다 — 층 3 의 `expiry` 는 층 2 의 `cost` 를 포함하지 않고 `cost` 의 `reads` 를 호출한다. 각 모듈은 독립된 폴더와 테이블을 소유한다.

`expiry` 가 최상위 층인 이유는 부가 기능이기 때문이 아니라, 매일 09:00 알림 1건을 생성하기 위해 **보증 만료(lifecycle) · 계약 갱신(cost) · 지원 종료(eol) 데이터를 모두 조회해야** 하기 때문이다. 조회하는 모듈은 반드시 조회 대상보다 상위 층에 있어야 한다. 층 3 은 다른 모듈이 참조하지 않으므로 폴더 전체를 삭제해도 나머지 모듈은 정상 동작한다.

```
expiry (3)  ─┬→ cost (2)      계약 갱신일
             ├→ eol (2)       지원 종료
             └→ lifecycle (1) 보증 만료
cost (2)    ─┬→ lifecycle (1) 계약 대상이 자산
             └→ account (1)   계약 대상이 소프트웨어
eol (2)      →  lifecycle (1) 자산의 OS·모델로 판정
```

`cost` 가 층 2 인 이유도 같다. 계약 대상이 자산 또는 소프트웨어이므로(`contract_target`) 두 모듈을 모두 조회해야 한다. 따라서 **소프트웨어 현황 화면(좌석 + 월간 비용 + 만료일)은 `cost` 가 소유한다** — 좌석은 `account.reads` 로 조회하고 비용은 자체 테이블에서 조회한다. `account` 는 비용 데이터에 의존하지 않는다.

## 모듈 간 호출

다른 모듈은 `reads.ts` 에 선언된 함수로만 호출한다. **다른 모듈의** `service.ts` 직접 접근은 금지한다. 같은 모듈 안에서는 `pages` 가 `service` 를 직접 호출할 수 있다.

```ts
// modules/account/reads.ts — 다른 모듈에 공개하는 전체 API
import type { Ctx } from '@/core/domain/auth/ctx'

export const accountReads = {
  listByPerson(ctx: Ctx, personId: string): Promise<AccountSummary[]>,
  countSeats(ctx: Ctx, softwareId: string): Promise<SeatCount>,
  isAdmin(ctx: Ctx, accountId: string): Promise<boolean>,
}
```

`ctx` 를 전달받는 이유는 service 와 같다. 호출 주체를 식별할 수 없으면 인가를 검증할 수 없다.

`reads.ts` 는 **`service.ts` 와 함께 Prisma 직접 호출이 허용되는 두 파일**이다. 같은 모듈의 service 를 래핑하거나 저장소를 직접 사용할 수 있다. 층 검사 테스트는 이 두 파일을 예외로 처리한다.

읽기 함수만 공개하고 쓰기 함수는 공개하지 않는다. 한 모듈이 다른 모듈의 데이터를 변경하면 이력 기록의 책임 소재가 불분명해진다.

## 모듈 등록

코어는 `modules/index.ts` 한 파일만 import 한다.

```
modules/*/slot.ts  →  modules/index.ts  →  core/slots.ts  →  사이드바 링크·층 번호
```

**라우트는 여기서 만들어지지 않는다.** Next.js 는 파일시스템 라우팅이므로 `app/[locale]/<경로>/page.tsx` 가 모듈 화면을 re-export 하는 로직 없는 파일로 존재해야 한다. 모듈을 삭제할 때 이 파일도 함께 삭제한다.

모듈을 추가할 때 코어는 수정하지 않는다. 모듈 폴더를 생성하고 `index.ts` 에 등록 항목 한 줄을 추가한다.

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

어느 단계에서든 실패하면 세 단계가 모두 롤백되므로 **상태만 변경되고 이력이 누락된 자산이 발생하지 않는다.** 구 시스템의 변경 이력이 115건에 그친 원인이 이 경계의 부재였다.

알림을 커밋 후로 분리한 이유는 두 가지다. 트랜잭션 안에서 발송하면 메일 서버의 응답 지연만큼 트랜잭션이 유지되고, 알림 실패가 상태 변경의 롤백으로 이어진다.

## 객체 단위 인가

역할 기반 권한은 메뉴와 버튼의 노출을 제어하고, dto 는 응답 필드를 제한한다. **두 방식 모두 특정 객체에 대한 접근 권한은 검증하지 않는다.**

조회 권한만 가진 사용자가 `/api/assets/47` 을 직접 호출하면 service 와 dto 를 모두 거쳐도 권한 없는 자산이 응답된다(IDOR 취약점). 이를 차단하기 위해 네 지점에서 객체 단위로 검증한다.

| 지점 | 확인 |
|---|---|
| 조회 | `canRead(ctx, asset)` |
| 수정 | `canWrite(ctx, asset)` |
| 첨부 다운로드 | `canReadAttachment(ctx, attachment)` — 계약 첨부에는 비용 조회 권한을 적용 |
| 내보내기 | 조회 범위를 먼저 제한 |

존재하지 않는 경우와 권한이 없는 경우를 구분하지 않고 모두 404 를 반환한다.

## 모듈 하나의 파일 구성

| 파일 | 역할 |
|---|---|
| `slot.ts` | 사이드바 항목·화면 경로·층 번호 등록 |
| `reads.ts` | 다른 모듈에 공개하는 읽기 함수만 |
| `dto.ts` | 입출력 데이터의 타입 |
| `service.ts` | 로직 + 객체 인가 + 트랜잭션 |
| `api/` | 요청 검증 후 service 에 위임 |
| `pages/` | 화면 |
| `locales/` | 번역 문구 |
| `tests/` | 모듈 테스트 |

여덟 항목이 모두 필수다. 구현할 내용이 없으면 빈 파일에 이유를 주석으로 기재한다. `api/` 의 예외는 rulebook 01-structure 를 따른다.

## 규칙을 강제하는 방법

문서의 규칙을 테스트로 강제한다. `tests/arch/layer.test.ts` 가 import 그래프를 분석해 아래 항목을 검사한다.

1. 모듈은 자기보다 낮은 층만 참조
2. 모듈 간 호출은 `reads` 만 허용
3. core 는 모듈을 import 하지 않음 (`slots.ts` 예외)
4. `core/domain` 은 외부 라이브러리를 import 하지 않음
5. 화면과 api 는 Prisma 를 직접 호출하지 않음

DB 연결이 필요 없는 정적 분석이므로 파일을 저장할 때마다 실행해도 비용이 낮다.
