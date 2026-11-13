# 02 데이터

## 네이밍

| 대상 | 규칙 | 예 |
|---|---|---|
| 모델 | PascalCase 단수 | `Asset`, `AssetEvent` |
| 테이블 | snake_case 단수 | `@@map("asset")` |
| 필드 | camelCase | `assetNo`, `opStatus` |
| 컬럼 | snake_case | `@map("asset_no")` |
| enum 값 | SCREAMING_SNAKE | `IN_USE`, `WIPE_REQUIRED` |
| 외래키 필드 | `<대상>Id` | `holderId`, `contractId` |

모든 모델에 `@@map` 을 붙인다. 모든 camelCase 필드에 `@map` 을 붙인다.

### 예외 — `prisma/schema/auth.prisma`

Better Auth 가 생성하는 `User` · `Session` · `Account` · `Verification` 네 모델은 위 규칙 밖이다. 손으로 고치지 않는다.

| 규칙 | 이 파일에서 | 이유 |
|---|---|---|
| 컬럼 snake_case | camelCase 그대로 (`emailVerified`) | Better Auth 가 그 이름으로 질의함 |
| `cascade delete` 금지 | `session`·`account` 는 Cascade | 세션 정리가 라이브러리 책임임 |
| PK `@db.Uuid` | `String @id` (uuid 아님) | 라이브러리가 id 를 직접 만듦 |

필드를 더해야 하면 `lib/auth.ts` 의 `user.additionalFields` 에 적고 `npm run auth:generate` 를 다시 돌린다. 생성물 머리에 붙어 나오는 `generator` · `datasource` 블록은 지운다 — `schema.prisma` 와 중복되어 validate 가 막힌다.

## 기본값

- PK 는 `String @id @default(uuid()) @db.Uuid`. 자동 증가 정수를 쓰지 않는다.
- 생성·수정 시각은 `createdAt @default(now())` / `updatedAt @updatedAt`.
- **사람이 고치는 테이블에는 `version Int @default(0)` 를 둔다.** 저장할 때 `where: { id, version }` 으로 걸고 `version: { increment: 1 }` 로 올린다. 0건이 갱신되면 그 사이 남이 고친 것이므로 오류를 던진다. 조건 없는 `update` 는 뒤에 쓴 쪽이 이기고, `asset_event.before` 에 엉뚱한 값이 남아 되돌리기까지 틀어진다.
- 날짜만 필요하면 `@db.Date`. 시각까지 필요하면 그냥 `DateTime`.
- **손으로 쓰는 SQL 도 이 규정을 따른다.** 시각 칸에 `timestamptz` 를 쓰면 스키마의 `DateTime`(= `timestamp(3)`)과 어긋나, 다음 `migrate dev` 가 그것을 되돌리는 ALTER 를 다른 마이그레이션 안에 끼워 넣는다(07-pitfalls 46).

## 하지 않는 것

- 자산번호·시리얼을 외래키로 쓰지 않는다. 바뀔 수 있는 값이다. 참조는 `id` 로만 한다.
- 상태를 한 칸에 몰지 않는다. 운영·사고·점검은 각각 다른 칸이다.
- 분류별 속성을 테이블로 만들지 않는다. `asset.attrs` jsonb 에 넣는다.
- 폴리모픽 외래키(`targetType` + `targetId`)를 쓰지 않는다. 조인 테이블과 nullable FK 로 푼다.
- `cascade delete` 를 쓰지 않는다. 이력이 함께 사라진다.

## 설정 파일

연결 문자열과 스키마 폴더는 저장소 루트의 `prisma.config.ts` 에만 적는다. Prisma 7 은 `datasource` 의 `url` 을 읽지 않고(P1012), `prisma/schema/` 폴더를 자동으로 찾지도 않으며, `.env` 를 자동으로 읽지도 않는다. 세 가지가 모두 이 파일에서 해결된다.

`PrismaClient` 는 `@prisma/adapter-pg` 어댑터를 받는다. `core/infra/db.ts` 한 곳에서만 만든다.

## 마이그레이션

```bash
npx prisma migrate dev --name <무엇을_바꿨는지>
```

- 이름은 영문 snake_case 로 적는다. `add_contract_target` 처럼 내용을 알 수 있게.
- **폴더 이름을 손으로 적을 때 미래 날짜를 쓰지 않는다.** 적용 순서가 사전순이므로, 미래 날짜를 적으면 이후 `migrate dev` 가 만드는 마이그레이션이 그 앞에 끼어들어 빈 DB 배포가 깨진다. `date -u` 로 확인한 시각보다 과거를 쓴다.
- DB 에 직접 SQL 을 치지 않는다. 쳤다면 스키마와 어긋난다.
- GIN 인덱스는 Prisma 가 지원한다. `@@index([attrs(ops: JsonbOps)], type: Gin, map: "...")` 로 스키마에 적는다.
- **부분 인덱스**는 문법이 없다. `--create-only` 로 빈 마이그레이션을 만들어 직접 적는다. 스키마에 흔적이 남지 않으므로 이후 `migrate dev` 가 DROP 을 제안할 수 있다 — 제안이 나오면 DROP 문을 지우고 원래 CREATE 문을 다시 붙인다.

## 앞으로만 가는 마이그레이션

자동 배포에서 코드는 되돌릴 수 있지만 스키마는 자동으로 못 되돌린다. 컬럼을 지울 때 두 번에 나눈다.

| 배포 | 하는 일 |
|---|---|
| 1차 | 새 컬럼 추가, 양쪽에 쓰기, 읽기는 새 컬럼 |
| 2차 | 옛 컬럼 삭제 |

1차에서 문제가 생기면 코드만 되돌려도 옛 컬럼이 남아 있어 동작한다.

**이름 변경은 삭제와 같다.** 표·칸·enum 값의 이름을 바꾸면 옛 이름이 사라진다. `RENAME COLUMN` · `RENAME VALUE` 한 줄로 바꾸지 않고, 새 이름을 더하는 1차와 옛 이름을 지우는 2차로 나눈다.

**운영 DB 가 생기기 전에는 이 제약을 적용하지 않았다**(design 05-operations "배포"). 이름을 한 번에 바꾼 마이그레이션이 셋 있고, `tests/arch/migration.test.ts` 가 그 셋을 목록으로 묶어 둔다. 넷째가 생기면 실패한다 — **EC2 에 실제 데이터가 들어간 뒤라면 두 번에 나누고**, 아직 운영 전이면 목록에 까닭과 함께 더한다. 제약·인덱스의 이름만 바꾸는 것은 대상이 아니다.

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
| 로그인 이력 | 1년 |
| 월간 내보내기 | 5년 |
| 원본 CSV | 1개월 (지금은 DB `stored_file`, 나중에 S3) |
| 가져오기 묶음·충돌 기록 | 적용 뒤 3개월 — 되돌리기 기간과 같다. 적용하지 않은 묶음은 올린 뒤 3개월 |
