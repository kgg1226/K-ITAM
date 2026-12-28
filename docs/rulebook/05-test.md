# 05 테스트

## 문서 구성

테스트를 추가하면 "위치" 의 첫 경로에 맞는 문서의 표에 한 행을 더한다.

| 문서 | 다루는 위치 |
|---|---|
| 이 문서 | 테스트 종류와 작성 규칙 |
| `05-test-common.md` | `tests/arch` · `core` · `tests/app` · 여러 모듈에 걸친 `e2e` |
| `05-test-asset.md` | `modules/lifecycle` · `classification` · `integrity` · `ip-guard` · `evidence` · `expiry` · `asset-map` |
| `05-test-account.md` | `modules/directory` · `account` |
| `05-test-cost.md` | `modules/cost` |

## 무엇을 어디서

| 대상 | 위치 | DB | 시점 |
|---|---|---|---|
| 규칙 함수 (상태 전이, CIDR, 등급 산출) | 대상 옆 `*.test.ts` | 없음 | 저장할 때마다 |
| service (인가·트랜잭션 포함) | `modules/<이름>/tests/` | 테스트 DB | 커밋 전 |
| 서버가 만든 문구의 날짜(03-decisions 13-48 · design-system "날짜") — 오류 문구(환율 고시 · 결제의 귀속 달 · 파기 보유기간)와 알림 제목 · 본문(만료 묶음 · 보유기간 경과 · 초기화 필요 · 월간 내보내기 · 관리 책임자 처리)에 `yyyy/mm/dd`(달은 `yyyy/mm`, 시각은 `yyyy/mm/dd HH:mm`)로 저장되고 ISO(`2026-11-29`) 형식이 없음. 저장되는 값(변경 이력 라벨 · 비용 행 메모 · 환율 출처)은 ISO 그대로 | 각 모듈의 `service.db.test.ts` · `jobs.db.test.ts` | 테스트 DB | 커밋 전 |
| 스키마 제약 (CHECK·부분 인덱스) | `tests/schema/` | 테스트 DB | 마이그레이션을 변경할 때 |
| 브라우저 경로 | `e2e/` | 테스트 DB | PR · main 푸시마다 CI 에서 전체(03-decisions 13-379 · 리뷰 R-311). 배포도 이 결과를 기다린다. 화면을 변경하면 그 화면의 테스트를 같은 PR 에서 수정한다 |

DB 테스트의 정리는 `tests/db/clean.ts` 의 `cleanDb()` 하나를 쓴다. 파일마다 따로 기재하면 테이블을 더할 때 한 곳을 누락해, 자기 코드와 무관한 이유로 다른 스위트가 실패한다. 삭제하다 차단되면 차단된 표 이름이 오류 첫 줄에 나온다(`wipe`, 리뷰 R-286).

DB 테스트의 시간 제한은 테스트 15초 · 준비/정리 30초다(`vitest.db.config.mts`, 2026-12-22 리뷰 R-286 · 03-decisions 13-340). 근거: CI 통과 8회 실측의 가장 느린 테스트가 2.52초 — 그 3배(7.6초)에 느린 러너 여유를 더했다. 기본 5초에서는 평소 0.5초인 테스트가 중단되고, 중단된 테스트가 아직 쓰는 동안 다음 정리가 외래 키 오류로 이어졌다. 테스트 하나가 이 값을 초과하면 제한을 올리지 말고 테스트를 나눈다.

## 규칙 함수 테스트

순수 함수만 테스트한다. DB 를 연결하면 느려져서 안 실행하게 된다.

```ts
it('초기화를 완료한 시점에 등급이 하급으로 돌아간다', () => {
  const r = completeWipe(acceptReturn(assign(base, 'p1', high)))
  expect(r.cia).toEqual({ c: 1, i: 1, a: 1 })
})
```

설계 결정 하나당 테스트 하나를 만든다. 위 테스트가 실패하면 "초기화 완료 시점에 등급이 떨어진다"는 결정이 깨진 것이다.

## service 테스트에서 반드시 볼 것

```ts
it('남의 자산은 조회되지 않는다', async () => {
  await expect(assetService.get(otherCtx, myAssetId)).rejects.toThrow()
})

it('상태 변경이 실패하면 이력도 남지 않는다', async () => {
  // 일부러 실패시키고 asset_event 가 비어 있는지 확인
})
```

인가와 트랜잭션은 눈으로 보고 넘어가기 쉬우므로 테스트로 고정한다.

## 층 테스트가 실제로 잡는지 확인

통과만 보면 테스트가 비어 있어도 모른다. 의도적으로 어겨보고 실패하는지 확인한 뒤 되돌린다.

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
