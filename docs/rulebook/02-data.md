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

모든 모델에 `@@map`, 모든 camelCase 필드에 `@map` 을 지정한다.

### 예외 — `prisma/schema/auth.prisma`

Better Auth 가 생성하는 `User` · `Session` · `Account` · `Verification` 네 모델은 위 규칙을 적용하지 않는다. 수동으로 고치지 않는다.

| 규칙 | 이 파일의 예외 | 이유 |
|---|---|---|
| 컬럼 snake_case | camelCase 그대로 (`emailVerified`) | Better Auth 가 해당 이름으로 쿼리함 |
| `cascade delete` 금지 | `session`·`account` 는 Cascade | 세션 정리를 라이브러리가 담당함 |
| PK `@db.Uuid` | `String @id` (uuid 아님) | 라이브러리가 id 를 직접 생성함 |

필드를 추가해야 하면 `lib/auth.ts` 의 `user.additionalFields` 에 선언하고 `npm run auth:generate` 를 다시 실행한다. 생성된 파일 상단의 `generator` · `datasource` 블록은 삭제한다 — `schema.prisma` 와 중복 선언되어 `prisma validate` 가 실패한다.

## 기본값

- PK 는 `String @id @default(uuid()) @db.Uuid`. 자동 증가 정수를 사용하지 않는다.
- 생성·수정 시각은 `createdAt @default(now())` / `updatedAt @updatedAt`.
- **사람이 수정하는 테이블에는 `version Int @default(0)` 를 둔다.** 낙관적 잠금(optimistic lock) 방식이다. 저장할 때 `where: { id, version }` 조건을 지정하고 `version: { increment: 1 }` 로 증가시킨다. 갱신 결과가 0건이면 다른 사용자가 먼저 수정한 것이므로 오류를 발생시킨다. 버전 조건이 없는 `update` 는 나중에 저장한 값이 앞의 변경을 덮어쓰고(lost update), `asset_event.before` 에 잘못된 값이 기록되어 복원 결과까지 손상된다.
- 날짜만 필요하면 `@db.Date`. 시각까지 필요하면 `DateTime` 을 사용한다.
- **직접 작성하는 SQL 도 이 규정을 따른다.** 시각 컬럼에 `timestamptz` 를 사용하면 스키마의 `DateTime`(= `timestamp(3)`)과 불일치해, 다음 `migrate dev` 가 타입을 되돌리는 ALTER 문을 관련 없는 마이그레이션에 포함시킨다(07-pitfalls 46).

## 금지 사항

- 자산번호·시리얼을 외래키로 사용하지 않는다. 변경될 수 있는 값이므로 참조는 `id` 로만 한다.
- 여러 상태를 한 컬럼에 통합하지 않는다. 운영·사고·점검 상태는 각각 별도 컬럼으로 분리한다.
- 분류별 속성을 테이블로 만들지 않는다. `asset.attrs` jsonb 컬럼에 저장한다.
- 폴리모픽 외래키(`targetType` + `targetId`)를 사용하지 않는다. 조인 테이블과 nullable FK 로 모델링한다.
- `cascade delete` 를 사용하지 않는다. 이력 데이터까지 연쇄 삭제된다.

## 설정 파일

연결 문자열과 스키마 폴더는 저장소 루트의 `prisma.config.ts` 에만 선언한다. Prisma 7 은 `datasource` 의 `url` 을 읽지 않고(P1012), `prisma/schema/` 폴더를 자동으로 탐색하지 않으며, `.env` 를 자동으로 로드하지도 않는다. 세 가지 설정을 모두 이 파일에서 처리한다.

`PrismaClient` 는 `@prisma/adapter-pg` 어댑터를 받는다. 인스턴스는 `core/infra/db.ts` 한 곳에서만 생성한다.

## 마이그레이션

```bash
npx prisma migrate dev --name <무엇을_바꿨는지>
```

- 이름은 영문 snake_case 로 작성하고, `add_contract_target` 처럼 변경 내용을 식별할 수 있게 한다.
- **폴더 이름을 직접 지정할 때 미래 시각을 사용하지 않는다.** 마이그레이션은 이름의 사전순으로 적용되므로, 미래 시각을 지정하면 이후 `migrate dev` 가 생성한 마이그레이션이 먼저 적용되어 빈 DB 배포가 실패한다. `date -u` 로 확인한 현재 시각보다 이전 값을 사용한다.
- DB 에 SQL 을 직접 실행하지 않는다. 직접 실행한 변경은 마이그레이션 이력에 남지 않아 스키마 드리프트(drift)를 유발한다.
- GIN 인덱스는 Prisma 가 지원하므로 `@@index([attrs(ops: JsonbOps)], type: Gin, map: "...")` 로 스키마에 선언한다.
- **부분 인덱스**(partial index)는 Prisma 스키마 문법이 지원하지 않는다. `--create-only` 로 빈 마이그레이션을 생성해 SQL 을 직접 작성한다. 스키마에 선언이 남지 않으므로 이후 `migrate dev` 가 DROP 을 제안할 수 있다 — 이 경우 DROP 문을 삭제하고 기존 CREATE 문을 유지한다.

## 앞으로만 가는 마이그레이션

자동 배포에서 애플리케이션 코드는 롤백할 수 있지만 스키마 변경은 자동으로 롤백할 수 없다. 컬럼을 지울 때 두 번에 나눈다.

| 배포 | 작업 |
|---|---|
| 1차 | 신규 컬럼 추가, 신규·기존 컬럼에 동시 쓰기(dual write), 읽기는 신규 컬럼 |
| 2차 | 기존 컬럼 삭제 |

1차 배포에서 장애가 발생하면 코드만 롤백해도 기존 컬럼이 남아 있어 정상 동작한다.

**이름 변경은 삭제와 동일하게 취급한다.** 테이블·컬럼·enum 값의 이름을 변경하면 기존 이름을 참조하는 이전 버전 코드가 실패한다. `RENAME COLUMN` · `RENAME VALUE` 한 문장으로 처리하지 않고, 새 이름을 추가하는 1차와 기존 이름을 삭제하는 2차로 분리한다.

**운영 DB 가 생기기 전에는 이 제약을 적용하지 않았다**(design 05-operations "배포"). 이름을 단일 단계로 변경한 마이그레이션이 3건 있으며, `tests/arch/migration.test.ts` 가 이를 허용 목록으로 관리한다. 목록에 없는 건이 추가되면 테스트가 실패한다 — **EC2 에 운영 데이터가 적재된 뒤에는 두 단계로 분리하고**, 운영 전이면 허용 목록에 이유와 함께 추가한다. 제약 조건·인덱스의 이름 변경은 대상이 아니다.

## 대소문자를 구분하지 않는 조회 (2027-01-01, 13-437)

Prisma 는 `mode: 'insensitive'` 를 지정한 `equals` 와 `contains` 를 `ILIKE` 로 변환하고 값을 이스케이프하지 않는다. 값에 있는 `_` 와 `%` 가 와일드카드로 처리되어 다른 값과 일치한다. 이메일 · 자산번호 · 이름의 조회 조건은 직접 작성하지 않고 공용 함수로 만든다.

| 용도 | 조건 | 생성되는 SQL |
|---|---|---|
| 정확히 일치 | `in: [값]` + `mode: 'insensitive'` | `LOWER(열) IN (LOWER(값))` |
| 일부 일치(검색) | `contains` + `mode: 'insensitive'`. 값의 `\` · `%` · `_` 앞에 `\` 를 추가 | `열 ILIKE '%' \|\| 값 \|\| '%'` |

- `in` 에 전달하는 값은 이스케이프하지 않는다. 이스케이프하면 일치하는 값을 찾지 못한다.
- `mode` 가 없는 `contains` · `startsWith` · `endsWith` 도 `LIKE` 로 변환되므로 값을 같은 방식으로 이스케이프한다.
- SQL 은 Prisma 7.10.1 에서 확인했다. 버전을 변경하면 DB 테스트로 다시 확인한다.

## jsonb 를 쓸 때

`asset.attrs` 는 DB 가 타입을 검사하지 않는다. `attr_def.type` 에 따른 검증을 반드시 `service` 에서 수행한다.

```ts
// attrs 에 저장하기 전에 항상 검증한다
const parsed = validateAttrs(classId, input.attrs)
```

## 보관 기간

| 대상 | 기간 |
|---|---|
| 자산 이력 | 3년 |
| 권한 변경 | 5년 |
| 로그인 이력 | 1년 |
| 월간 내보내기 | 5년 |
| 원본 CSV | 1개월 (현재 DB `stored_file`, 향후 S3) |
| 가져오기 묶음·충돌 기록 | 적용 뒤 3개월 — 되돌리기 기간과 같다. 적용하지 않은 묶음은 업로드 후 3개월 |
