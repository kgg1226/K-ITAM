# 02 데이터

## 네이밍

| 대상 | 규칙 | 예 |
|---|---|---|
| 모델 | PascalCase 단수 | `Asset`, `AssetEvent` |
| 테이블 | snake_case 단수 | `@@map("asset")` |
| 필드 | camelCase | `assetNo`, `opStatus` |
| 컬럼 | snake_case | `@map("asset_no")` |
| enum 값 | SCREAMING_SNAKE | `IN_USE`, `WIPE_PENDING` |
| 외래키 필드 | `<대상>Id` | `holderId`, `contractId` |

모든 모델에 `@@map` 을 붙인다. 모든 camelCase 필드에 `@map` 을 붙인다.

## 기본값

- PK 는 `String @id @default(uuid()) @db.Uuid`. 자동 증가 정수를 쓰지 않는다.
- 생성·수정 시각은 `createdAt @default(now())` / `updatedAt @updatedAt`.
- **사람이 고치는 테이블에는 `version Int @default(0)` 를 둔다.** 저장할 때 `where: { id, version }` 으로 걸고 `version: { increment: 1 }` 로 올린다. 0건이 갱신되면 그 사이 남이 고친 것이므로 오류를 던진다. 조건 없는 `update` 는 뒤에 쓴 쪽이 이기고, `asset_event.before` 에 엉뚱한 값이 남아 되돌리기까지 틀어진다.
- 날짜만 필요하면 `@db.Date`. 시각까지 필요하면 그냥 `DateTime`.

## 하지 않는 것

- 자산번호·시리얼을 외래키로 쓰지 않는다. 바뀔 수 있는 값이다. 참조는 `id` 로만 한다.
- 상태를 한 칸에 몰지 않는다. 운영·사고·점검은 각각 다른 칸이다.
- 분류별 속성을 테이블로 만들지 않는다. `asset.attrs` jsonb 에 넣는다.
- 폴리모픽 외래키(`targetType` + `targetId`)를 쓰지 않는다. 조인 테이블과 nullable FK 로 푼다.
- `cascade delete` 를 쓰지 않는다. 이력이 함께 사라진다.

## 마이그레이션

```bash
npx prisma migrate dev --name <무엇을_바꿨는지>
```

- 이름은 영문 snake_case 로 적는다. `add_contract_target` 처럼 내용을 알 수 있게.
- DB 에 직접 SQL 을 치지 않는다. 쳤다면 스키마와 어긋난다.
- Prisma 문법으로 안 되는 것(부분 인덱스, GIN)은 `--create-only` 로 빈 마이그레이션을 만들어 직접 적는다.

## 앞으로만 가는 마이그레이션

자동 배포에서 코드는 되돌릴 수 있지만 스키마는 자동으로 못 되돌린다. 컬럼을 지울 때 두 번에 나눈다.

| 배포 | 하는 일 |
|---|---|
| 1차 | 새 컬럼 추가, 양쪽에 쓰기, 읽기는 새 컬럼 |
| 2차 | 옛 컬럼 삭제 |

1차에서 문제가 생기면 코드만 되돌려도 옛 컬럼이 남아 있어 동작한다.

## jsonb 를 쓸 때

`asset.attrs` 는 DB 가 타입을 검사하지 않는다. `attr_def.type` 에 따른 검증을 반드시 `service` 에서 한다.

```ts
// attrs 에 값을 넣기 전에 항상 통과시킨다
const parsed = validateAttrs(classId, input.attrs)
```

## 보관 기간

| 대상 | 기간 |
|---|---|
| 자산 이력 | 3년 |
| 권한 변경 | 5년 |
| 접속 기록 | 1년 |
| 월간 내보내기 | 5년 |
| 원본 CSV | 1개월 |
