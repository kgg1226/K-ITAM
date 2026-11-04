# 구현 2단계 — 분류 모듈 (모듈 본보기)

> 로드맵 단계 2. **모듈 14개 중 첫 번째를 만들고, 나머지 13개가 베낄 틀을 고정한다.**
> 이 문서의 코드 블록은 그대로 저장소에 넣는 것이다. 요약해 옮기면 빠진 줄이 생긴다.

## 이 단계에서 정해지는 것

| 정하는 것 | 이 문서의 위치 |
|---|---|
| 모듈 8파일에 각각 무엇을 쓰는가 | 단계 3~7 |
| 모듈 안의 순수 규칙은 어디에 두는가 | 단계 2 · `rules.ts` |
| service 가 인가·트랜잭션을 어떻게 쓰는가 | 단계 5 |
| 다른 모듈에 무엇을 공개하는가 | 단계 6 · `reads.ts` |
| 라우트와 화면을 어떻게 잇는가 | 단계 8 |
| service 테스트는 DB 를 어떻게 쓰는가 | 단계 9 |
| 나머지 13개를 복제하는 순서 | 마지막 절 |

## 왜 classification 이 첫 모듈인가

층 0 이라 다른 모듈을 참조하지 않는다. 그리고 **`attr_def` 가 등록 화면·목록 열·내보내기 칼럼·검증 네 곳을 한꺼번에 만든다** — 층 1 의 lifecycle 이 이걸 읽어야 돌아간다. 거꾸로 만들면 lifecycle 을 두 번 쓴다.

---

## 단계 1 · 모듈 밖 공통 조각

모듈이 쓰는 것인데 아직 없는 것들이다. `docs/rulebook/03-service.md` 가 이름과 위치를 이미 정해 놓았다.

**`core/domain/errors.ts`**

```ts
// service 가 던지고 api 가 상태 코드로 옮긴다.
// core/domain 이므로 외부 라이브러리를 쓰지 않는다.

/** 없음. 권한 없음과 같은 응답으로 내보낸다. */
export class NotFound extends Error {
  constructor(id?: string) {
    super(id ? `없음: ${id}` : '없음')
    this.name = 'NotFound'
  }
}

/** 권한 없음. 404 로 내보낸다 — 존재 여부를 드러내지 않는다. */
export class Forbidden extends Error {
  constructor() {
    super('권한 없음')
    this.name = 'Forbidden'
  }
}

/** 상태 전이 불가·참조 남음. 409 로 내보낸다. */
export class Conflict extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'Conflict'
  }
}
```

**`core/domain/auth/ctx.ts`**

```ts
export type Role = 'USER' | 'ADMIN' | 'SUPERADMIN'

export type Ctx = {
  userId: string
  role: Role
  /** 임직원 레코드와 연결된 계정만 값이 있다. 자기 자산 판정에 쓴다. */
  personId: string | null
}
```

**`core/domain/auth/policy.ts`**

```ts
import type { Ctx } from './ctx'

// 역할 기준은 docs/design/07-permissions.md 의 표다. 여기서만 읽는다.

export function isAdmin(ctx: Ctx): boolean {
  return ctx.role === 'ADMIN' || ctx.role === 'SUPERADMIN'
}

/** 분류·속성 정의 변경. USER 는 불가, ADMIN 이상만 가능. */
export function canManageClassification(ctx: Ctx): boolean {
  return isAdmin(ctx)
}

/** 분류·속성 조회는 전사 공개다. 자산 등록 화면이 이걸 읽어야 한다. */
export function canReadClassification(_ctx: Ctx): boolean {
  return true
}
```

**`core/auth/require-ctx.ts`**

```ts
// 세션에서 Ctx 를 만든다. core/domain 밖이므로 라이브러리를 쓸 수 있다.
import { headers } from 'next/headers'
import { auth } from '@/lib/auth'
import type { Ctx, Role } from '@/core/domain/auth/ctx'
import { Forbidden } from '@/core/domain/errors'

export async function requireCtx(): Promise<Ctx> {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) throw new Forbidden()

  const u = session.user as { id: string; role?: string; personId?: string | null }
  return {
    userId: u.id,
    role: (u.role ?? 'USER') as Role,
    personId: u.personId ?? null,
  }
}
```

**`core/http/respond.ts`**

```ts
// api 가 에러를 상태 코드로 옮기는 유일한 지점.
// docs/rulebook/03-service.md 의 표를 그대로 구현한다.
import { ZodError } from 'zod'
import { Conflict, Forbidden, NotFound } from '@/core/domain/errors'

export function toResponse(e: unknown): Response {
  // 없음과 권한 없음을 구분해 내보내지 않는다. 존재 여부가 드러난다.
  if (e instanceof NotFound || e instanceof Forbidden) {
    return Response.json({ message: '찾을 수 없습니다.' }, { status: 404 })
  }
  if (e instanceof ZodError) {
    return Response.json({ message: '입력이 올바르지 않습니다.' }, { status: 400 })
  }
  if (e instanceof Conflict) {
    return Response.json({ message: e.message }, { status: 409 })
  }
  return Response.json({ message: '처리 중 문제가 생겼습니다.' }, { status: 500 })
}

/** api 핸들러를 감싼다. 핸들러마다 try/catch 를 반복하지 않는다. */
export function handler<T extends unknown[]>(
  fn: (...args: T) => Promise<Response>,
): (...args: T) => Promise<Response> {
  return async (...args: T) => {
    try {
      return await fn(...args)
    } catch (e) {
      return toResponse(e)
    }
  }
}
```

---

## 단계 2 · 스키마

전용 테이블은 모듈 이름과 같은 파일에 둔다 — `docs/rulebook/01-structure.md`.

**`prisma/schema/classification.prisma`**

```prisma
/// 대/중/소 3단계 트리. docs/design/02-data-model.md 의 classification.
model Classification {
  id        String           @id @default(uuid()) @db.Uuid
  parentId  String?          @map("parent_id") @db.Uuid
  parent    Classification?  @relation("class_tree", fields: [parentId], references: [id], onDelete: Restrict)
  children  Classification[] @relation("class_tree")
  /// 1 대 / 2 중 / 3 소
  level     Int
  name      String
  /// 자산번호 양식의 {분류} 자리. 영문 대문자 2~4자
  code      String
  /// 같은 부모 안에서의 표시 순서
  order     Int              @default(0)
  version   Int              @default(0)
  createdAt DateTime         @default(now()) @map("created_at")
  updatedAt DateTime         @updatedAt @map("updated_at")

  attrDefs  AttrDef[]
  assets    Asset[]

  /// 자산번호에 들어가므로 트리 전체에서 유일해야 한다.
  @@unique([code])
  @@index([parentId])
  @@map("classification")
}

/// 분류별 속성 정의. 등록 화면·목록 열·내보내기 칼럼·검증을 한꺼번에 만든다.
model AttrDef {
  id       String         @id @default(uuid()) @db.Uuid
  classId  String         @map("class_id") @db.Uuid
  class    Classification @relation(fields: [classId], references: [id], onDelete: Restrict)
  /// asset.attrs 의 키
  key      String
  label    String
  /// text / number / select / date / boolean 다섯 개뿐
  type     String
  required Boolean        @default(false)
  /// select 일 때만. ["값1","값2"]
  options  Json?
  order    Int            @default(0)
  version  Int            @default(0)

  @@unique([classId, key])
  @@index([classId])
  @@map("attr_def")
}
```

`asset.classId` 는 단계 1 에서 칸만 두고 관계를 걸지 않았다. 이제 상대 테이블이 생겼으므로 관계를 추가한다.

**`prisma/schema/core-asset.prisma` — Asset 모델에 두 줄 추가**

```prisma
  // classId 칸 아래에 관계를 추가한다. 분류를 쓰는 자산이 있으면 삭제를 DB 가 막는다.
  class          Classification? @relation(fields: [classId], references: [id], onDelete: Restrict)
```

> `onDelete: Restrict` 를 명시한다. 선택 관계의 기본값은 `SetNull` 이라 분류를 지우면 자산의 분류가 조용히 비워진다. `Cascade` 는 룰북이 금지한다.

**`터미널`**

```bash
npx prisma validate
npx prisma migrate dev --name classification
npx prisma generate
```

---

## 단계 3 · dto

서버가 화면으로 보내는 값은 여기 적은 필드만 포함한다 — 절대 규칙 2.

**`modules/classification/dto.ts`**

```ts
export type AttrType = 'text' | 'number' | 'select' | 'date' | 'boolean'

export type AttrDefDto = {
  id: string
  classId: string
  key: string
  label: string
  type: AttrType
  required: boolean
  options: string[] | null
  order: number
  /** 상위 분류에서 물려받은 것인지. 화면에서 수정 버튼을 가리는 데 쓴다. */
  inherited: boolean
}

export type ClassDto = {
  id: string
  parentId: string | null
  level: 1 | 2 | 3
  name: string
  code: string
  order: number
}

/** 트리 한 노드. children 이 비면 말단이다. */
export type ClassNodeDto = ClassDto & { children: ClassNodeDto[] }

/** 다른 모듈이 쓰는 경로 표시용. 대 > 중 > 소 */
export type ClassPathDto = { id: string; names: string[]; codes: string[] }
```

---

## 단계 4 · rules — 순수 함수

**모듈 안의 순수 규칙은 `rules.ts` 에 두고 테스트를 옆에 둔다.** 8파일 목록에 없지만 추가해도 된다 — 빠뜨리면 안 되는 것이 여덟 개라는 뜻이고, 더 두는 것을 막는 규칙은 없다. service 에 섞으면 DB 없이 테스트할 수 없다.

**`modules/classification/rules.ts`**

```ts
// 순수 함수만 둔다. Prisma·zod·next 를 import 하지 않는다.
import type { AttrDefDto, AttrType } from './dto'

export const ATTR_TYPES: AttrType[] = ['text', 'number', 'select', 'date', 'boolean']

const CODE = /^[A-Z]{2,4}$/
const KEY = /^[a-z][a-z0-9_]{0,29}$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

/**
 * 실제로 존재하는 날짜인지 본다.
 * Date.parse 만으로는 안 된다 — '2026-02-31' 을 3월 3일로 굴려서 통과시킨다.
 */
function isRealDate(value: string): boolean {
  if (!DATE.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

export function isValidCode(code: string): boolean {
  return CODE.test(code)
}

/** asset.attrs 의 키. 영소문자로 시작하는 snake_case 30자 이내. */
export function isValidKey(key: string): boolean {
  return KEY.test(key)
}

/** 부모의 level 로 자식의 level 을 정한다. 3단계를 넘지 못한다. */
export function childLevel(parentLevel: number | null): 1 | 2 | 3 {
  if (parentLevel === null) return 1
  if (parentLevel === 1) return 2
  if (parentLevel === 2) return 3
  throw new Error('분류는 3단계까지만 만든다')
}

/**
 * 상속 병합. 위에서 아래 순서로 받은 정의를 합친다.
 * 같은 key 가 상위와 하위에 있으면 하위가 이긴다 — docs/design/02-data-model.md.
 */
export function mergeAttrDefs(chainTopDown: AttrDefDto[][], leafClassId: string): AttrDefDto[] {
  const byKey = new Map<string, AttrDefDto>()
  for (const defs of chainTopDown) {
    for (const d of defs) {
      byKey.set(d.key, { ...d, inherited: d.classId !== leafClassId })
    }
  }
  return [...byKey.values()].sort((a, b) => a.order - b.order || a.key.localeCompare(b.key))
}

/**
 * 값 검증. jsonb 는 DB 가 타입을 보지 않으므로 여기서 본다.
 * 정의에 없는 키는 고아 키이므로 오류로 보지 않고 그대로 둔다 — 분류를 되돌리면 살아나야 한다.
 */
export function validateAttrValues(
  defs: AttrDefDto[],
  attrs: Record<string, unknown>,
): string[] {
  const errors: string[] = []
  for (const d of defs) {
    const v = attrs[d.key]
    const empty = v === undefined || v === null || v === ''
    if (empty) {
      if (d.required) errors.push(`${d.label} 을(를) 입력해야 합니다.`)
      continue
    }
    switch (d.type) {
      case 'text':
        if (typeof v !== 'string') errors.push(`${d.label} 은(는) 글자여야 합니다.`)
        else if (v.length > 500) errors.push(`${d.label} 은(는) 500자를 넘을 수 없습니다.`)
        break
      case 'number':
        if (typeof v !== 'number' || Number.isNaN(v)) errors.push(`${d.label} 은(는) 숫자여야 합니다.`)
        break
      case 'select':
        if (typeof v !== 'string' || !(d.options ?? []).includes(v)) {
          errors.push(`${d.label} 은(는) 목록에 있는 값이어야 합니다.`)
        }
        break
      case 'date':
        if (typeof v !== 'string' || !isRealDate(v)) {
          errors.push(`${d.label} 은(는) YYYY-MM-DD 형식의 실제 날짜여야 합니다.`)
        }
        break
      case 'boolean':
        if (typeof v !== 'boolean') errors.push(`${d.label} 은(는) 예/아니오여야 합니다.`)
        break
    }
  }
  return errors
}
```

**`modules/classification/rules.test.ts`**

```ts
import { describe, expect, it } from 'vitest'
import { childLevel, isValidCode, isValidKey, mergeAttrDefs, validateAttrValues } from './rules'
import type { AttrDefDto } from './dto'

const def = (o: Partial<AttrDefDto>): AttrDefDto => ({
  id: 'd', classId: 'c', key: 'k', label: '라벨', type: 'text',
  required: false, options: null, order: 0, inherited: false, ...o,
})

describe('코드와 키', () => {
  it('코드는 영문 대문자 2~4자다', () => {
    expect(isValidCode('NB')).toBe(true)
    expect(isValidCode('MOBI')).toBe(true)
    expect(isValidCode('N')).toBe(false)
    expect(isValidCode('NOTEB')).toBe(false)
    expect(isValidCode('nb')).toBe(false)
  })

  it('키는 영소문자로 시작하는 snake_case 다', () => {
    expect(isValidKey('cpu_core')).toBe(true)
    expect(isValidKey('Cpu')).toBe(false)
    expect(isValidKey('1cpu')).toBe(false)
  })
})

describe('단계', () => {
  it('부모가 없으면 대분류다', () => {
    expect(childLevel(null)).toBe(1)
  })

  it('3단계를 넘기지 못한다', () => {
    expect(childLevel(1)).toBe(2)
    expect(childLevel(2)).toBe(3)
    expect(() => childLevel(3)).toThrow()
  })
})

describe('속성 상속', () => {
  it('같은 키는 하위가 이긴다', () => {
    const merged = mergeAttrDefs(
      [[def({ classId: 'mid', key: 'ram', label: '상위 램' })],
       [def({ classId: 'leaf', key: 'ram', label: '하위 램' })]],
      'leaf',
    )
    expect(merged).toHaveLength(1)
    expect(merged[0].label).toBe('하위 램')
    expect(merged[0].inherited).toBe(false)
  })

  it('상위에서 온 정의는 inherited 로 표시된다', () => {
    const merged = mergeAttrDefs(
      [[def({ classId: 'mid', key: 'ram' })], [def({ classId: 'leaf', key: 'ssd' })]],
      'leaf',
    )
    expect(merged.find((d) => d.key === 'ram')!.inherited).toBe(true)
    expect(merged.find((d) => d.key === 'ssd')!.inherited).toBe(false)
  })
})

describe('값 검증', () => {
  it('필수 값이 비면 오류다', () => {
    expect(validateAttrValues([def({ required: true })], {})).toHaveLength(1)
  })

  it('select 는 목록 밖의 값을 거부한다', () => {
    const d = def({ type: 'select', options: ['A', 'B'] })
    expect(validateAttrValues([d], { k: 'A' })).toHaveLength(0)
    expect(validateAttrValues([d], { k: 'C' })).toHaveLength(1)
  })

  it('date 는 형식과 유효 날짜를 본다', () => {
    const d = def({ type: 'date' })
    expect(validateAttrValues([d], { k: '2026-01-31' })).toHaveLength(0)
    expect(validateAttrValues([d], { k: '2026-1-31' })).toHaveLength(1)
    expect(validateAttrValues([d], { k: '2026-02-31' })).toHaveLength(1)
  })

  it('정의에 없는 고아 키는 오류로 보지 않는다', () => {
    expect(validateAttrValues([def({ key: 'ram' })], { ram: 'x', 지워진키: 'y' })).toHaveLength(0)
  })
})
```

---

## 단계 5 · service — 인가와 트랜잭션

`service.ts` 와 `reads.ts` 는 Prisma 를 직접 쓸 수 있다. 절대 규칙 1 이 막는 것은 **화면과 api** 다. 층 검사도 이 두 파일만 예외로 둔다.

**`modules/classification/service.ts`**

```ts
import { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canManageClassification } from '@/core/domain/auth/policy'
import { Conflict, Forbidden, NotFound } from '@/core/domain/errors'
import type { AttrDefDto, AttrType, ClassDto, ClassNodeDto } from './dto'
import { ATTR_TYPES, childLevel, isValidCode, isValidKey, mergeAttrDefs } from './rules'

type Row = {
  id: string; parentId: string | null; level: number
  name: string; code: string; order: number; version: number
}

function toDto(r: Row): ClassDto {
  return {
    id: r.id, parentId: r.parentId, level: r.level as 1 | 2 | 3,
    name: r.name, code: r.code, order: r.order,
  }
}

function requireManage(ctx: Ctx) {
  if (!canManageClassification(ctx)) throw new Forbidden()
}

/** 대 > 중 > 소 순서로 조상 체인을 만든다. 자신을 마지막에 포함한다. */
async function chainTopDown(classId: string): Promise<Row[]> {
  const chain: Row[] = []
  let cur = await prisma.classification.findUnique({ where: { id: classId } })
  if (!cur) throw new NotFound(classId)
  while (cur) {
    chain.unshift(cur)
    if (!cur.parentId) break
    cur = await prisma.classification.findUnique({ where: { id: cur.parentId } })
  }
  return chain
}

// ── 조회 ──────────────────────────────────────────────
// 읽기만 하는 조회는 트랜잭션에 넣지 않는다. 잠금이 길어진다.

export async function listClassTree(_ctx: Ctx): Promise<ClassNodeDto[]> {
  const rows = await prisma.classification.findMany({
    orderBy: [{ level: 'asc' }, { order: 'asc' }, { name: 'asc' }],
  })
  const nodes = new Map<string, ClassNodeDto>()
  for (const r of rows) nodes.set(r.id, { ...toDto(r), children: [] })

  const roots: ClassNodeDto[] = []
  for (const r of rows) {
    const node = nodes.get(r.id)!
    if (r.parentId && nodes.has(r.parentId)) nodes.get(r.parentId)!.children.push(node)
    else roots.push(node)
  }
  return roots
}

export async function getClass(_ctx: Ctx, id: string): Promise<ClassDto> {
  const row = await prisma.classification.findUnique({ where: { id } })
  if (!row) throw new NotFound(id)
  return toDto(row)
}

/** 상속을 적용한 속성 정의. 등록 화면·목록 열·내보내기·검증이 모두 이걸 쓴다. */
export async function listAttrDefs(_ctx: Ctx, classId: string): Promise<AttrDefDto[]> {
  const chain = await chainTopDown(classId)
  const defs = await prisma.attrDef.findMany({
    where: { classId: { in: chain.map((c) => c.id) } },
    orderBy: [{ order: 'asc' }, { key: 'asc' }],
  })

  const perClass = chain.map((c) =>
    defs
      .filter((d) => d.classId === c.id)
      .map((d): AttrDefDto => ({
        id: d.id, classId: d.classId, key: d.key, label: d.label,
        type: d.type as AttrType, required: d.required,
        options: Array.isArray(d.options) ? (d.options as string[]) : null,
        order: d.order, inherited: false,
      })),
  )
  return mergeAttrDefs(perClass, classId)
}

// ── 변경 ──────────────────────────────────────────────

export async function createClass(
  ctx: Ctx,
  input: { parentId: string | null; name: string; code: string },
): Promise<ClassDto> {
  requireManage(ctx)
  if (!isValidCode(input.code)) throw new Conflict('코드는 영문 대문자 2~4자여야 합니다.')

  const parent = input.parentId
    ? await prisma.classification.findUnique({ where: { id: input.parentId } })
    : null
  if (input.parentId && !parent) throw new NotFound(input.parentId)

  const level = childLevel(parent ? parent.level : null)

  const last = await prisma.classification.findFirst({
    where: { parentId: input.parentId },
    orderBy: { order: 'desc' },
  })

  try {
    const row = await prisma.classification.create({
      data: {
        parentId: input.parentId, level, name: input.name.trim(),
        code: input.code, order: (last?.order ?? -1) + 1,
      },
    })
    return toDto(row)
  } catch (e) {
    if (isUniqueViolation(e)) throw new Conflict(`코드 ${input.code} 는 이미 쓰고 있습니다.`)
    throw e
  }
}

export async function updateClass(
  ctx: Ctx,
  input: { id: string; version: number; name?: string; code?: string; order?: number },
): Promise<ClassDto> {
  requireManage(ctx)
  if (input.code !== undefined && !isValidCode(input.code)) {
    throw new Conflict('코드는 영문 대문자 2~4자여야 합니다.')
  }

  // 낙관적 잠금 — version 이 맞는 행만 바꾼다. 0건이면 그 사이 남이 고쳤다.
  try {
    const { count } = await prisma.classification.updateMany({
      where: { id: input.id, version: input.version },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.code !== undefined ? { code: input.code } : {}),
        ...(input.order !== undefined ? { order: input.order } : {}),
        version: { increment: 1 },
      },
    })
    if (count === 0) {
      const exists = await prisma.classification.findUnique({ where: { id: input.id } })
      if (!exists) throw new NotFound(input.id)
      throw new Conflict('다른 사람이 먼저 고쳤습니다. 새로 불러온 뒤 다시 저장하세요.')
    }
  } catch (e) {
    if (isUniqueViolation(e)) throw new Conflict(`코드 ${input.code} 는 이미 쓰고 있습니다.`)
    throw e
  }

  return getClass(ctx, input.id)
}

/**
 * 분류 삭제. 자식이나 이 분류를 쓰는 자산이 있으면 막는다 — docs/screens.md.
 * 속성 정의는 분류에 딸린 것이므로 같은 트랜잭션에서 함께 지운다.
 */
export async function deleteClass(ctx: Ctx, id: string): Promise<void> {
  requireManage(ctx)

  await prisma.$transaction(async (tx) => {
    const row = await tx.classification.findUnique({ where: { id } })
    if (!row) throw new NotFound(id)

    const children = await tx.classification.count({ where: { parentId: id } })
    if (children > 0) throw new Conflict('하위 분류가 있어 지울 수 없습니다. 아래부터 지우세요.')

    const assets = await tx.asset.count({ where: { classId: id } })
    if (assets > 0) throw new Conflict(`이 분류를 쓰는 자산이 ${assets}건 있어 지울 수 없습니다.`)

    await tx.attrDef.deleteMany({ where: { classId: id } })
    await tx.classification.delete({ where: { id } })
  })
}

export async function createAttrDef(
  ctx: Ctx,
  input: {
    classId: string; key: string; label: string; type: AttrType
    required: boolean; options: string[] | null
  },
): Promise<AttrDefDto> {
  requireManage(ctx)
  if (!isValidKey(input.key)) throw new Conflict('키는 영소문자로 시작하는 snake_case 여야 합니다.')
  if (!ATTR_TYPES.includes(input.type)) throw new Conflict('허용되지 않은 타입입니다.')
  if (input.type === 'select' && (!input.options || input.options.length === 0)) {
    throw new Conflict('select 타입은 선택지를 하나 이상 적어야 합니다.')
  }

  const cls = await prisma.classification.findUnique({ where: { id: input.classId } })
  if (!cls) throw new NotFound(input.classId)

  const last = await prisma.attrDef.findFirst({
    where: { classId: input.classId },
    orderBy: { order: 'desc' },
  })

  try {
    const d = await prisma.attrDef.create({
      data: {
        classId: input.classId, key: input.key, label: input.label.trim(),
        type: input.type, required: input.required,
        // nullable Json 에 null 을 그대로 넣을 수 없다. SQL NULL 은 Prisma.DbNull 이다.
        options: input.type === 'select' && input.options ? input.options : Prisma.DbNull,
        order: (last?.order ?? -1) + 1,
      },
    })
    return {
      id: d.id, classId: d.classId, key: d.key, label: d.label,
      type: d.type as AttrType, required: d.required,
      options: Array.isArray(d.options) ? (d.options as string[]) : null,
      order: d.order, inherited: false,
    }
  } catch (e) {
    if (isUniqueViolation(e)) throw new Conflict(`키 ${input.key} 는 이 분류에 이미 있습니다.`)
    throw e
  }
}

export async function updateAttrDef(
  ctx: Ctx,
  input: {
    id: string; version: number; label?: string; required?: boolean
    options?: string[] | null; order?: number
  },
): Promise<void> {
  requireManage(ctx)

  // 키와 타입은 바꾸지 않는다. 이미 들어간 asset.attrs 의 값이 의미를 잃는다.
  const { count } = await prisma.attrDef.updateMany({
    where: { id: input.id, version: input.version },
    data: {
      ...(input.label !== undefined ? { label: input.label.trim() } : {}),
      ...(input.required !== undefined ? { required: input.required } : {}),
      ...(input.options !== undefined ? { options: input.options ?? Prisma.DbNull } : {}),
      ...(input.order !== undefined ? { order: input.order } : {}),
      version: { increment: 1 },
    },
  })
  if (count === 0) {
    const exists = await prisma.attrDef.findUnique({ where: { id: input.id } })
    if (!exists) throw new NotFound(input.id)
    throw new Conflict('다른 사람이 먼저 고쳤습니다. 새로 불러온 뒤 다시 저장하세요.')
  }
}

/**
 * 속성 정의 삭제. 이미 들어간 asset.attrs 의 값은 지우지 않는다 —
 * 고아 키로 남겨 두면 분류를 되돌렸을 때 살아난다.
 */
export async function deleteAttrDef(ctx: Ctx, id: string): Promise<void> {
  requireManage(ctx)
  const d = await prisma.attrDef.findUnique({ where: { id } })
  if (!d) throw new NotFound(id)
  await prisma.attrDef.delete({ where: { id } })
}

function isUniqueViolation(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { code?: string }).code === 'P2002'
}
```

---

## 단계 6 · reads — 다른 모듈에 공개하는 것

다른 모듈은 **이 파일의 함수만** 부른다. `service.ts` 를 import 하면 층 검사가 잡는다.

**`modules/classification/reads.ts`**

```ts
// 다른 모듈에 공개하는 읽기 전용 창구. 쓰기는 공개하지 않는다.
import type { Ctx } from '@/core/domain/auth/ctx'
import { prisma } from '@/core/infra/db'
import type { AttrDefDto, ClassDto, ClassPathDto } from './dto'
import { listAttrDefs } from './service'
import { validateAttrValues } from './rules'

/** 자산 등록·수정 화면이 입력칸을 그릴 때 쓴다. 상속이 적용된 목록이다. */
export async function getResolvedAttrDefs(ctx: Ctx, classId: string): Promise<AttrDefDto[]> {
  return listAttrDefs(ctx, classId)
}

/** 자산 저장 전 검증. jsonb 는 DB 가 타입을 보지 않으므로 반드시 통과시킨다. */
export async function validateAttrs(
  ctx: Ctx,
  classId: string,
  attrs: Record<string, unknown>,
): Promise<string[]> {
  const defs = await listAttrDefs(ctx, classId)
  return validateAttrValues(defs, attrs)
}

/** 목록·상세에서 "노트북 > 맥북 > 14인치" 처럼 보여줄 때 쓴다. */
export async function getClassPath(_ctx: Ctx, classId: string): Promise<ClassPathDto> {
  const names: string[] = []
  const codes: string[] = []
  let cur = await prisma.classification.findUnique({ where: { id: classId } })
  while (cur) {
    names.unshift(cur.name)
    codes.unshift(cur.code)
    cur = cur.parentId
      ? await prisma.classification.findUnique({ where: { id: cur.parentId } })
      : null
  }
  return { id: classId, names, codes }
}

/** 자산에 붙일 수 있는 분류만. asset.classId 는 말단 분류만 가리킨다. */
export async function listLeafClasses(_ctx: Ctx): Promise<ClassDto[]> {
  const rows = await prisma.classification.findMany({
    orderBy: [{ level: 'asc' }, { order: 'asc' }],
    include: { _count: { select: { children: true } } },
  })
  return rows
    .filter((r) => r._count.children === 0)
    .map((r) => ({
      id: r.id, parentId: r.parentId, level: r.level as 1 | 2 | 3,
      name: r.name, code: r.code, order: r.order,
    }))
}
```

---

## 단계 7 · slot 과 등록

**`modules/classification/slot.ts`**

```ts
import type { Slot } from '@/core/slots'

// 층 0 — 다른 모듈을 참조하지 않는다. CLAUDE.md 의 층 표를 따른다.
export const slot: Slot = {
  id: 'classification',
  layer: 0,
  nav: { label: '분류', href: '/settings/classification', order: 90 },
}
```

**`modules/index.ts`**

```ts
import type { Slot } from '@/core/slots'
import { slot as classification } from './classification/slot'

// 모듈을 추가할 때 여기에 한 줄씩 넣는다. 지울 때도 여기서 한 줄을 뺀다.
export const slots: Slot[] = [classification]
```

**`modules/classification/locales/ko.ts`**

```ts
// 화면 문구를 한곳에 모은다. 모듈을 지우면 함께 사라진다.
export const ko = {
  classTitle: '분류 관리',
  classHelp: '대 · 중 · 소 3단계까지 만들 수 있습니다. 자산번호의 {분류} 자리에 코드가 들어갑니다.',
  classEmpty: '등록된 분류가 없습니다. 먼저 대분류를 추가하세요.',
  attrTitle: '속성 정의',
  attrHelp: '여기 적은 칸이 자산 등록 화면과 목록 열과 내보내기 칼럼을 함께 만듭니다.',
  attrEmpty: '이 분류에는 속성이 없습니다. 상위 분류에서 물려받은 것만 아래에 보입니다.',
  attrPickClass: '분류를 먼저 고르세요.',
  inherited: '상위에서 물려받음',
  add: '추가',
  save: '저장',
  remove: '삭제',
  cancel: '취소',
} as const
```

---

## 단계 8 · api 와 라우트

api 는 입력을 검증하고 service 를 부르는 것까지다. 권한을 판단하지 않는다.

**`modules/classification/api/classes.ts`**

```ts
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { createClass, listClassTree } from '../service'

const CreateInput = z.object({
  parentId: z.string().uuid().nullable(),
  name: z.string().min(1).max(60),
  code: z.string().min(2).max(4),
})

export const GET = handler(async () => {
  const ctx = await requireCtx()
  return Response.json(await listClassTree(ctx))
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const input = CreateInput.parse(await req.json())
  return Response.json(await createClass(ctx, input), { status: 201 })
})
```

**`modules/classification/api/class-item.ts`**

```ts
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { deleteClass, updateClass } from '../service'

const UpdateInput = z.object({
  version: z.number().int().min(0),
  name: z.string().min(1).max(60).optional(),
  code: z.string().min(2).max(4).optional(),
  order: z.number().int().min(0).optional(),
})

type Params = { params: Promise<{ id: string }> }

export const PATCH = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const { id } = await params
  const input = UpdateInput.parse(await req.json())
  return Response.json(await updateClass(ctx, { id, ...input }))
})

export const DELETE = handler(async (_req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const { id } = await params
  await deleteClass(ctx, id)
  return new Response(null, { status: 204 })
})
```

**`modules/classification/api/attr-defs.ts`**

```ts
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { createAttrDef, listAttrDefs } from '../service'

const CreateInput = z.object({
  classId: z.string().uuid(),
  key: z.string().min(1).max(30),
  label: z.string().min(1).max(60),
  type: z.enum(['text', 'number', 'select', 'date', 'boolean']),
  required: z.boolean(),
  options: z.array(z.string().min(1)).nullable(),
})

export const GET = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const classId = new URL(req.url).searchParams.get('classId')
  if (!classId) return Response.json({ message: 'classId 가 필요합니다.' }, { status: 400 })
  return Response.json(await listAttrDefs(ctx, classId))
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const input = CreateInput.parse(await req.json())
  return Response.json(await createAttrDef(ctx, input), { status: 201 })
})
```

**`modules/classification/api/attr-def-item.ts`**

```ts
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { deleteAttrDef, updateAttrDef } from '../service'

const UpdateInput = z.object({
  version: z.number().int().min(0),
  label: z.string().min(1).max(60).optional(),
  required: z.boolean().optional(),
  options: z.array(z.string().min(1)).nullable().optional(),
  order: z.number().int().min(0).optional(),
})

type Params = { params: Promise<{ id: string }> }

export const PATCH = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const { id } = await params
  const input = UpdateInput.parse(await req.json())
  await updateAttrDef(ctx, { id, ...input })
  return new Response(null, { status: 204 })
})

export const DELETE = handler(async (_req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const { id } = await params
  await deleteAttrDef(ctx, id)
  return new Response(null, { status: 204 })
})
```

라우트는 파일시스템이 만든다. `app/` 에는 re-export 한 줄만 둔다 — 로직을 쓰지 않는다.

**`app/api/classification/classes/route.ts`**

```ts
export { GET, POST } from '@/modules/classification/api/classes'
```

**`app/api/classification/classes/[id]/route.ts`**

```ts
export { PATCH, DELETE } from '@/modules/classification/api/class-item'
```

**`app/api/classification/attr-defs/route.ts`**

```ts
export { GET, POST } from '@/modules/classification/api/attr-defs'
```

**`app/api/classification/attr-defs/[id]/route.ts`**

```ts
export { PATCH, DELETE } from '@/modules/classification/api/attr-def-item'
```

---

## 단계 9 · 화면

보여주기만 하는 부분은 서버 컴포넌트로 두고, 입력을 받는 부분만 `'use client'` 로 떼어낸다 — `docs/rulebook/04-ui.md`.

**`modules/classification/pages/class-tree.tsx`**

```tsx
// 서버 컴포넌트. 데이터를 서버에서 읽어 dto 로만 내려보낸다.
import { requireCtx } from '@/core/auth/require-ctx'
import { canManageClassification } from '@/core/domain/auth/policy'
import { listClassTree } from '../service'
import { ko } from '../locales/ko'
import { ClassEditor } from './class-editor'

export default async function ClassTreePage() {
  const ctx = await requireCtx()
  const tree = await listClassTree(ctx)
  const canManage = canManageClassification(ctx)

  return (
    <section className="cls">
      <header className="cls__head">
        <h1>{ko.classTitle}</h1>
        <p>{ko.classHelp}</p>
      </header>
      <ClassEditor tree={tree} canManage={canManage} />
    </section>
  )
}
```

**`modules/classification/pages/class-editor.tsx`**

```tsx
'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { ClassNodeDto } from '../dto'
import { ko } from '../locales/ko'

type Flat = { node: ClassNodeDto; depth: number }

function flatten(nodes: ClassNodeDto[], depth = 0): Flat[] {
  return nodes.flatMap((n) => [{ node: n, depth }, ...flatten(n.children, depth + 1)])
}

export function ClassEditor({ tree, canManage }: { tree: ClassNodeDto[]; canManage: boolean }) {
  const router = useRouter()
  const rows = flatten(tree)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [parentId, setParentId] = useState<string>('')
  const [name, setName] = useState('')
  const [code, setCode] = useState('')

  async function send(url: string, method: string, body?: unknown) {
    setBusy(true)
    setError('')
    const res = await fetch(url, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    })
    setBusy(false)
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: '처리하지 못했습니다.' }))
      setError(j.message ?? '처리하지 못했습니다.')
      return false
    }
    router.refresh()
    return true
  }

  async function add(e: React.FormEvent) {
    e.preventDefault()
    const ok = await send('/api/classification/classes', 'POST', {
      parentId: parentId || null,
      name,
      code: code.toUpperCase(),
    })
    if (ok) { setName(''); setCode('') }
  }

  return (
    <>
      {rows.length === 0 ? (
        <p className="cls__empty">{ko.classEmpty}</p>
      ) : (
        <div className="cls__scroll">
          <table className="cls__table">
            <thead>
              <tr>
                <th>분류</th><th>코드</th><th>단계</th>
                {canManage && <th aria-label="동작" />}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ node, depth }) => (
                <tr key={node.id}>
                  <td style={{ paddingLeft: 10 + depth * 18 }}>{node.name}</td>
                  <td className="cls__code">{node.code}</td>
                  <td>{['', '대', '중', '소'][node.level]}</td>
                  {canManage && (
                    <td className="cls__actions">
                      <button
                        type="button"
                        className="btn btn--danger"
                        disabled={busy}
                        onClick={() => send(`/api/classification/classes/${node.id}`, 'DELETE')}
                      >
                        {ko.remove}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {error && <p className="cls__error" role="alert">{error}</p>}

      {canManage && (
        <form className="cls__form" onSubmit={add}>
          <label htmlFor="parent">상위 분류</label>
          <select id="parent" value={parentId} onChange={(e) => setParentId(e.target.value)}>
            <option value="">(대분류로 추가)</option>
            {rows
              .filter(({ node }) => node.level < 3)
              .map(({ node, depth }) => (
                <option key={node.id} value={node.id}>
                  {' '.repeat(depth * 2)}{node.name}
                </option>
              ))}
          </select>

          <label htmlFor="name">이름</label>
          <input id="name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} />

          <label htmlFor="code">코드</label>
          <input
            id="code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())}
            required pattern="[A-Za-z]{2,4}" placeholder="NB"
          />

          <button type="submit" className="btn btn--primary" disabled={busy}>{ko.add}</button>
        </form>
      )}
    </>
  )
}
```

**`modules/classification/pages/attr-list.tsx`**

```tsx
// 분류를 고르는 것은 링크로 처리한다. 고르기만 하는 화면에 자바스크립트를 들이지 않는다.
import { requireCtx } from '@/core/auth/require-ctx'
import { canManageClassification } from '@/core/domain/auth/policy'
import { listAttrDefs, listClassTree } from '../service'
import type { ClassNodeDto } from '../dto'
import { ko } from '../locales/ko'
import { AttrEditor } from './attr-editor'

function flatten(nodes: ClassNodeDto[], depth = 0): { node: ClassNodeDto; depth: number }[] {
  return nodes.flatMap((n) => [{ node: n, depth }, ...flatten(n.children, depth + 1)])
}

export default async function AttrListPage(props: {
  searchParams: Promise<{ classId?: string }>
}) {
  const ctx = await requireCtx()
  const { classId } = await props.searchParams
  const rows = flatten(await listClassTree(ctx))
  const defs = classId ? await listAttrDefs(ctx, classId) : []
  const canManage = canManageClassification(ctx)

  return (
    <section className="attr">
      <header className="attr__head">
        <h1>{ko.attrTitle}</h1>
        <p>{ko.attrHelp}</p>
      </header>

      <form className="attr__pick" method="get">
        <label htmlFor="classId">분류</label>
        <select id="classId" name="classId" defaultValue={classId ?? ''}>
          <option value="">{ko.attrPickClass}</option>
          {rows.map(({ node, depth }) => (
            <option key={node.id} value={node.id}>
              {' '.repeat(depth * 2)}{node.name} ({node.code})
            </option>
          ))}
        </select>
        <button type="submit" className="btn">불러오기</button>
      </form>

      {!classId ? (
        <p className="attr__empty">{ko.attrPickClass}</p>
      ) : (
        <>
          {defs.length === 0 ? (
            <p className="attr__empty">{ko.attrEmpty}</p>
          ) : (
            <div className="attr__scroll">
              <table className="attr__table">
                <thead>
                  <tr>
                    <th>키</th><th>라벨</th><th>타입</th><th>필수</th><th>출처</th>
                    {canManage && <th aria-label="동작" />}
                  </tr>
                </thead>
                <tbody>
                  {defs.map((d) => (
                    <tr key={d.id}>
                      <td className="attr__key">{d.key}</td>
                      <td>{d.label}</td>
                      <td>{d.type}{d.type === 'select' && d.options ? ` (${d.options.join(' · ')})` : ''}</td>
                      <td>{d.required ? '필수' : ''}</td>
                      <td>{d.inherited ? <span className="chip">{ko.inherited}</span> : ''}</td>
                      {canManage && (
                        <td>
                          {d.inherited ? null : <AttrEditor mode="remove" defId={d.id} />}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {canManage && <AttrEditor mode="add" classId={classId} />}
        </>
      )}
    </section>
  )
}
```

**`modules/classification/pages/attr-editor.tsx`**

```tsx
'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { AttrType } from '../dto'
import { ko } from '../locales/ko'

type Props =
  | { mode: 'add'; classId: string; defId?: never }
  | { mode: 'remove'; defId: string; classId?: never }

export function AttrEditor(props: Props) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [key, setKey] = useState('')
  const [label, setLabel] = useState('')
  const [type, setType] = useState<AttrType>('text')
  const [required, setRequired] = useState(false)
  const [options, setOptions] = useState('')

  async function send(url: string, method: string, body?: unknown) {
    setBusy(true)
    setError('')
    const res = await fetch(url, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    })
    setBusy(false)
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: '처리하지 못했습니다.' }))
      setError(j.message ?? '처리하지 못했습니다.')
      return false
    }
    router.refresh()
    return true
  }

  if (props.mode === 'remove') {
    return (
      <>
        <button
          type="button" className="btn btn--danger" disabled={busy}
          onClick={() => send(`/api/classification/attr-defs/${props.defId}`, 'DELETE')}
        >
          {ko.remove}
        </button>
        {error && <p className="attr__error" role="alert">{error}</p>}
      </>
    )
  }

  async function add(e: React.FormEvent) {
    e.preventDefault()
    const ok = await send('/api/classification/attr-defs', 'POST', {
      classId: props.classId,
      key, label, type, required,
      options: type === 'select'
        ? options.split(',').map((s) => s.trim()).filter(Boolean)
        : null,
    })
    if (ok) { setKey(''); setLabel(''); setOptions('') }
  }

  return (
    <form className="attr__form" onSubmit={add}>
      <label htmlFor="key">키</label>
      <input id="key" value={key} onChange={(e) => setKey(e.target.value)} required placeholder="cpu_core" />

      <label htmlFor="label">라벨</label>
      <input id="label" value={label} onChange={(e) => setLabel(e.target.value)} required />

      <label htmlFor="type">타입</label>
      <select id="type" value={type} onChange={(e) => setType(e.target.value as AttrType)}>
        <option value="text">text</option>
        <option value="number">number</option>
        <option value="select">select</option>
        <option value="date">date</option>
        <option value="boolean">boolean</option>
      </select>

      {type === 'select' && (
        <>
          <label htmlFor="options">선택지 (쉼표로 구분)</label>
          <input id="options" value={options} onChange={(e) => setOptions(e.target.value)} required />
        </>
      )}

      <label className="attr__check">
        <input type="checkbox" checked={required} onChange={(e) => setRequired(e.target.checked)} />
        필수
      </label>

      <button type="submit" className="btn btn--primary" disabled={busy}>{ko.add}</button>
      {error && <p className="attr__error" role="alert">{error}</p>}
    </form>
  )
}
```

**`app/[locale]/settings/classification/page.tsx`**

```tsx
export { default } from '@/modules/classification/pages/class-tree'
```

**`app/[locale]/settings/attributes/page.tsx`**

```tsx
export { default } from '@/modules/classification/pages/attr-list'
```

**`app/globals.css — 끝에 추가`**

```css
/* 분류 관리 · 속성 정의 — 클래스 이름은 화면 이름을 접두로 둔다 */
.cls, .attr { padding: 24px 16px; max-width: 900px; }
.cls__head h1, .attr__head h1 { font-size: 20px; margin: 0 0 4px; }
.cls__head p, .attr__head p { color: var(--ink2); font-size: 13px; margin: 0 0 20px; }

.cls__scroll, .attr__scroll { overflow-x: auto; }
.cls__table, .attr__table {
  width: 100%; min-width: 420px; border-collapse: collapse; table-layout: fixed;
}
.cls__table th, .attr__table th {
  text-align: left; font-size: 12px; font-weight: 500; color: var(--ink3);
  padding: 7px 10px; border-bottom: 1px solid var(--line);
}
.cls__table td, .attr__table td {
  padding: 7px 10px; border-bottom: 1px solid var(--line); font-size: 13px;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.cls__table tbody tr:hover, .attr__table tbody tr:hover { background: var(--sunk); }
.cls__code, .attr__key { font-family: var(--mono); font-variant-numeric: tabular-nums; }
.cls__actions { text-align: right; }

.chip {
  display: inline-block; font-size: 11.5px; padding: 1px 7px; border-radius: 999px;
  background: var(--navyF); color: var(--navy);
}

.cls__form, .attr__form, .attr__pick {
  display: flex; flex-wrap: wrap; gap: 8px 10px; align-items: flex-end;
  margin-top: 20px; padding: 20px; border: 1px solid var(--line);
  border-radius: 10px; background: var(--surface);
}
.cls__form label, .attr__form label, .attr__pick label {
  display: block; font-size: 12.5px; color: var(--ink2); margin-bottom: 4px;
}
.cls__form input, .cls__form select,
.attr__form input, .attr__form select, .attr__pick select {
  height: 32px; border: 1px solid var(--line2); border-radius: 6px;
  background: var(--surface); color: var(--ink); padding: 0 8px; font-size: 13px;
}
.cls__form input:focus, .attr__form input:focus, .attr__pick select:focus { outline: 1px solid var(--green); }
.attr__check { display: flex; align-items: center; gap: 6px; font-size: 13px; }

.btn {
  height: 32px; border-radius: 6px; font-size: 13px; padding: 0 12px;
  border: 1px solid var(--line2); background: transparent; color: var(--ink2); cursor: pointer;
}
.btn--primary { background: var(--green); border-color: var(--green); color: #fff; }
.btn--danger { border-color: var(--coral); color: var(--coral); }
.btn:disabled { opacity: .5; cursor: not-allowed; }

.cls__empty, .attr__empty { color: var(--ink2); font-size: 13px; }
.cls__error, .attr__error { color: var(--coral); font-size: 12px; margin: 8px 0 0; }
```

---

## 단계 10 · service 테스트

인가와 트랜잭션은 눈으로 보고 넘어가기 쉬우므로 테스트로 못 박는다 — `docs/rulebook/05-test.md`.

이 테스트는 **DB 를 쓴다.** 순수 함수 테스트와 섞어 돌리면 DB 없는 환경에서 전부 빨개지므로 명령을 나눈다.

**`vitest.config.mts` — import 아래에 추가**

```ts
// service 테스트가 DATABASE_URL 을 필요로 한다. 없으면 조용히 넘어간다.
// 확장자가 .mts 인 이유 — .ts 로 두면 CommonJS 로 읽혀 import.meta 를 쓸 수 없다.
try {
  process.loadEnvFile('.env')
} catch {
  // 환경변수로 이미 주입된 경우
}
```

> 단계 1 에서 이 파일은 `vitest.config.ts` 였다. `.mts` 로 바꾸고 `__dirname` 을 `import.meta.dirname` 으로 고친다. 그대로 두면 테스트를 돌릴 때마다 Vite 가 호환 경고를 낸다.

**`package.json — scripts 에 두 줄 추가`**

```
    "test:unit": "vitest run core modules/classification/rules.test.ts tests/arch",
    "test:db": "vitest run modules/classification/tests",
```

**`modules/classification/tests/service.test.ts`**

```ts
// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, Forbidden } from '@/core/domain/errors'
import {
  createAttrDef, createClass, deleteClass, listAttrDefs, listClassTree, updateClass,
} from '../service'

const admin: Ctx = { userId: 'u-admin', role: 'ADMIN', personId: null }
const user: Ctx = { userId: 'u-user', role: 'USER', personId: null }

beforeEach(async () => {
  await prisma.$executeRawUnsafe('TRUNCATE "attr_def", "classification" CASCADE')
})

afterAll(async () => {
  await prisma.$executeRawUnsafe('TRUNCATE "attr_def", "classification" CASCADE')
  await prisma.$disconnect()
})

describe('인가', () => {
  it('USER 는 분류를 만들 수 없다', async () => {
    await expect(createClass(user, { parentId: null, name: '노트북', code: 'NB' }))
      .rejects.toThrow(Forbidden)
  })

  it('USER 도 조회는 된다 — 자산 등록 화면이 읽어야 한다', async () => {
    await createClass(admin, { parentId: null, name: '노트북', code: 'NB' })
    expect(await listClassTree(user)).toHaveLength(1)
  })
})

describe('트리', () => {
  it('3단계까지만 만들 수 있다', async () => {
    const a = await createClass(admin, { parentId: null, name: '대', code: 'AA' })
    const b = await createClass(admin, { parentId: a.id, name: '중', code: 'BB' })
    const c = await createClass(admin, { parentId: b.id, name: '소', code: 'CC' })
    expect([a.level, b.level, c.level]).toEqual([1, 2, 3])
    await expect(createClass(admin, { parentId: c.id, name: '세', code: 'DD' })).rejects.toThrow()
  })

  it('코드는 트리 전체에서 유일하다 — 자산번호에 들어가기 때문', async () => {
    await createClass(admin, { parentId: null, name: '노트북', code: 'NB' })
    await expect(createClass(admin, { parentId: null, name: '넷북', code: 'NB' }))
      .rejects.toThrow(Conflict)
  })
})

describe('삭제 보호', () => {
  it('하위 분류가 있으면 지울 수 없다', async () => {
    const a = await createClass(admin, { parentId: null, name: '대', code: 'AA' })
    await createClass(admin, { parentId: a.id, name: '중', code: 'BB' })
    await expect(deleteClass(admin, a.id)).rejects.toThrow(Conflict)
  })

  it('그 분류를 쓰는 자산이 있으면 지울 수 없다', async () => {
    const a = await createClass(admin, { parentId: null, name: '대', code: 'AA' })
    await prisma.asset.create({
      data: { assetNo: 'T-DEL-1', name: '테스트', classId: a.id },
    })
    await expect(deleteClass(admin, a.id)).rejects.toThrow(Conflict)
    await prisma.asset.deleteMany({ where: { assetNo: 'T-DEL-1' } })
  })

  it('딸린 속성 정의는 분류와 함께 지워진다', async () => {
    const a = await createClass(admin, { parentId: null, name: '대', code: 'AA' })
    await createAttrDef(admin, {
      classId: a.id, key: 'ram', label: '램', type: 'text', required: false, options: null,
    })
    await deleteClass(admin, a.id)
    expect(await prisma.attrDef.count()).toBe(0)
  })
})

describe('속성 상속', () => {
  it('중분류에 정의한 속성이 소분류 조회에 나온다', async () => {
    const a = await createClass(admin, { parentId: null, name: '대', code: 'AA' })
    const b = await createClass(admin, { parentId: a.id, name: '중', code: 'BB' })
    const c = await createClass(admin, { parentId: b.id, name: '소', code: 'CC' })

    await createAttrDef(admin, {
      classId: b.id, key: 'ram', label: '램', type: 'text', required: false, options: null,
    })
    await createAttrDef(admin, {
      classId: c.id, key: 'ssd', label: 'SSD', type: 'number', required: true, options: null,
    })

    const defs = await listAttrDefs(admin, c.id)
    expect(defs.map((d) => d.key).sort()).toEqual(['ram', 'ssd'])
    expect(defs.find((d) => d.key === 'ram')!.inherited).toBe(true)
    expect(defs.find((d) => d.key === 'ssd')!.inherited).toBe(false)
  })
})

describe('낙관적 잠금', () => {
  it('그 사이 남이 고쳤으면 저장이 막힌다', async () => {
    const a = await createClass(admin, { parentId: null, name: '대', code: 'AA' })
    await updateClass(admin, { id: a.id, version: 0, name: '먼저' })
    await expect(updateClass(admin, { id: a.id, version: 0, name: '나중' }))
      .rejects.toThrow(Conflict)
  })
})
```

---

## 검증

`docs/implementation/verify.md` 대로 DB 를 띄운 뒤 아래를 돌린다.

```bash
npm run test:arch        # 층 규칙
npm run test:unit        # 순수 함수 — DB 없이
npm run test:db          # service — DB 필요
npx tsc --noEmit
npm run build
```

화면은 운영 빌드로 띄워 직접 눌러본다. **확인할 것**

| 순서 | 동작 | 기대 |
|---|---|---|
| 1 | 사이드바에 "분류" 가 보임 | `slot.ts` 가 등록됨 |
| 2 | `/ko/settings/classification` | 빈 상태 문구가 보임 |
| 3 | 대분류 추가 | 표에 한 줄이 생김 |
| 4 | 같은 코드로 또 추가 | 409 와 안내 문구 |
| 5 | 하위에 중분류·소분류 추가 | 들여쓰기로 단계가 보임 |
| 6 | 소분류 아래에 또 추가 시도 | 상위 선택 목록에 소분류가 없음 |
| 7 | 상위 분류 삭제 | "하위 분류가 있어 지울 수 없습니다" |
| 8 | `/ko/settings/attributes` 에서 분류 선택 | 그 분류의 속성 목록 |
| 9 | 중분류에 속성 추가 → 소분류 조회 | 상위에서 물려받음 꼬리표 |
| 10 | 390px 폭 | 가로 스크롤 없음 |

**층 검사가 실제로 잡는지도 확인한다.** `modules/classification/rules.ts` 에 `import { prisma } from '@/core/infra/db'` 를 넣고 `npm run test:arch` 가 실패하는지 본 뒤 되돌린다.

## 완료 조건

- [ ] `modules/classification/` 에 8파일이 모두 있다 (`rules.ts` 는 추가분)
- [ ] 사이드바에 항목이 나오고 링크가 404 가 아니다
- [ ] 테이블 두 개와 인덱스가 생겼고 `asset.classId` 에 관계가 걸렸다
- [ ] 위 10단계가 전부 통과한다
- [ ] `test:arch` · `test:unit` · `test:db` · `tsc` · `build` 통과

---

## 나머지 13개를 복제하는 순서

**층 번호가 낮은 것부터 만든다.** 낮은 층만 참조할 수 있으므로 거꾸로 만들면 참조할 것이 없다.

| 순서 | 모듈 | 층 | 전용 테이블 |
|---|---|---|---|
| 1 | classification | 0 | classification, attr_def ← **이 문서** |
| 2 | directory | 0 | job_role |
| 3 | lifecycle | 1 | (asset·asset_event 는 코어) |
| 4 | account | 1 | software, license_tier, software_account, shared_account_access |
| 5 | cost | 1 | contract, cost_accrual |
| 6 | expiry | 1 | — |
| 7 | eol | 1 | os_eol, hw_support |
| 8 | loss | 2 | — |
| 9 | inventory-audit | 2 | audit_round, audit_item |
| 10 | integrity | 2 | — |
| 11 | ip-guard | 2 | (ip_setting·ip_allowlist 는 코어) |
| 12 | evidence | 3 | evidence_run |
| 13 | asset-map | 3 | — |
| 14 | pii-flow | 3 | pii_flow |

각 모듈마다 같은 순서를 반복한다.

1. `prisma/schema/<이름>.prisma` 에 전용 테이블 — 없으면 건너뜀
2. `dto.ts` — 내려보낼 필드만
3. `rules.ts` + `rules.test.ts` — DB 없이 되는 판단은 전부 여기
4. `service.ts` — 인가 → 트랜잭션 → dto
5. `reads.ts` — 다른 모듈에 공개할 것만. 쓰기는 공개하지 않음
6. `api/` + `app/api/<이름>/.../route.ts` re-export
7. `pages/` + `app/[locale]/<경로>/page.tsx` re-export
8. `locales/ko.ts`
9. `slot.ts` → `modules/index.ts` 에 한 줄
10. `tests/service.test.ts`
11. `npm run test:arch` → `test:unit` → `test:db` → `build`

**모듈을 만들기 전에 반드시 읽을 것** — `docs/screens.md` 의 해당 화면, `docs/design/03-flows.md` 의 해당 흐름, `docs/design/07-permissions.md` 의 해당 행. 세 곳에 적힌 것과 다르게 만들면 뒤에서 어긋난다.

**설계에 없는 테이블을 만들지 않는다.** 필요해 보이면 먼저 묻는다 — `docs/rulebook/07-pitfalls.md` 13번.
