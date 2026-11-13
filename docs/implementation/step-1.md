# 구현 1단계 — 프로젝트 골격
빈 폴더에서 로그인이 되는 상태까지. **한 번에 한 단계만 하고 완료 조건을 확인한 뒤 넘어간다.**

## 이 문서를 쓰는 법
> AI 코딩 도구에 넘길 때

| 원칙 | 이유 |
|---|---|
| 한 번에 한 단계만 지시함 | 여러 단계를 한꺼번에 주면 중간에서 설계를 바꿔버림 |
| 완료 조건을 확인하고 다음으로 | 앞 단계가 깨진 채 쌓이면 원인을 찾기 어려움 |
| CLAUDE.md 를 먼저 만듦 | 매 세션 자동으로 읽히므로 규칙이 반복 설명 없이 적용됨 |
| 코드를 그대로 붙여넣음 | 요약해서 전달하면 빠진 줄이 생김 |

## CLAUDE.md

> 저장소 루트에 둠 · 매 세션 자동으로 읽힘

이 패키지에 포함된 `CLAUDE.md` 와 `AGENTS.md` 를 저장소 루트에 그대로 둔다. 내용은 중복해 싣지 않는다 — 두 벌이 있으면 한쪽만 고쳐져 어긋난다.

## 단계 0 · 저장소와 의존성
> 버전을 고정해 설치

**`터미널`**

```bash
npx create-next-app@16.4.5 asset-ledger \
  --typescript --app --no-tailwind --no-src-dir \
  --import-alias "@/*" --use-npm

cd asset-ledger

# 스캐폴드가 만든 페이지와 스타일만 지운다.
# app/layout.tsx 는 지우지 않는다 — Next.js App Router 의 필수 파일이고
# <html> 은 이 파일에서만 렌더해야 한다. 아래에서 내용만 최소로 바꾼다.
rm -f app/page.module.css app/globals.css
```

**`터미널 — 의존성 고정 설치`**

```bash
npm i prisma@7.10.1 @prisma/client@7.10.1
npm i @prisma/adapter-pg@7.10.1   # Prisma 7 은 드라이버 어댑터로 접속함
npm i better-auth@1.7.16
npm i zod@4.6.7 pino@9 pino-pretty@13
npm i -D vitest@5.1.0 tsx@4
npm i -D @playwright/test@1
npx playwright install chromium
```

**`package.json — scripts 교체`**

```
{
  "scripts": {
    "dev": "next dev",
    "build": "next build",
    "start": "next start",
    "test": "vitest run",
    "test:arch": "vitest run tests/arch",
    "test:watch": "vitest",
    "db:migrate": "prisma migrate dev",
    "db:deploy": "prisma migrate deploy",
    "db:seed": "node --env-file=.env --import tsx prisma/seed.ts",
    "db:studio": "prisma studio",
    "ip-allowlist:disable": "node --env-file=.env --import tsx scripts/ip-allowlist-disable.ts",
    "auth:generate": "npx auth@1.7.17 generate --config lib/auth.ts --output prisma/schema/auth.prisma -y"
  }
}
```

**`.gitignore — 끝에 추가`**

```
.env
.env.*
!.env.example
/prisma/*.db
/.next-profiles
```

스캐폴드가 만든 `app/layout.tsx` 와 `app/page.tsx` 의 내용을 아래로 바꾼다.

**`app/layout.tsx`**

```tsx
// Next.js App Router 의 루트 레이아웃. <html> 과 <body> 는 여기서만 렌더한다.
// app/[locale]/layout.tsx 가 단계 7 에 생기지만 그것은 사이드바만 그리는 <div> 다.
import './globals.css'

export const metadata = { title: '자산 원장' }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  )
}
```

**`app/page.tsx`**

```tsx
import { redirect } from 'next/navigation'

export default function Root() {
  redirect('/ko')
}
```

`app/globals.css` 는 단계 7 에서 채운다. 지금은 빈 파일로 만들어 둔다.

```bash
touch app/globals.css
```

**버전 고정.** `npm i` 는 `^7.10.1` 처럼 캐럿을 붙인다. 아래 세 개는 캐럿을 떼고 정확히 박는다.

```bash
npm pkg set dependencies.prisma=7.10.1
npm pkg set dependencies.@prisma/client=7.10.1
npm pkg set dependencies.better-auth=1.7.16
npm install
```

**완료 조건**

- [ ] npm run dev 로 기본 화면이 뜸
- [ ] / 로 가면 /ko 로 넘어가고 404 가 뜸 (단계 7 까지는 정상)
- [ ] package.json 의 prisma · @prisma/client · better-auth 에 캐럿이 없음
- [ ] git status 에 .env 가 보이지 않음
- [ ] npx prisma --version 이 7.10.1 을 출력함

## 단계 1 · Docker Compose 와 데이터베이스
> 개발 중에는 DB 만 컨테이너로

**`docker-compose.yml`**

```yaml
# 개발용 — 데이터베이스만 컨테이너로 띄우고 앱은 호스트에서 실행함
services:
  postgres:
    image: postgres:18.6-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: ${POSTGRES_USER}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
      POSTGRES_DB: ${POSTGRES_DB}
    ports:
      - "127.0.0.1:5432:5432"
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U ${POSTGRES_USER} -d ${POSTGRES_DB}"]
      interval: 10s
      timeout: 5s
      retries: 5

volumes:
  pgdata:
```

**`.env.example`**

```
# 복사해서 .env 로 쓰고 **** 자리를 채움
POSTGRES_USER=ledger
POSTGRES_PASSWORD=****
POSTGRES_DB=ledger

DATABASE_URL=postgresql://ledger:****@localhost:5432/ledger

# openssl rand -base64 32 으로 생성
BETTER_AUTH_SECRET=****
BETTER_AUTH_URL=http://localhost:3000
```

**`터미널`**

```bash
cp .env.example .env
# .env 를 열어 **** 자리를 채움
openssl rand -base64 32   # BETTER_AUTH_SECRET 에 붙여넣기

docker compose up -d
docker compose ps         # healthy 가 뜰 때까지 기다림
```

**완료 조건**

- [ ] docker compose ps 에서 postgres 가 healthy
- [ ] psql 또는 docker compose exec postgres psql -U ledger -d ledger -c "\\l" 가 응답함
- [ ] .env 에 실제 값이 들어갔고 저장소에는 올라가지 않음

## 단계 2 · Prisma 스키마
> 기반 테이블 12개와 인덱스 2개

Prisma 7 에서 바뀐 것 세 가지를 먼저 짚는다. 7.10.1 에서 직접 확인함.

| 6 까지 | 7 | 결과 |
|---|---|---|
| `prisma/schema/` 폴더를 자동 인식 | 인식하지 않음 | `prisma.config.ts` 에 `schema` 를 적어야 함 |
| `datasource` 의 `url = env(...)` | 지원 중단 (P1012) | 연결 문자열을 `prisma.config.ts` 로 옮김 |
| CLI 가 `.env` 를 자동 로드 | 하지 않음 | `prisma.config.ts` 에서 직접 읽음 |

**`prisma.config.ts`**

> 저장소 루트. 스키마 폴더와 연결 문자열을 CLI 에 알려주는 유일한 경로임

```ts
// Prisma 7 은 schema 의 datasource 에서 url 을 읽지 않는다. 연결 문자열은 이 파일로 넘긴다.
// 스키마를 여러 파일로 쪼갠 것도 7 에서는 이 파일로 알려줘야 인식된다.
// 7 은 .env 를 자동으로 읽지 않으므로 직접 읽는다. 운영에서는 파일이 없고
// 환경변수로 주입되므로 없을 때는 조용히 넘어간다.
import process from 'node:process'
import { defineConfig, env } from 'prisma/config'

try {
  process.loadEnvFile('.env')
} catch {
  // .env 가 없으면 이미 주입된 환경변수를 쓴다
}

export default defineConfig({
  schema: 'prisma/schema',
  datasource: {
    url: env('DATABASE_URL'),
  },
  migrations: {
    // 스키마를 폴더로 둔 경우 7 은 마이그레이션도 그 폴더 밑에서 찾는다.
    // 적지 않으면 prisma/schema/migrations 를 보고 "마이그레이션 없음" 으로 조용히 넘어간다.
    path: 'prisma/migrations',
    seed: 'node --import tsx prisma/seed.ts',
  },
})
```

**`prisma/schema/schema.prisma`**

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
}
```

`url` 을 여기에 적으면 P1012 로 막힌다. provider 만 남긴다.

**`prisma/schema/core-person.prisma`**

```prisma
model Org {
  id        String  @id @default(uuid()) @db.Uuid
  parentId  String? @map("parent_id") @db.Uuid
  name      String
  sortOrder Int     @default(0) @map("sort_order")

  parent   Org?     @relation("OrgTree", fields: [parentId], references: [id])
  children Org[]    @relation("OrgTree")
  people   Person[]

  @@map("org")
}

model Person {
  id          String       @id @default(uuid()) @db.Uuid
  email       String       @unique
  name        String
  orgId       String?      @map("org_id") @db.Uuid
  status      PersonStatus @default(ACTIVE)
  retainUntil DateTime?    @map("retain_until") @db.Date
  createdAt   DateTime     @default(now()) @map("created_at")
  updatedAt   DateTime     @updatedAt @map("updated_at")

  org       Org?             @relation(fields: [orgId], references: [id])
  assets    Asset[]
  disposals PersonDisposal[]

  @@index([orgId])
  @@index([status])
  @@map("person")
}

enum PersonStatus {
  ACTIVE
  ON_LEAVE
  LEFT
}
```

**`prisma/schema/core-asset.prisma`**

```prisma
model Asset {
  id             String         @id @default(uuid()) @db.Uuid
  assetNo        String         @unique @map("asset_no")
  serial         String?
  name           String
  classId        String?        @map("class_id") @db.Uuid
  attrs          Json           @default("{}")
  opStatus       OpStatus       @default(IN_STOCK) @map("op_status")
  incidentStatus IncidentStatus @default(NONE) @map("incident_status")
  auditUnchecked      Boolean        @default(false) @map("audit_unchecked")
  warrantyUntil  DateTime?      @map("warranty_until") @db.Date
  eolUntil       DateTime?      @map("eol_until") @db.Date
  holderId       String?        @map("holder_id") @db.Uuid
  ciaC           Int            @default(1) @map("cia_c")
  ciaI           Int            @default(1) @map("cia_i")
  ciaA           Int            @default(1) @map("cia_a")
  ciaSource      CiaSource      @default(INHERITED) @map("cia_source")
  inheritedFrom  String?        @map("inherited_from") @db.Uuid
  model          String?
  osProduct      String?        @map("os_product")
  osRelease      String?        @map("os_release")
  osEdition      String?        @map("os_edition")
  version        Int            @default(0)
  createdAt      DateTime       @default(now()) @map("created_at")
  updatedAt      DateTime       @updatedAt @map("updated_at")

  holder      Person?      @relation(fields: [holderId], references: [id])
  events      AssetEvent[]
  attachments Attachment[]

  @@index([opStatus])
  @@index([holderId])
  @@index([osProduct, osRelease, osEdition])
  // 분류별 속성 조회용. attrs 안의 키를 조건으로 거는 질의가 이 인덱스를 씀.
  @@index([attrs(ops: JsonbOps)], type: Gin, map: "asset_attrs_gin")
  @@map("asset")
}

model AssetEvent {
  id         String   @id @default(uuid()) @db.Uuid
  assetId    String   @map("asset_id") @db.Uuid
  type       String
  before     Json?
  after      Json?
  actorId    String?  @map("actor_id")
  occurredAt DateTime @default(now()) @map("occurred_at")
  source     String   @default("ui")

  asset Asset @relation(fields: [assetId], references: [id])

  @@index([assetId, occurredAt])
  @@map("asset_event")
}

enum OpStatus {
  IN_USE
  WIPE_REQUIRED
  IN_STOCK
  REPAIR
  DISPOSED
}

enum IncidentStatus {
  NONE
  SUSPECT_LOST
  INVESTIGATING
  LOST
}

enum CiaSource {
  INHERITED
  MANUAL
}
```

**`prisma/schema/core-auth.prisma`**

```prisma
model LoginLog {
  id          String      @id @default(uuid()) @db.Uuid
  userId      String?     @map("user_id")
  attemptedId String?     @map("attempted_id")
  ip          String
  userAgent   String?     @map("user_agent")
  sessionHash String?     @map("session_hash")
  result      LoginResult
  failReason  String?     @map("fail_reason")
  at          DateTime    @default(now())

  @@index([at])
  @@index([ip, at])
  @@map("login_log")
}

model PermissionChange {
  id         String   @id @default(uuid()) @db.Uuid
  userId     String   @map("user_id")
  changedBy  String   @map("changed_by")
  beforeRole String?  @map("before_role")
  afterRole  String   @map("after_role")
  reason     String?
  at         DateTime @default(now())

  @@index([userId, at])
  @@map("permission_change")
}

model IpAllowlist {
  id        String   @id @default(uuid()) @db.Uuid
  cidr      String
  note      String?
  createdBy String   @map("created_by")
  createdAt DateTime @default(now()) @map("created_at")

  @@map("ip_allowlist")
}

model IpSetting {
  id            Int       @id @default(1)
  enabled       Boolean   @default(false)
  scope         String    @default("SUPERADMIN")
  pendingUntil  DateTime? @map("pending_until")
  confirmedAt   DateTime? @map("confirmed_at")
  noticeMutedAt DateTime? @map("notice_muted_at")
  updatedAt     DateTime  @updatedAt @map("updated_at")

  @@map("ip_setting")
}

enum LoginResult {
  SUCCESS
  FAIL
  BLOCKED
}
```

IpSetting 은 행이 하나뿐인 설정 표라 id 를 1 로 고정함. upsert 로만 쓰고 여러 행이 생기지 않게 함.

**`prisma/schema/core-setting.prisma`**

```prisma
model AppSetting {
  id             Int      @id @default(1)
  companyName    String   @default("회사명")
  logoS3Key      String?  @map("logo_s3_key")
  assetNoFormat  String   @default("{분류}-{YYYY}-{seq:4}") @map("asset_no_format")
  assetNoSeq     Int      @default(0) @map("asset_no_seq")
  notifyChannels Json     @default("{}") @map("notify_channels")
  updatedAt      DateTime @updatedAt @map("updated_at")

  @@map("app_setting")
}
```

행이 하나뿐인 설정 표다. `upsert` 로만 다루고 여러 행이 생기지 않게 한다. `assetNoSeq` 를 올릴 때는 아래 원자적 증가를 쓴다.

```sql
UPDATE app_setting SET asset_no_seq = asset_no_seq + 1 WHERE id = 1 RETURNING asset_no_seq;
```

애플리케이션에서 읽고 더해서 쓰면 동시 등록 두 건이 같은 번호를 받아 유니크 제약에 걸린다.

**`prisma/schema/core-record.prisma`**

```prisma
model Attachment {
  id         String   @id @default(uuid()) @db.Uuid
  assetId    String?  @map("asset_id") @db.Uuid
  contractId String?  @map("contract_id") @db.Uuid
  s3Key      String   @map("s3_key")
  filename   String
  size       Int
  uploadedBy String   @map("uploaded_by")
  at         DateTime @default(now())

  asset Asset? @relation(fields: [assetId], references: [id])

  @@index([assetId])
  @@map("attachment")
}

model NotificationLog {
  id         String    @id @default(uuid()) @db.Uuid
  kind       String
  targetId   String?   @map("target_id")
  channel    String
  sentAt     DateTime? @map("sent_at")
  result     String
  retryCount Int       @default(0) @map("retry_count")
  createdAt  DateTime  @default(now()) @map("created_at")

  @@index([kind, createdAt])
  @@map("notification_log")
}

model PersonDisposal {
  id            String   @id @default(uuid()) @db.Uuid
  personId      String   @map("person_id") @db.Uuid
  retainedUntil DateTime @map("retained_until") @db.Date
  disposedAt    DateTime @map("disposed_at")
  disposedBy    String   @map("disposed_by")
  method        String

  person Person @relation(fields: [personId], references: [id])

  @@map("person_disposal")
}
```

contractId 는 컬럼만 두고 관계를 걸지 않았음. contract 테이블이 페이즈 1 에 생기므로 그때 관계를 추가함.

**`터미널 — 마이그레이션`**

```bash
npx prisma validate      # 폴더 인식과 문법 확인. 모델 12개가 유효해야 함
npx prisma migrate dev --name init
```

데이터베이스 없이 먼저 만들어 두려면 아래로 SQL 만 뽑는다. 접속하지 않으므로 Docker 가 아직 안 떠 있어도 됨. 폴더 이름은 `YYYYMMDDHHMMSS_이름` 꼴이어야 Prisma 가 순서대로 적용함.

```bash
mkdir -p prisma/migrations/20261101000000_init
npx prisma migrate diff --from-empty --to-schema prisma/schema \
  --script -o prisma/migrations/20261101000000_init/migration.sql
printf 'provider = "postgresql"\n' > prisma/migrations/migration_lock.toml
```

`--to-schema-datamodel` 은 7 에서 없어졌음. `--to-schema` 로 씀.

> **폴더 이름을 미래 날짜로 적지 않는다.** 적용 순서는 폴더 이름의 사전순이고, 나중에 `migrate dev` 가 만드는 폴더는 **그 시점 UTC 시각**을 쓴다. 손으로 `20261105…` 을 적어 두면 11월 4일에 생성되는 마이그레이션이 그 앞에 끼어들어, 빈 DB 에 배포할 때 테이블이 없는 상태에서 인덱스를 만들려다 깨진다. 실제로 단계 2 에서 이 일이 일어나 폴더 세 벌을 `20261101…` 로 내렸다. `date -u` 로 확인한 날짜보다 **과거**를 쓴다.

GIN 인덱스는 Prisma 가 `type: Gin` 으로 지원하므로 위 스키마에 적어 둠. **부분 유니크 인덱스만** 문법이 없어 빈 마이그레이션에 직접 적음.

**`터미널 — 인덱스 추가`**

```bash
npx prisma migrate dev --create-only --name asset_indexes
# 생성된 prisma/migrations/*_asset_indexes/migration.sql 을 열어 아래를 적음

# 데이터베이스 없이 할 때는 폴더만 만들고 파일을 직접 씀
mkdir -p prisma/migrations/20261101000100_asset_indexes
```

**`prisma/migrations/*_asset_indexes/migration.sql`**

```
-- 시리얼은 값이 있는 행에서만 유일함.
-- SaaS 계정이나 소모품처럼 시리얼이 없는 자산을 여러 건 등록할 수 있어야 함.
-- 부분 유니크 인덱스는 Prisma 문법으로 선언할 수 없어 여기에 직접 적음.
CREATE UNIQUE INDEX "asset_serial_key"
  ON "asset" ("serial")
  WHERE "serial" IS NOT NULL;
```

**`터미널`**

```bash
npx prisma migrate dev   # 위에서 적은 SQL 을 적용
npx prisma generate
```

> **주의.** `asset_serial_key` 는 스키마에 표현할 수 없다. 단계 2 에서 `migrate dev` 를 한 번 더 돌려 확인했고 **7.10.1 은 이 인덱스를 건드리지 않았다.** 다만 보장된 동작은 아니므로, DROP 을 제안하는 마이그레이션이 생기면 그 문장을 지우고 위 CREATE 문을 다시 붙인다. 지우고 넘기면 시리얼 중복이 조용히 들어온다.

**완료 조건**

- [ ] npx prisma validate 가 오류 없이 통과함
- [ ] docker compose exec postgres psql -U ledger -d ledger -c "\\dt" 에 테이블 12개가 보임
- [ ] \\di 에 asset_serial_key 와 asset_attrs_gin 이 있음
- [ ] 시리얼이 비어 있는 자산을 두 건 넣어도 오류가 나지 않음

## 단계 3 · 코어 골격과 의존 역전
> 규칙은 순수 함수로, 저장소는 인터페이스로

**`폴더 구조`**

```
core/
├─ domain/
│  └─ asset/
│     ├─ types.ts     도메인 타입 — Prisma 타입을 쓰지 않음
│     ├─ repo.ts      저장소 인터페이스와 트랜잭션 경계
│     ├─ rules.ts     순수 함수. 상태 전이 규칙
│     └─ rules.test.ts
├─ infra/
│  ├─ db.ts           PrismaClient 하나만 유지
│  └─ prisma/
│     └─ asset-repo.ts  인터페이스 구현
├─ app/
│  └─ asset/
│     └─ assign.ts    배정 유스케이스. 트랜잭션은 여기서 열림
└─ slots.ts
```

**`core/domain/asset/types.ts`**

```ts
// Prisma 가 만든 타입을 쓰지 않는다. 저장소를 바꿔도 이 파일은 그대로 남는다.

export type OpStatus = 'IN_USE' | 'WIPE_REQUIRED' | 'IN_STOCK' | 'REPAIR' | 'DISPOSED'
export type IncidentStatus = 'NONE' | 'SUSPECT_LOST' | 'INVESTIGATING' | 'LOST'
export type CiaSource = 'INHERITED' | 'MANUAL'

export type Grade = 1 | 2 | 3
export type Cia = { c: Grade; i: Grade; a: Grade }

export type Asset = {
  id: string
  /** 낙관적 잠금용. 저장할 때마다 1 올라간다. */
  version: number
  assetNo: string
  serial: string | null
  name: string
  attrs: Record<string, unknown>
  opStatus: OpStatus
  incidentStatus: IncidentStatus
  auditUnchecked: boolean
  holderId: string | null
  cia: Cia
  ciaSource: CiaSource
}

export type AssetEventInput = {
  assetId: string
  type: string
  before: unknown
  after: unknown
  actorId: string | null
  source: 'ui' | 'csv' | 'api' | 'system'
}
```

**`core/domain/asset/repo.ts`**

```ts
import type { Asset, AssetEventInput } from './types'

export interface AssetRepo {
  findById(id: string): Promise<Asset | null>
  findByAssetNo(assetNo: string): Promise<Asset | null>
  create(asset: Omit<Asset, 'id' | 'version'>): Promise<Asset>
  /** version 이 어긋나면 ConflictError 를 던진다. 뒤에 쓴 쪽이 이기지 않게 한다. */
  save(asset: Asset): Promise<void>
}

export interface AssetEventRepo {
  append(e: AssetEventInput): Promise<void>
}

/**
 * 트랜잭션 경계. run 안에서 받은 저장소만 쓴다.
 * 상태 변경과 이력 기록이 같은 경계에 들어가도록 강제하는 장치다.
 */
export interface UnitOfWork {
  run<T>(
    fn: (repos: { asset: AssetRepo; event: AssetEventRepo }) => Promise<T>,
  ): Promise<T>
}
```

**`core/domain/asset/rules.ts`**

```ts
import type { Asset, Cia } from './types'

const STOCK_CIA: Cia = { c: 1, i: 1, a: 1 }

export function canAssign(asset: Asset): boolean {
  return asset.opStatus === 'IN_STOCK' && asset.incidentStatus === 'NONE'
}

export function assign(asset: Asset, holderId: string, holderCia: Cia): Asset {
  if (!canAssign(asset)) {
    throw new Error(`배정할 수 없는 상태입니다: ${asset.opStatus} / ${asset.incidentStatus}`)
  }
  return {
    ...asset,
    holderId,
    opStatus: 'IN_USE',
    cia: holderCia,
    ciaSource: 'INHERITED',
  }
}

export function acceptReturn(asset: Asset): Asset {
  if (asset.opStatus !== 'IN_USE') {
    throw new Error(`사용 중인 자산만 회수할 수 있습니다: ${asset.opStatus}`)
  }
  // 등급을 낮추지 않는다. 초기화 전까지 기기에 데이터가 남아 있다.
  return { ...asset, opStatus: 'WIPE_REQUIRED' }
}

export function completeWipe(asset: Asset): Asset {
  if (asset.opStatus !== 'WIPE_REQUIRED') {
    throw new Error(`초기화 필요 상태가 아닙니다: ${asset.opStatus}`)
  }
  // 이 시점에 비로소 등급이 떨어진다.
  return {
    ...asset,
    opStatus: 'IN_STOCK',
    holderId: null,
    cia: STOCK_CIA,
    ciaSource: 'INHERITED',
  }
}
```

**`core/domain/asset/rules.test.ts`**

```ts
import { describe, expect, it } from 'vitest'
import { acceptReturn, assign, canAssign, completeWipe } from './rules'
import type { Asset, Cia } from './types'

const base: Asset = {
  id: 'a1', version: 0, assetNo: 'NB-0001', serial: 'SN1', name: 'MacBook Pro 14',
  attrs: {}, opStatus: 'IN_STOCK', incidentStatus: 'NONE', auditUnchecked: false,
  holderId: null, cia: { c: 1, i: 1, a: 1 }, ciaSource: 'INHERITED',
}
const high: Cia = { c: 3, i: 2, a: 3 }

describe('자산 상태 전이', () => {
  it('재고 자산만 배정된다', () => {
    expect(canAssign(base)).toBe(true)
    expect(canAssign({ ...base, opStatus: 'IN_USE' })).toBe(false)
    expect(canAssign({ ...base, incidentStatus: 'LOST' })).toBe(false)
  })

  it('배정하면 사용자의 직무 등급을 물려받는다', () => {
    const r = assign(base, 'p1', high)
    expect(r.opStatus).toBe('IN_USE')
    expect(r.holderId).toBe('p1')
    expect(r.cia).toEqual(high)
    expect(r.ciaSource).toBe('INHERITED')
  })

  it('회수를 접수해도 등급은 유지된다', () => {
    const used = assign(base, 'p1', high)
    const r = acceptReturn(used)
    expect(r.opStatus).toBe('WIPE_REQUIRED')
    expect(r.cia).toEqual(high)
  })

  it('초기화를 완료한 시점에 등급이 하급으로 돌아간다', () => {
    const r = completeWipe(acceptReturn(assign(base, 'p1', high)))
    expect(r.opStatus).toBe('IN_STOCK')
    expect(r.holderId).toBeNull()
    expect(r.cia).toEqual({ c: 1, i: 1, a: 1 })
  })

  it('순서를 건너뛰면 거부한다', () => {
    expect(() => completeWipe(base)).toThrow()
    expect(() => acceptReturn(base)).toThrow()
  })
})
```

이 테스트는 데이터베이스를 쓰지 않음. 저장할 때마다 돌려도 부담이 없고, 설계의 핵심 규칙인 초기화 완료 시점에 등급이 떨어진다를 코드가 지키는지 확인함.

**`core/infra/db.ts`**

```ts
// PrismaClient 는 프로세스 전체에서 하나만 유지한다.
// Prisma 7 은 연결 문자열을 schema 에서 읽지 않으므로 드라이버 어댑터로 넘긴다.
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'

const g = globalThis as unknown as { prisma?: PrismaClient }

function create() {
  const url = process.env.DATABASE_URL
  if (!url) throw new Error('DATABASE_URL 이 없다')

  return new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  })
}

export const prisma = g.prisma ?? create()

if (process.env.NODE_ENV !== 'production') g.prisma = prisma
```

어댑터를 빼고 `new PrismaClient()` 로 두면 7 에서는 접속 자체가 되지 않음. `adapter` 나 `accelerateUrl` 중 하나가 반드시 있어야 함.

**`core/infra/prisma/asset-repo.ts`**

```ts
import type { Prisma } from '@prisma/client'
import type { Asset, Grade } from '@/core/domain/asset/types'
import type { AssetEventRepo, AssetRepo, UnitOfWork } from '@/core/domain/asset/repo'
import { prisma } from '../db'

type Row = Prisma.AssetGetPayload<Record<string, never>>

function toDomain(r: Row): Asset {
  return {
    id: r.id,
    version: r.version,
    assetNo: r.assetNo,
    serial: r.serial,
    name: r.name,
    attrs: (r.attrs ?? {}) as Record<string, unknown>,
    opStatus: r.opStatus,
    incidentStatus: r.incidentStatus,
    auditUnchecked: r.auditUnchecked,
    holderId: r.holderId,
    cia: { c: r.ciaC as Grade, i: r.ciaI as Grade, a: r.ciaA as Grade },
    ciaSource: r.ciaSource,
  }
}

class PrismaAssetRepo implements AssetRepo {
  constructor(private tx: Prisma.TransactionClient) {}

  async findById(id: string) {
    const r = await this.tx.asset.findUnique({ where: { id } })
    return r ? toDomain(r) : null
  }

  async findByAssetNo(assetNo: string) {
    const r = await this.tx.asset.findUnique({ where: { assetNo } })
    return r ? toDomain(r) : null
  }

  async create(a: Omit<Asset, 'id' | 'version'>) {
    const r = await this.tx.asset.create({
      data: {
        assetNo: a.assetNo, serial: a.serial, name: a.name,
        attrs: a.attrs as Prisma.InputJsonValue,
        opStatus: a.opStatus, incidentStatus: a.incidentStatus,
        holderId: a.holderId,
        ciaC: a.cia.c, ciaI: a.cia.i, ciaA: a.cia.a, ciaSource: a.ciaSource,
      },
    })
    return toDomain(r)
  }

  async save(a: Asset) {
    // version 을 조건에 넣어 그 사이 남이 고쳤으면 0건이 갱신된다.
    const n = await this.tx.asset.updateMany({
      where: { id: a.id, version: a.version },
      data: {
        version: { increment: 1 },
        assetNo: a.assetNo, serial: a.serial, name: a.name,
        attrs: a.attrs as Prisma.InputJsonValue,
        opStatus: a.opStatus, incidentStatus: a.incidentStatus,
        auditUnchecked: a.auditUnchecked, holderId: a.holderId,
        ciaC: a.cia.c, ciaI: a.cia.i, ciaA: a.cia.a, ciaSource: a.ciaSource,
      },
    })
    if (n.count === 0) {
      throw new Error('다른 사람이 먼저 수정했습니다. 새로고침 후 다시 시도하십시오.')
    }
  }
}

class PrismaAssetEventRepo implements AssetEventRepo {
  constructor(private tx: Prisma.TransactionClient) {}

  async append(e: Parameters<AssetEventRepo['append']>[0]) {
    await this.tx.assetEvent.create({
      data: {
        assetId: e.assetId, type: e.type,
        before: e.before as Prisma.InputJsonValue,
        after: e.after as Prisma.InputJsonValue,
        actorId: e.actorId, source: e.source,
      },
    })
  }
}

export const unitOfWork: UnitOfWork = {
  run(fn) {
    return prisma.$transaction((tx) =>
      fn({ asset: new PrismaAssetRepo(tx), event: new PrismaAssetEventRepo(tx) }),
    )
  },
}
```

**`core/app/asset/assign.ts`**

```ts
import type { UnitOfWork } from '@/core/domain/asset/repo'
import type { Cia } from '@/core/domain/asset/types'
import { assign } from '@/core/domain/asset/rules'

/**
 * 배정 유스케이스.
 * 상태 변경과 이력 기록이 하나의 트랜잭션 안에서 끝난다.
 * 둘 중 하나라도 실패하면 둘 다 되돌아간다.
 */
export async function assignAsset(
  uow: UnitOfWork,
  input: { assetId: string; holderId: string; holderCia: Cia; actorId: string },
) {
  return uow.run(async ({ asset: repo, event }) => {
    const before = await repo.findById(input.assetId)
    if (!before) throw new Error('자산을 찾을 수 없습니다')

    const after = assign(before, input.holderId, input.holderCia)

    await repo.save(after)
    await event.append({
      assetId: after.id,
      type: 'ASSIGN',
      before,
      after,
      actorId: input.actorId,
      source: 'ui',
    })

    return after
  })
}
```

**`vitest.config.mts`**

```ts
import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

// service 테스트가 DATABASE_URL 을 필요로 한다. 없으면 조용히 넘어간다.
// 확장자가 .mts 인 이유 — .ts 로 두면 CommonJS 로 읽혀 import.meta 를 쓸 수 없다.
try {
  process.loadEnvFile('.env')
} catch {
  // 환경변수로 이미 주입된 경우
}

export default defineConfig({
  test: {
    environment: 'node',
    include: ['{app,core,modules,tests}/**/*.test.{ts,tsx}'],
    exclude: ['**/node_modules/**', '.next/**', 'tests/e2e/**'],
  },
  resolve: {
    alias: { '@': resolve(import.meta.dirname, '.') },
  },
})
```

**완료 조건**

- [ ] npm test 로 rules.test.ts 5건이 통과함
- [ ] core/domain 안의 어떤 파일도 @prisma/client 를 import 하지 않음
- [ ] assignAsset 이 UnitOfWork 를 인자로 받고 내부에서 Prisma 를 부르지 않음

## 단계 4 · 층 규칙 검사
> 규칙을 빌드가 막게 만듦

규칙을 문서에만 적으면 지켜지지 않음. 아래 테스트가 import 그래프를 읽어 어기면 빌드를 실패시킴.

**`tests/arch/layer.test.ts`**

```ts
import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = process.cwd()

const LAYER: Record<string, number> = {
  classification: 0, directory: 0,
  lifecycle: 1, account: 1, cost: 1, expiry: 1, eol: 1,
  loss: 2, 'inventory-audit': 2, integrity: 2, 'ip-guard': 2,
  evidence: 3, 'asset-map': 3, 'pii-flow': 3,
}

function walk(dir: string): string[] {
  if (!existsSync(dir)) return []
  let out: string[] = []
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out = out.concat(walk(p))
    else if (/\.tsx?$/.test(p) && !/\.test\.tsx?$/.test(p)) out.push(p)
  }
  return out
}

// import 와 동적 import 를 함께 잡는다. 완벽한 파서는 아니지만 이 규칙에는 충분하다.
function importsOf(file: string): string[] {
  const src = readFileSync(file, 'utf8')
  const out: string[] = []
  const pat = /(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g
  let m: RegExpExecArray | null
  while ((m = pat.exec(src))) out.push(m[1])
  return out
}

const rel = (f: string) => relative(ROOT, f).replace(/\\/g, '/')
const moduleOf = (f: string) => /^modules\/([^/]+)\//.exec(rel(f))?.[1] ?? null

describe('의존 규칙', () => {
  it('모듈은 자기보다 낮은 층만 참조한다', () => {
    const bad: string[] = []
    for (const f of walk(join(ROOT, 'modules'))) {
      const self = moduleOf(f)
      if (!self || !(self in LAYER)) continue
      for (const spec of importsOf(f)) {
        const dep = /^@\/modules\/([^/]+)/.exec(spec)?.[1]
        if (!dep || dep === self) continue
        if (!(dep in LAYER)) { bad.push(`${rel(f)} → 층이 선언되지 않은 모듈 ${dep}`); continue }
        if (LAYER[dep] >= LAYER[self]) {
          bad.push(`${rel(f)} (층 ${LAYER[self]}) → ${dep} (층 ${LAYER[dep]})`)
        }
      }
    }
    expect(bad).toEqual([])
  })

  it('모듈 간 호출은 reads 만 거친다', () => {
    const bad: string[] = []
    for (const f of walk(join(ROOT, 'modules'))) {
      const self = moduleOf(f)
      for (const spec of importsOf(f)) {
        const m = /^@\/modules\/([^/]+)\/(.+)$/.exec(spec)
        if (!m || m[1] === self) continue
        if (m[2] !== 'reads') bad.push(`${rel(f)} → ${spec} (reads 가 아님)`)
      }
    }
    expect(bad).toEqual([])
  })

  it('core 는 모듈을 import 하지 않는다', () => {
    const bad: string[] = []
    for (const f of walk(join(ROOT, 'core'))) {
      if (f.endsWith('slots.ts')) continue // 등록 지점만 예외
      for (const spec of importsOf(f)) {
        if (spec.startsWith('@/modules')) bad.push(`${rel(f)} → ${spec}`)
      }
    }
    expect(bad).toEqual([])
  })

  it('core/domain 은 외부 라이브러리를 import 하지 않는다', () => {
    const bad: string[] = []
    for (const f of walk(join(ROOT, 'core/domain'))) {
      for (const spec of importsOf(f)) {
        const inside = spec.startsWith('.') || spec.startsWith('@/core/domain')
        if (!inside) bad.push(`${rel(f)} → ${spec}`)
      }
    }
    expect(bad).toEqual([])
  })

  it('화면과 api 는 Prisma 를 직접 쓰지 않는다', () => {
    const bad: string[] = []
    for (const dir of ['app', 'modules']) {
      for (const f of walk(join(ROOT, dir))) {
        if (/\/(service|reads)\.ts$/.test(f)) continue
        for (const spec of importsOf(f)) {
          if (spec === '@prisma/client' || spec.includes('core/infra')) {
            bad.push(`${rel(f)} → ${spec}`)
          }
        }
      }
    }
    expect(bad).toEqual([])
  })
})
```

이 테스트가 실제로 잡는지 확인할 것. 아무 모듈에 금지된 import 를 한 줄 넣고 npm run test:arch 가 실패하는지 본 뒤 되돌림. 통과만 확인하면 테스트가 비어 있어도 모름.

**완료 조건**

- [ ] npm run test:arch 가 5건 통과함
- [ ] 일부러 core/domain 에 import { z } from 'zod' 를 넣으면 실패함
- [ ] 되돌린 뒤 다시 통과함

## 단계 5 · 인증과 기본 계정
> Better Auth · admin@asset-ledger.local / 1234

**`lib/password.ts`**

```ts
// Better Auth 와 시드 스크립트가 같은 함수를 쓴다.
// 기본값도 scrypt 지만, 직접 쥐고 있어야 시드에서 같은 방식으로 넣을 수 있다.
import { randomBytes, scrypt as _scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const scrypt = promisify(_scrypt) as (
  password: string, salt: Buffer, keylen: number,
) => Promise<Buffer>

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const key = await scrypt(password, salt, 64)
  return `${salt.toString('hex')}:${key.toString('hex')}`
}

export async function verifyPassword(
  { hash, password }: { hash: string; password: string },
): Promise<boolean> {
  const [saltHex, keyHex] = hash.split(':')
  if (!saltHex || !keyHex) return false
  const key = await scrypt(password, Buffer.from(saltHex, 'hex'), 64)
  const expected = Buffer.from(keyHex, 'hex')
  return key.length === expected.length && timingSafeEqual(key, expected)
}
```

**`lib/auth.ts`**

```ts
import { betterAuth } from 'better-auth'
import { prismaAdapter } from 'better-auth/adapters/prisma'
import { prisma } from '@/core/infra/db'
import { hashPassword, verifyPassword } from './password'

export const auth = betterAuth({
  database: prismaAdapter(prisma, { provider: 'postgresql' }),
  secret: process.env.BETTER_AUTH_SECRET!,
  baseURL: process.env.BETTER_AUTH_URL!,

  emailAndPassword: {
    enabled: true,
    // 지시값 12자. NIST SP 800-63B Rev.4 는 15자 이상을 권장함.
    minPasswordLength: 12,
    autoSignIn: false,
    password: { hash: hashPassword, verify: verifyPassword },
  },

  user: {
    additionalFields: {
      role: { type: 'string', defaultValue: 'USER', input: false },
      mustChangePassword: { type: 'boolean', defaultValue: false, input: false },
      personId: { type: 'string', required: false, input: false },
    },
  },

  rateLimit: {
    enabled: true,
    window: 10,
    max: 20,
  },
})

export type Session = typeof auth.$Infer.Session
```

> **주의.** 여기서 막히면. additionalFields 와 rateLimit 의 정확한 키 이름은 버전에 따라 다를 수 있음 [불확실]. 타입 오류가 나면 node_modules/better-auth/dist/*.d.ts 에서 BetterAuthOptions 를 열어 실제 키를 확인할 것. 이 파일이 설치된 버전의 정답임.

**`app/api/auth/[...all]/route.ts`**

```ts
import { auth } from '@/lib/auth'
import { toNextJsHandler } from 'better-auth/next-js'

export const { POST, GET } = toNextJsHandler(auth)
```

**`lib/auth-client.ts`**

```ts
'use client'

import { createAuthClient } from 'better-auth/react'

export const authClient = createAuthClient()
export const { signIn, signOut, useSession } = authClient
```

**`터미널 — Better Auth 스키마 생성`**

```bash
npm run auth:generate     # prisma/schema/auth.prisma 에 user·session·account·verification 을 씀
npx prisma format
npx prisma migrate dev --name better_auth
```

CLI 패키지 이름이 `@better-auth/cli` 에서 `auth` 로 바뀜. `@better-auth/cli` 는 1.4.21 에서 멈춰 있어 1.7.x 와 짝이 맞지 않음 — `npx auth@1.7.17 generate` 를 씀.

생성된 `prisma/schema/auth.prisma` 머리에 `generator client` 와 `datasource db` 블록이 함께 붙어 나옴. `schema.prisma` 와 중복되어 validate 가 막히므로 **두 블록을 지운다.** 모델만 남긴다.

생성된 모델 이름과 필드를 한 번 열어볼 것. 다음 시드 스크립트가 그 구조를 전제로 함.

데이터베이스 없이 할 때는 이 단계의 마이그레이션도 SQL 로 뽑아 둔다.

```bash
# auth.prisma 를 뺀 사본을 만들어 그 차이만 뽑는다
mkdir -p prisma/migrations/20261101000200_better_auth
npx prisma migrate diff --from-schema <auth.prisma 없는 사본> --to-schema prisma/schema \
  --script -o prisma/migrations/20261105000200_better_auth/migration.sql
```

**`prisma/seed.ts`**

```ts
// 최초 설치용 계정을 만든다.
// 운영 정책(12자)을 시드에서 우회하기 위해, 길이 제한만 낮춘 별도 인스턴스를 쓴다.
// 해시 함수는 운영과 같은 것을 쓰므로 로그인 검증은 정상 동작한다.
import { betterAuth } from 'better-auth'
import { prismaAdapter } from 'better-auth/adapters/prisma'
import { prisma } from '../core/infra/db'
import { hashPassword, verifyPassword } from '../lib/password'

const ADMIN_EMAIL = 'admin@asset-ledger.local'
const ADMIN_PASSWORD = '1234'

const seedAuth = betterAuth({
  database: prismaAdapter(prisma, { provider: 'postgresql' }),
  secret: process.env.BETTER_AUTH_SECRET!,
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 4,
    password: { hash: hashPassword, verify: verifyPassword },
  },
})

async function main() {
  const existing = await prisma.user.findUnique({ where: { email: ADMIN_EMAIL } })
  if (existing) {
    console.log('기본 계정이 이미 있습니다. 건너뜁니다.')
    return
  }

  await seedAuth.api.signUpEmail({
    body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD, name: 'admin' },
  })

  await prisma.user.update({
    where: { email: ADMIN_EMAIL },
    data: { role: 'SUPERADMIN', mustChangePassword: true },
  })

  console.log('기본 계정 생성 완료')
  console.log(`  ID       ${ADMIN_EMAIL}`)
  console.log(`  비밀번호 ${ADMIN_PASSWORD}`)
  console.log('  최초 로그인 후 비밀번호 변경이 강제됩니다.')
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (e) => {
    console.error(e)
    await prisma.$disconnect()
    process.exit(1)
  })
```

> **주의.** 로그인 ID 가 admin 이 아니라 admin@asset-ledger.local 임. Better Auth 의 기본 로그인은 이메일 형식을 요구함. admin 만으로 들어가려면 username 플러그인을 붙여야 하는데, 1단계에서는 넣지 않음. 계정이 없어 못 들어가는 상황을 막는다는 목적은 이대로 충족됨.
>
> 처음에는 `admin@local` 로 적었으나 **1.7.16 이 점 없는 도메인을 거부함** — `[body.email] Invalid email address` 로 시드가 400 을 받음. 점이 들어간 도메인이어야 하므로 `asset-ledger.local` 을 씀. `.local` 은 외부로 나가지 않는 이름이고 이 계정은 메일을 받지 않음.

**`app/[locale]/login/page.tsx`**

```tsx
'use client'

import { useState } from 'react'
import { signIn } from '@/lib/auth-client'

export default function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    const res = await signIn.email({ email, password })
    setBusy(false)
    if (res.error) {
      setError('아이디 또는 비밀번호가 올바르지 않습니다.')
      return
    }
    // 세션 쿠키가 막 생겼으므로 라우터 캐시를 믿지 않고 통째로 다시 불러온다.
    window.location.assign('/ko')
  }

  return (
    <main className="login">
      <h1>자산 원장</h1>
      <form onSubmit={submit}>
        <label htmlFor="email">아이디</label>
        <input id="email" type="email" value={email} autoComplete="username"
          onChange={(e) => setEmail(e.target.value)} required />

        <label htmlFor="password">비밀번호</label>
        <input id="password" type="password" value={password} autoComplete="current-password"
          onChange={(e) => setPassword(e.target.value)} required />

        {error && <p role="alert">{error}</p>}
        <button type="submit" disabled={busy}>{busy ? '확인 중' : '로그인'}</button>
      </form>
    </main>
  )
}
```

`mustChangePassword` 가 참인 세션은 다음 단계의 `proxy.ts` 가 `/ko/password` 로 보냄. **그 화면을 지금 만들어 두지 않으면 로그인 직후 404 가 됨.**

**`app/[locale]/password/page.tsx`**

```tsx
'use client'

import { useState } from 'react'
import { authClient } from '@/lib/auth-client'

export default function PasswordPage() {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (next !== again) { setError('새 비밀번호가 서로 다릅니다.'); return }
    if (next.length < 12) { setError('비밀번호는 12자 이상이어야 합니다.'); return }
    setBusy(true)
    setError('')
    const res = await authClient.changePassword({
      currentPassword: current,
      newPassword: next,
      revokeOtherSessions: true,
    })
    setBusy(false)
    if (res.error) { setError('현재 비밀번호가 올바르지 않습니다.'); return }
    await fetch('/api/me/password-changed', { method: 'POST' })
    // 클라이언트 라우터 캐시에는 조금 전 /ko 요청이 변경 화면으로 돌려보내진 결과가 남아 있다.
    // router.push 는 그 캐시를 재생해 제자리에 머문다. 인증 상태가 바뀐 직후에는
    // 캐시를 믿지 않고 통째로 다시 불러온다.
    window.location.assign('/ko')
  }

  return (
    <main className="pw">
      <h1>비밀번호 변경</h1>
      <p>최초 로그인입니다. 비밀번호를 바꿔야 다음으로 넘어갑니다.</p>
      <form onSubmit={submit}>
        <label htmlFor="cur">현재 비밀번호</label>
        <input id="cur" type="password" value={current} autoComplete="current-password"
          onChange={(e) => setCurrent(e.target.value)} required />

        <label htmlFor="new">새 비밀번호 (12자 이상)</label>
        <input id="new" type="password" value={next} autoComplete="new-password"
          onChange={(e) => setNext(e.target.value)} required />

        <label htmlFor="again">새 비밀번호 확인</label>
        <input id="again" type="password" value={again} autoComplete="new-password"
          onChange={(e) => setAgain(e.target.value)} required />

        {error && <p role="alert">{error}</p>}
        <button type="submit" disabled={busy}>{busy ? '변경 중' : '변경'}</button>
      </form>
    </main>
  )
}
```

비밀번호를 바꾼 뒤 `mustChangePassword` 를 내리는 일은 Better Auth 가 대신해 주지 않으므로 작은 경로를 하나 둔다. 절대 규칙 1 에 따라 api 는 Prisma 를 직접 부르지 못하므로 세 겹으로 나눈다. 단계 4 의 층 검사가 이걸 잡아냄.

**`core/domain/account/repo.ts`**

```ts
// 계정 저장소 인터페이스. 구현은 core/infra 에 둔다.
export type AccountRepo = {
  /** 강제 변경 표시를 내린다. */
  clearMustChangePassword(userId: string): Promise<void>
}
```

**`core/infra/prisma/account-repo.ts`**

```ts
import type { AccountRepo } from '@/core/domain/account/repo'
import { prisma } from '@/core/infra/db'

export const accountRepo: AccountRepo = {
  async clearMustChangePassword(userId) {
    await prisma.user.update({
      where: { id: userId },
      data: { mustChangePassword: false },
    })
  },
}
```

**`core/app/account/password.ts`**

```ts
import { accountRepo } from '@/core/infra/prisma/account-repo'

/**
 * 비밀번호를 바꾼 직후 강제 변경 표시를 내린다.
 * api 는 Prisma 를 직접 부르지 않으므로 이 함수를 거친다.
 */
export async function markPasswordChanged(userId: string) {
  await accountRepo.clearMustChangePassword(userId)
}
```

**`app/api/me/password-changed/route.ts`**

```ts
import { headers } from 'next/headers'
import { markPasswordChanged } from '@/core/app/account/password'
import { auth } from '@/lib/auth'

export async function POST() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) return new Response(null, { status: 401 })

  await markPasswordChanged(session.user.id)
  return new Response(null, { status: 204 })
}
```

**`터미널`**

```bash
npm run db:seed
npm run dev
# http://localhost:3000/ko/login 에서 admin@asset-ledger.local / 1234 로 로그인
```

**완료 조건**

- [ ] npm run db:seed 가 기본 계정 생성 완료를 출력함
- [ ] 두 번 실행하면 건너뛴다고 출력함
- [ ] 로그인 화면에서 admin@asset-ledger.local / 1234 로 들어가짐
- [ ] 로그인하면 비밀번호 변경 화면이 뜨고, 바꾸면 /ko 로 넘어감
- [ ] user 테이블에 role = SUPERADMIN, mustChangePassword = true 가 보임
- [ ] 틀린 비밀번호로 20회 넘게 시도하면 속도 제한에 걸림

## 단계 6 · proxy 와 IP 검사
> middleware 가 아니라 proxy

> **주의.** Next.js 16 에서 middleware.ts 가 proxy.ts 로 바뀌었음. 파일명과 함수명이 모두 proxy 임. 대신 Edge 가 아닌 Node 런타임에서 돌기 때문에 Prisma 를 쓸 수 있음 — IP 목록을 DB 에서 읽는 이 설계에 맞음.

**`core/domain/ip/cidr.ts`**

```ts
// 순수 함수. DB 도 프레임워크도 모른다. IPv4 만 다룬다.

export function toInt(ip: string): number | null {
  const parts = ip.split('.')
  if (parts.length !== 4) return null
  let n = 0
  for (const s of parts) {
    const v = Number(s)
    if (!Number.isInteger(v) || v < 0 || v > 255) return null
    n = (n << 8) | v
  }
  return n >>> 0
}

export function inCidr(ip: string, cidr: string): boolean {
  const [base, bitsRaw] = cidr.split('/')
  const bits = bitsRaw === undefined ? 32 : Number(bitsRaw)
  if (!Number.isInteger(bits) || bits < 0 || bits > 32) return false
  const a = toInt(ip)
  const b = toInt(base)
  if (a === null || b === null) return false
  if (bits === 0) return true
  const mask = (0xffffffff << (32 - bits)) >>> 0
  return (a & mask) === (b & mask)
}

export function isAllowed(ip: string | null, cidrs: string[]): boolean {
  if (!ip) return false
  return cidrs.some((c) => inCidr(ip, c))
}
```

**`core/domain/ip/cidr.test.ts`**

```ts
import { describe, expect, it } from 'vitest'
import { inCidr, isAllowed } from './cidr'

describe('CIDR 판정', () => {
  it('단일 주소', () => {
    expect(inCidr('203.0.113.45', '203.0.113.45')).toBe(true)
    expect(inCidr('203.0.113.46', '203.0.113.45')).toBe(false)
  })

  it('대역', () => {
    expect(inCidr('203.0.113.45', '203.0.113.0/24')).toBe(true)
    expect(inCidr('203.0.114.45', '203.0.113.0/24')).toBe(false)
  })

  it('잘못된 입력은 거부한다', () => {
    expect(inCidr('999.0.0.1', '0.0.0.0/0')).toBe(false)
    expect(inCidr('203.0.113.45', '203.0.113.0/99')).toBe(false)
    expect(isAllowed(null, ['0.0.0.0/0'])).toBe(false)
  })

  it('목록 중 하나라도 맞으면 통과', () => {
    expect(isAllowed('10.0.0.5', ['203.0.113.0/24', '10.0.0.0/8'])).toBe(true)
  })
})
```

**`core/infra/ip-setting.ts`**

```ts
import { prisma } from './db'

export type Guard = { enabled: boolean; scope: string; cidrs: string[] }

let cache: { at: number; value: Guard } | null = null
const TTL_MS = 30_000

export function invalidateIpCache() {
  cache = null
}

export async function loadGuard(): Promise<Guard> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.value

  const [setting, list] = await Promise.all([
    prisma.ipSetting.findUnique({ where: { id: 1 } }),
    prisma.ipAllowlist.findMany({ select: { cidr: true } }),
  ])

  let enabled = setting?.enabled ?? false

  // 15분 안에 확인하지 않았으면 자동으로 원복한다.
  // 잘못 설정해 스스로 잠긴 경우를 여기서 푼다.
  if (
    enabled &&
    setting?.pendingUntil &&
    !setting.confirmedAt &&
    setting.pendingUntil < new Date()
  ) {
    await prisma.ipSetting.update({
      where: { id: 1 },
      data: { enabled: false, pendingUntil: null },
    })
    enabled = false
  }

  const value: Guard = {
    enabled,
    scope: setting?.scope ?? 'SUPERADMIN',
    cidrs: list.map((x) => x.cidr),
  }
  cache = { at: Date.now(), value }
  return value
}
```

**`proxy.ts`**

```ts
// Next.js 16 — 이 파일이 과거의 middleware.ts 다. 함수 이름도 proxy 여야 한다.
// 런타임은 nodejs 로 고정이며 바꿀 수 없다. 덕분에 Prisma 를 쓸 수 있다.
import { NextResponse, type NextRequest } from 'next/server'
import { auth } from '@/lib/auth'
import { isAllowed } from '@/core/domain/ip/cidr'
import { loadGuard } from '@/core/infra/ip-setting'

const PUBLIC = [/^\/api\/auth\//, /^\/[a-z]{2}\/login$/]

// 강제 변경 중에도 지나갈 수 있어야 하는 경로.
// 플래그를 내리는 api 를 여기서 막으면 변경을 마쳐도 계속 변경 화면으로 끌려온다.
const PASSWORD_FLOW = [/\/password$/, /^\/api\/me\/password-changed$/]

/**
 * 출처 IP.
 * nginx 가 proxy_set_header X-Real-IP $remote_addr 로 덮어쓴 값만 읽는다.
 * X-Forwarded-For 는 클라이언트가 위조할 수 있으므로 읽지 않는다.
 */
function clientIp(req: NextRequest): string | null {
  return req.headers.get('x-real-ip')
}

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl

  // 1 · IP 검사 — 인증보다 앞에 둔다. 막히면 로그인 화면조차 보이지 않는다.
  const guard = await loadGuard()
  if (guard.enabled && !isAllowed(clientIp(req), guard.cidrs)) {
    return new NextResponse('접속이 허용되지 않은 네트워크입니다.', {
      status: 403,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    })
  }

  if (PUBLIC.some((p) => p.test(pathname))) return NextResponse.next()

  // 2 · 세션
  const session = await auth.api.getSession({ headers: req.headers })
  if (!session) {
    return NextResponse.redirect(new URL('/ko/login', req.url))
  }

  // 3 · 비밀번호 강제 변경
  const mustChange = (session.user as { mustChangePassword?: boolean }).mustChangePassword
  if (mustChange && !PASSWORD_FLOW.some((p) => p.test(pathname))) {
    return NextResponse.redirect(new URL('/ko/password', req.url))
  }

  return NextResponse.next()
}

export const config = {
  // _next 전체를 뺀다. static·image 만 빼면 dev 의 /_next/hmr 웹소켓까지 이 함수를 타고,
  // 업그레이드 요청에 리다이렉트가 돌아가 핸드셰이크가 깨진다.
  matcher: ['/((?!_next/|favicon.ico|.*\\.).*)'],
}
```

**`nginx — 운영에서 붙일 때 (1단계에서는 아직 안 씀)`**

```nginx
location / {
  proxy_pass http://app:3000;
  proxy_set_header Host              $host;
  proxy_set_header X-Real-IP         $remote_addr;   # 클라이언트가 보낸 값을 덮어씀
  proxy_set_header X-Forwarded-For   "";             # 비워서 넘김
  proxy_set_header X-Forwarded-Proto $scheme;
}
```

개발 중에는 nginx 가 없어 x-real-ip 가 비어 있음. IpSetting.enabled 기본값이 false 이므로 검사를 건너뛰고, 로컬에서 켜면 스스로 잠김. 로컬 시험은 15분 유예가 자동 원복하는지 확인하는 용도로만 쓸 것.

**완료 조건**

- [ ] npm test 에 CIDR 테스트 4건이 추가로 통과함
- [ ] 로그인하지 않고 /ko 에 가면 로그인 화면으로 보내짐
- [ ] 로그인 후에도 mustChangePassword 가 참이면 /ko/password 로 보내짐
- [ ] ip_setting 의 enabled 를 참으로 바꾸고 목록을 비우면 403 이 뜸
- [ ] pending_until 을 과거로 두면 다음 요청에서 자동으로 꺼짐

## 단계 7 · 레이아웃과 slots
> 모듈이 없어도 화면이 뜸

**`core/slots.ts`**

```ts
// 코어가 모듈을 아는 유일한 지점. 다른 core 파일은 modules 를 import 하지 않는다.
import { slots } from '@/modules'

export type Slot = {
  id: string
  layer: 0 | 1 | 2 | 3
  nav?: { label: string; href: string; order: number }
}

export function navItems() {
  return slots
    .filter((s): s is Slot & { nav: NonNullable<Slot['nav']> } => Boolean(s.nav))
    .map((s) => s.nav)
    .sort((a, b) => a.order - b.order)
}

export function layerOf(id: string): number | null {
  return slots.find((s) => s.id === id)?.layer ?? null
}
```

**`modules/index.ts`**

```ts
import type { Slot } from '@/core/slots'

// 모듈을 추가할 때 여기에 한 줄씩 넣는다. 지울 때도 여기서 한 줄을 뺀다.
export const slots: Slot[] = []
```

**`app/[locale]/layout.tsx`**

```tsx
import { navItems } from '@/core/slots'

// <html> 과 <body> 는 app/layout.tsx 에만 있다. 여기서 또 렌더하면 중첩된다.
export default async function LocaleLayout(props: LayoutProps<'/[locale]'>) {
  const { locale } = await props.params
  const items = navItems()

  return (
    <div className="shell">
      <aside>
        <div className="brand">자산 원장</div>
        <nav>
          {items.length === 0 ? (
            <p className="empty">아직 등록된 모듈이 없습니다</p>
          ) : (
            items.map((i) => (
              <a key={i.href} href={`/${locale}${i.href}`}>{i.label}</a>
            ))
          )}
        </nav>
      </aside>
      <main>{props.children}</main>
    </div>
  )
}
```

LayoutProps 는 npx next typegen 이 만들어 주는 전역 타입임. Next.js 16 에서 params 는 반드시 await 해야 함.

**`app/globals.css — 디자인 토큰만`**

`docs/design-system.md` 의 토큰을 그대로 옮긴다. 두 곳의 값이 다르면 안 된다.

```css
:root {
  --paper: #f3eadb;  --surface: #fffcf6;  --sunk: #ebe0cd;
  --ink: #1a2238;    --ink2: #53504b;     --ink3: #857c70;
  --line: #dccbb5;   --line2: #c5b29a;
  --coral: #b03e3c;  --coralF: #f4dad7;
  --gold:  #8a650a;  --goldF:  #f8e6b8;
  --green: #1f6b5f;  --greenF: #cfe6e1;
  --navy:  #2f3a52;  --navyF:  #dee2eb;
  --u0: #a8c8e8; --u1: #5b8dc8; --u2: #d99a3c; --u3: #c0564a; --u4: #8e2a1e;
  --font: Pretendard, -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif;
  --mono: "SF Mono", ui-monospace, "Cascadia Mono", Consolas, monospace;
}

@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --paper: #13151b; --surface: #1b1e26; --sunk: #23262f;
    --ink: #efe6d6;   --ink2: #bcb2a2;    --ink3: #8a8275;
    --line: #343843;  --line2: #4a4f5c;
    --coral: #e8817b; --coralF: #3b2322;
    --gold:  #dfb155; --goldF:  #362b15;
    --green: #5fc0b0; --greenF: #15302c;
    --navy:  #9cabcc; --navyF:  #242939;
    --u0: #5a7fa8; --u1: #7aa6d8; --u2: #e0ad5e; --u3: #d4776a; --u4: #b04a3c;
    color-scheme: dark;
  }
}

* { box-sizing: border-box; }

body {
  margin: 0;
  background: var(--paper);
  color: var(--ink);
  font-family: var(--font);
  font-size: 14px;
  line-height: 1.6;
}

.shell { display: grid; grid-template-columns: 220px minmax(0, 1fr); min-height: 100vh; }
aside { border-right: 1px solid var(--line); padding: 20px 16px; }
.brand { font-weight: 650; margin-bottom: 20px; }
aside nav a { display: block; padding: 6px 0; color: var(--ink2); text-decoration: none; }
aside nav a:hover { color: var(--green); }
.empty { font-size: 12.5px; color: var(--ink3); }
main { padding: 24px 28px; min-width: 0; }

@media (max-width: 720px) {
  .shell { grid-template-columns: 1fr; }
  aside { border-right: 0; border-bottom: 1px solid var(--line); }
}
```

**`app/[locale]/page.tsx`**

```tsx
export default async function Home(props: PageProps<'/[locale]'>) {
  await props.params
  return (
    <>
      <h1>자산 원장</h1>
      <p>골격이 올라갔습니다. 다음은 페이즈 0 모듈입니다.</p>
    </>
  )
}
```

**`터미널`**

```bash
npx next typegen
npm run dev
```

**완료 조건**

- [ ] /ko 에 사이드바와 본문이 보임
- [ ] 사이드바에 "아직 등록된 모듈이 없습니다" 가 뜸
- [ ] npm run test:arch 가 여전히 통과함 — core/slots.ts 만 예외로 모듈을 참조함
- [ ] 폰 너비에서 가로 스크롤이 생기지 않음

## 완료 조건 전체
> 여기까지 되면 1단계 끝

| 단계 | 확인 |
|---|---|
| 0 | npx prisma --version 이 7.10.1 |
| 1 | docker compose ps 에서 postgres 가 healthy |
| 2 | 테이블 12개와 인덱스 asset_serial_key · asset_attrs_gin |
| 3 | npm test 로 상태 전이 5건 통과 |
| 4 | npm run test:arch 5건 통과 · 일부러 어기면 실패 |
| 5 | 테이블 16개 (코어 12 + Better Auth 4) · admin@asset-ledger.local / 1234 로 로그인됨 |
| 6 | 비로그인 접근이 로그인 화면으로 보내짐 · CIDR 테스트 통과 |
| 7 | /ko 에 사이드바가 보이고 폰에서 가로 스크롤 없음 |

> **주의.** 다음 단계로 넘어가기 전에 커밋할 것. 단계별로 커밋해 두면 어느 지점에서 깨졌는지 바로 찾을 수 있음. AI 코딩에서는 특히 중요함 — 한 번에 여러 파일이 바뀌므로 되돌릴 지점이 없으면 통째로 다시 해야 함.
