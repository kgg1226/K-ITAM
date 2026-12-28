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

/** 입력 오류. 400 으로 내보낸다. zod 밖에서 형식을 거를 때 쓴다. */
export class Invalid extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'Invalid'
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

const ADMIN = ['ADMIN', 'SUPERADMIN'] as const

export const isAdminOrSuperadmin = (ctx: Ctx) => ADMIN.includes(ctx.role as never)
export const isSuperadmin = (ctx: Ctx) => ctx.role === 'SUPERADMIN'

/** 분류·속성 정의 조회는 전사 공개. 자산 등록 화면이 읽어야 한다. */
export const canReadClassification = (_ctx: Ctx) => true

/** 분류·속성 정의 변경은 ADMIN 이상. */
export const canManageClassification = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** 자산 밖의 변경 이력은 ADMIN 이상만 본다. 설정·권한 변경 내역이 들어 있다. */
export const canReadChangeLog = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** 임직원·조직·직무 조회는 전사 공개. 자산 배정 화면이 사람 목록을 읽어야 한다. */
export const canReadDirectory = (_ctx: Ctx) => true

/** 임직원 등록·수정, 조직·직무 편집은 ADMIN 이상. */
export const canManageDirectory = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** 퇴사 처리와 파기는 시스템 운영자만. 되돌릴 수 없는 처리다. */
export const canMarkPersonLeft = (ctx: Ctx) => isSuperadmin(ctx)

// ── 자산 ──────────────────────────────────────────────
// 07-permissions 의 표: 조회는 전사, 등록·수정·배정·회수·초기화는 ADMIN,
// 폐기는 SUPERADMIN 전용이다.

/** 자산 조회는 전사 공개. 필드 제한은 dto 가 한다. 늘 true 라도 호출을 생략하지 않는다. */
export const canReadAsset = (_ctx: Ctx) => true

export const canWriteAsset = (ctx: Ctx) => isAdminOrSuperadmin(ctx)

/** 폐기는 되돌릴 수 없으므로 시스템 운영자만. */
export const canDisposeAsset = (ctx: Ctx) => isSuperadmin(ctx)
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
import { Conflict, Forbidden, Invalid, NotFound } from '@/core/domain/errors'

/** Prisma 오류 코드 → 상태 코드. 여기서 걸러내지 않으면 전부 500 으로 샌다. */
const PRISMA_STATUS: Record<string, number> = {
  P2002: 409, // 유니크 제약 위반
  P2003: 409, // 외래키 제약 — 참조가 남아 있어 지울 수 없음
  P2025: 404, // 대상 행이 그 사이 사라짐
  P2023: 400, // 값의 형식이 컬럼 타입과 맞지 않음 (uuid 아닌 문자열 등)
}

function prismaCode(e: unknown): string | null {
  const code = typeof e === 'object' && e !== null ? (e as { code?: unknown }).code : null
  return typeof code === 'string' && code.startsWith('P') ? code : null
}

export function toResponse(e: unknown): Response {
  // 없음과 권한 없음을 구분해 내보내지 않는다. 존재 여부가 드러난다.
  if (e instanceof NotFound || e instanceof Forbidden) {
    return Response.json({ message: '찾을 수 없습니다.' }, { status: 404 })
  }
  if (e instanceof ZodError) {
    return Response.json({ message: zodMessage(e) }, { status: 400 })
  }
  // 본문이 JSON 이 아닐 때 req.json() 이 던진다. 입력 오류이므로 400 이다.
  if (e instanceof SyntaxError) {
    return Response.json({ message: '본문이 올바른 JSON 이 아닙니다.' }, { status: 400 })
  }
  if (e instanceof Invalid) {
    return Response.json({ message: e.message }, { status: 400 })
  }
  if (e instanceof Conflict) {
    return Response.json({ message: e.message }, { status: 409 })
  }

  const code = prismaCode(e)
  if (code && PRISMA_STATUS[code]) {
    const status = PRISMA_STATUS[code]
    const message =
      status === 409 ? '다른 자료가 이 값을 참조하고 있어 처리할 수 없습니다.'
      : status === 404 ? '찾을 수 없습니다.'
      : '입력 값의 형식이 올바르지 않습니다.'
    return Response.json({ message }, { status })
  }

  return Response.json({ message: '처리 중 문제가 생겼습니다.' }, { status: 500 })
}

/** 어느 칸이 왜 틀렸는지 적는다. 필드 이름만 쓰므로 개인정보가 섞이지 않는다. */
function zodMessage(e: ZodError): string {
  const first = e.issues[0]
  if (!first) return '입력이 올바르지 않습니다.'
  const where = first.path.filter((p) => typeof p !== 'number').join('.')
  return where ? `${where} 칸의 값이 올바르지 않습니다.` : '입력이 올바르지 않습니다.'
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
  createdAt DateTime      @default(now()) @map("created_at")
  updatedAt DateTime      @updatedAt @map("updated_at")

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
  /** 낙관적 잠금용. 수정 요청에 그대로 돌려줘야 하므로 dto 에 포함한다. */
  version: number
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
  /** 낙관적 잠금용. 수정 요청에 그대로 돌려줘야 하므로 dto 에 포함한다. */
  version: number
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
  // key → {정의, 그 정의가 온 단계}. 같은 key 는 뒤(하위)가 앞을 덮는다.
  const byKey = new Map<string, { def: AttrDefDto; depth: number }>()
  chainTopDown.forEach((defs, depth) => {
    for (const d of defs) {
      byKey.set(d.key, { def: { ...d, inherited: d.classId !== leafClassId }, depth })
    }
  })

  // 상위 단계부터 보여준다 — order 는 분류마다 0 부터 매겨지므로
  // 단계를 먼저 보지 않으면 상속 칸이 하위 칸 사이에 끼어든다.
  return [...byKey.values()]
    .sort((a, b) =>
      a.depth - b.depth ||
      a.def.order - b.def.order ||
      a.def.key.localeCompare(b.def.key))
    .map((x) => x.def)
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
    // 공백만 있는 문자열은 빈 값으로 본다. 그대로 두면 필수 칸을 스페이스로 통과한다.
    const raw = attrs[d.key]
    const v = typeof raw === 'string' ? raw.trim() : raw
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
        // Number.isNaN 만으로는 Infinity 가 통과한다. jsonb 에 무한대를 넣을 수 없다.
        if (typeof v !== 'number' || !Number.isFinite(v)) {
          errors.push(`${d.label} 은(는) 유한한 숫자여야 합니다.`)
        }
        break
      case 'select':
        if (!d.options || d.options.length === 0) {
          // 값이 아니라 정의가 잘못된 경우다. 값 탓으로 돌리면 원인을 못 찾는다.
          errors.push(`${d.label} 의 선택지가 비어 있습니다. 속성 정의를 고쳐야 합니다.`)
        } else if (typeof v !== 'string' || !d.options.includes(v)) {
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
  id: 'd', classId: 'c', version: 0, key: 'k', label: '라벨', type: 'text',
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

describe('값 검증 — 경계', () => {
  it('공백만 있는 값은 빈 값으로 본다', () => {
    expect(validateAttrValues([def({ required: true })], { k: '   ' })).toHaveLength(1)
  })

  it('무한대는 숫자로 보지 않는다', () => {
    const d = def({ type: 'number' })
    expect(validateAttrValues([d], { k: 0 })).toHaveLength(0)
    expect(validateAttrValues([d], { k: Infinity })).toHaveLength(1)
    expect(validateAttrValues([d], { k: -Infinity })).toHaveLength(1)
  })

  it('false 는 boolean 의 유효한 값이다', () => {
    expect(validateAttrValues([def({ type: 'boolean', required: true })], { k: false })).toHaveLength(0)
  })

  it('text 는 500자까지 받고 501자를 거부한다', () => {
    const d = def({ type: 'text' })
    expect(validateAttrValues([d], { k: 'a'.repeat(500) })).toHaveLength(0)
    expect(validateAttrValues([d], { k: 'a'.repeat(501) })).toHaveLength(1)
  })

  it('선택지가 빈 select 정의는 값 문제가 아니라 정의 문제로 알린다', () => {
    const errs = validateAttrValues([def({ type: 'select', options: [] })], { k: '8GB' })
    expect(errs[0]).toContain('속성 정의')
  })
})

describe('상속 표시 순서', () => {
  it('상위 단계가 먼저 오고, 같은 단계 안에서 order 순이다', () => {
    const merged = mergeAttrDefs(
      [
        [def({ classId: 'top', key: 'brand', order: 0 })],
        [def({ classId: 'mid', key: 'ram', order: 0 })],
        [def({ classId: 'leaf', key: 'aaa', order: 0 }), def({ classId: 'leaf', key: 'bbb', order: 1 })],
      ],
      'leaf',
    )
    expect(merged.map((d) => d.key)).toEqual(['brand', 'ram', 'aaa', 'bbb'])
  })

  it('하위가 같은 key 를 덮으면 하위 위치로 간다', () => {
    const merged = mergeAttrDefs(
      [
        [def({ classId: 'mid', key: 'ram', order: 0 })],
        [def({ classId: 'leaf', key: 'ssd', order: 0 }), def({ classId: 'leaf', key: 'ram', order: 1, label: '하위 램' })],
      ],
      'leaf',
    )
    expect(merged.map((d) => d.key)).toEqual(['ssd', 'ram'])
    expect(merged[1].label).toBe('하위 램')
    expect(merged[1].inherited).toBe(false)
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
import { canManageClassification, canReadClassification } from '@/core/domain/auth/policy'
import { Conflict, Forbidden, Invalid, NotFound } from '@/core/domain/errors'
import { writeChangeLog } from '@/core/app/record/change-log'
import type { AttrDefDto, AttrType, ClassDto, ClassNodeDto } from './dto'
import { ATTR_TYPES, childLevel, isValidCode, isValidKey, mergeAttrDefs } from './rules'

/** 분류 트리는 3단계다. 체인을 따라갈 때 이 횟수를 넘으면 데이터가 깨진 것이다. */
const MAX_DEPTH = 3

type Row = {
  id: string; parentId: string | null; level: number
  name: string; code: string; order: number; version: number
}

function toDto(r: Row): ClassDto {
  return {
    id: r.id, version: r.version, parentId: r.parentId, level: r.level as 1 | 2 | 3,
    name: r.name, code: r.code, order: r.order,
  }
}

function toAttrDto(d: {
  id: string; classId: string; version: number; key: string; label: string
  type: string; required: boolean; options: Prisma.JsonValue; order: number
}): AttrDefDto {
  return {
    id: d.id, classId: d.classId, version: d.version, key: d.key, label: d.label,
    type: d.type as AttrType, required: d.required,
    options: Array.isArray(d.options) ? (d.options as string[]) : null,
    order: d.order, inherited: false,
  }
}

function requireManage(ctx: Ctx) {
  if (!canManageClassification(ctx)) throw new Forbidden()
}

/**
 * 조회 인가. 지금은 늘 true 지만 호출을 생략하지 않는다 —
 * docs/design/07-permissions.md 가 정책이 바뀔 때 한 곳만 고치도록 요구한다.
 */
function requireRead(ctx: Ctx) {
  if (!canReadClassification(ctx)) throw new NotFound()
}

/** 대 > 중 > 소 순서로 조상 체인을 만든다. 자신을 마지막에 포함한다. */
async function chainTopDown(classId: string): Promise<Row[]> {
  const chain: Row[] = []
  let cur = await prisma.classification.findUnique({ where: { id: classId } })
  if (!cur) throw new NotFound(classId)
  while (cur) {
    chain.unshift(cur)
    if (!cur.parentId) break
    // parentId 순환이 생기면 여기서 멈춘다. 상한이 없으면 요청이 끝나지 않는다.
    if (chain.length > MAX_DEPTH) throw new Conflict(`분류 ${classId} 의 상위 관계가 끊어져 있습니다.`)
    cur = await prisma.classification.findUnique({ where: { id: cur.parentId } })
  }
  return chain
}

function assertCode(code: string) {
  if (!isValidCode(code)) throw new Invalid('코드는 영문 대문자 2~4자여야 합니다.')
}

function assertSelectOptions(type: AttrType, options: string[] | null | undefined) {
  if (type !== 'select') return
  if (!options || options.length === 0) {
    throw new Invalid('select 타입은 선택지를 하나 이상 적어야 합니다.')
  }
}

// ── 조회 ──────────────────────────────────────────────
// 읽기만 하는 조회는 트랜잭션에 넣지 않는다. 잠금이 길어진다.

export async function listClassTree(ctx: Ctx): Promise<ClassNodeDto[]> {
  requireRead(ctx)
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

export async function getClass(ctx: Ctx, id: string): Promise<ClassDto> {
  requireRead(ctx)
  const row = await prisma.classification.findUnique({ where: { id } })
  if (!row) throw new NotFound(id)
  return toDto(row)
}

/** 상속을 적용한 속성 정의. 등록 화면·목록 열·내보내기·검증이 모두 이걸 쓴다. */
export async function listAttrDefs(ctx: Ctx, classId: string): Promise<AttrDefDto[]> {
  requireRead(ctx)
  const chain = await chainTopDown(classId)
  const defs = await prisma.attrDef.findMany({
    where: { classId: { in: chain.map((c) => c.id) } },
    orderBy: [{ order: 'asc' }, { key: 'asc' }],
  })

  const perClass = chain.map((c) => defs.filter((d) => d.classId === c.id).map(toAttrDto))
  return mergeAttrDefs(perClass, classId)
}

// ── 변경 ──────────────────────────────────────────────

export async function createClass(
  ctx: Ctx,
  input: { parentId: string | null; name: string; code: string },
): Promise<ClassDto> {
  requireManage(ctx)
  assertCode(input.code)

  const name = input.name.trim()
  if (!name) throw new Invalid('이름을 입력해야 합니다.')

  try {
    // 순번 계산과 insert 를 한 경계에 둔다. 밖에서 세면 동시 추가에서 order 가 겹친다.
    const row = await prisma.$transaction(async (tx) => {
      const parent = input.parentId
        ? await tx.classification.findUnique({ where: { id: input.parentId } })
        : null
      if (input.parentId && !parent) throw new NotFound(input.parentId)
      if (parent && parent.level >= MAX_DEPTH) {
        throw new Conflict(`분류는 ${MAX_DEPTH}단계까지만 만듭니다.`)
      }

      const last = await tx.classification.findFirst({
        where: { parentId: input.parentId },
        orderBy: { order: 'desc' },
      })

      const created = await tx.classification.create({
        data: {
          parentId: input.parentId,
          level: childLevel(parent ? parent.level : null),
          name,
          code: input.code,
          order: (last?.order ?? -1) + 1,
        },
      })
      await writeChangeLog(tx, ctx, {
        entity: 'classification', entityId: created.id,
        type: 'CLASS_CREATE', label: `${created.name} (${created.code})`,
        action: 'CREATE', after: created,
      })
      return created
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
  if (input.code !== undefined) assertCode(input.code)

  const name = input.name?.trim()
  if (input.name !== undefined && !name) throw new Invalid('이름을 입력해야 합니다.')

  // 낙관적 잠금 — version 이 맞는 행만 바꾼다. 0건이면 그 사이 남이 고쳤다.
  // 변경과 이력을 한 경계에 둔다 — 절대 규칙 6.
  try {
    await prisma.$transaction(async (tx) => {
      const before = await tx.classification.findUnique({ where: { id: input.id } })
      if (!before) throw new NotFound(input.id)

      const { count } = await tx.classification.updateMany({
        where: { id: input.id, version: input.version },
        data: {
          ...(name !== undefined ? { name } : {}),
          ...(input.code !== undefined ? { code: input.code } : {}),
          ...(input.order !== undefined ? { order: input.order } : {}),
          version: { increment: 1 },
        },
      })
      if (count === 0) {
        throw new Conflict('다른 사람이 먼저 고쳤습니다. 새로 불러온 뒤 다시 저장하세요.')
      }

      const after = await tx.classification.findUnique({ where: { id: input.id } })
      await writeChangeLog(tx, ctx, {
        entity: 'classification', entityId: input.id,
        type: 'CLASS_UPDATE', label: `${after!.name} (${after!.code})`,
        action: 'UPDATE', before, after,
      })
    })
  } catch (e) {
    if (isUniqueViolation(e) && input.code !== undefined) {
      throw new Conflict(`코드 ${input.code} 는 이미 쓰고 있습니다.`)
    }
    throw e
  }

  return getClass(ctx, input.id)
}

/**
 * 분류 삭제. 자식이나 이 분류를 쓰는 자산이 있으면 막는다 — docs/screens.md.
 * 속성 정의는 분류에 딸린 것이므로 같은 트랜잭션에서 함께 지운다.
 * 검사와 삭제 사이에 자산이 생기는 경우는 DB 의 외래키가 막고, 그 오류는 409 로 나간다.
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

    const defs = await tx.attrDef.findMany({ where: { classId: id } })
    await tx.attrDef.deleteMany({ where: { classId: id } })
    await tx.classification.delete({ where: { id } })

    await writeChangeLog(tx, ctx, {
      entity: 'classification', entityId: id,
      type: 'CLASS_DELETE', label: `${row.name} (${row.code})`,
      action: 'DELETE', before: { ...row, attrDefs: defs },
    })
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
  if (!isValidKey(input.key)) throw new Invalid('키는 영소문자로 시작하는 snake_case 여야 합니다.')
  if (!ATTR_TYPES.includes(input.type)) throw new Invalid('허용되지 않은 타입입니다.')
  assertSelectOptions(input.type, input.options)

  const label = input.label.trim()
  if (!label) throw new Invalid('라벨을 입력해야 합니다.')

  try {
    const d = await prisma.$transaction(async (tx) => {
      const cls = await tx.classification.findUnique({ where: { id: input.classId } })
      if (!cls) throw new NotFound(input.classId)

      const last = await tx.attrDef.findFirst({
        where: { classId: input.classId },
        orderBy: { order: 'desc' },
      })

      const created = await tx.attrDef.create({
        data: {
          classId: input.classId, key: input.key, label,
          type: input.type, required: input.required,
          // nullable Json 에 null 을 그대로 넣을 수 없다. SQL NULL 은 Prisma.DbNull 이다.
          options: input.type === 'select' && input.options ? input.options : Prisma.DbNull,
          order: (last?.order ?? -1) + 1,
        },
      })
      await writeChangeLog(tx, ctx, {
        entity: 'attr_def', entityId: created.id,
        type: 'ATTR_CREATE', label: `${cls.name} · ${created.label} (${created.key})`,
        action: 'CREATE', after: created,
      })
      return created
    })
    return toAttrDto(d)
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

  const current = await prisma.attrDef.findUnique({ where: { id: input.id } })
  if (!current) throw new NotFound(input.id)

  // 키와 타입은 바꾸지 않는다. 이미 들어간 asset.attrs 의 값이 의미를 잃는다.
  // select 의 선택지를 비우면 그 분류의 자산을 저장할 수 없게 되므로 막는다.
  if (input.options !== undefined) {
    assertSelectOptions(current.type as AttrType, input.options)
  }

  const label = input.label?.trim()
  if (input.label !== undefined && !label) throw new Invalid('라벨을 입력해야 합니다.')

  await prisma.$transaction(async (tx) => {
    const { count } = await tx.attrDef.updateMany({
      where: { id: input.id, version: input.version },
      data: {
        ...(label !== undefined ? { label } : {}),
        ...(input.required !== undefined ? { required: input.required } : {}),
        ...(input.options !== undefined ? { options: input.options ?? Prisma.DbNull } : {}),
        ...(input.order !== undefined ? { order: input.order } : {}),
        version: { increment: 1 },
      },
    })
    if (count === 0) throw new Conflict('다른 사람이 먼저 고쳤습니다. 새로 불러온 뒤 다시 저장하세요.')

    const after = await tx.attrDef.findUnique({ where: { id: input.id } })
    await writeChangeLog(tx, ctx, {
      entity: 'attr_def', entityId: input.id,
      type: 'ATTR_UPDATE', label: `${after!.label} (${after!.key})`,
      action: 'UPDATE', before: current, after,
    })
  })
}

/**
 * 속성 정의 삭제. 이미 들어간 asset.attrs 의 값은 지우지 않는다 —
 * 고아 키로 남겨 두면 분류를 되돌렸을 때 살아난다.
 */
export async function deleteAttrDef(ctx: Ctx, id: string): Promise<void> {
  requireManage(ctx)
  await prisma.$transaction(async (tx) => {
    const d = await tx.attrDef.findUnique({ where: { id } })
    if (!d) throw new NotFound(id)
    await tx.attrDef.delete({ where: { id } })
    await writeChangeLog(tx, ctx, {
      entity: 'attr_def', entityId: id,
      type: 'ATTR_DELETE', label: `${d.label} (${d.key})`,
      action: 'DELETE', before: d,
    })
  })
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
import { canReadClassification } from '@/core/domain/auth/policy'
import { prisma } from '@/core/infra/db'
import { Conflict, NotFound } from '@/core/domain/errors'
import type { AttrDefDto, ClassDto, ClassPathDto } from './dto'

// 공개 함수가 돌려주는 타입도 여기서 내보낸다. 상대 모듈은 dto.ts 를 직접 보지 않는다.
export type { AttrDefDto, AttrType, ClassDto, ClassPathDto } from './dto'
import { listAttrDefs } from './service'
import { validateAttrValues } from './rules'

const MAX_DEPTH = 3

function requireRead(ctx: Ctx) {
  if (!canReadClassification(ctx)) throw new NotFound()
}

/** 자산 등록·수정 화면이 입력칸을 그릴 때 쓴다. 상속이 적용된 목록이다. */
export async function listResolvedAttrDefs(ctx: Ctx, classId: string): Promise<AttrDefDto[]> {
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

/** 목록·상세에서 "노트북 > 업무용 > 14인치" 처럼 보여줄 때 쓴다. */
export async function getClassPath(ctx: Ctx, classId: string): Promise<ClassPathDto> {
  requireRead(ctx)
  const names: string[] = []
  const codes: string[] = []

  let cur = await prisma.classification.findUnique({ where: { id: classId } })
  // 없는 분류에 빈 경로를 돌려주면 끊어진 참조가 조용히 묻힌다.
  if (!cur) throw new NotFound(classId)

  while (cur) {
    names.unshift(cur.name)
    codes.unshift(cur.code)
    if (!cur.parentId) break
    if (names.length > MAX_DEPTH) throw new Conflict(`분류 ${classId} 의 상위 관계가 끊어져 있습니다.`)
    cur = await prisma.classification.findUnique({ where: { id: cur.parentId } })
  }
  return { id: classId, names, codes }
}

/** 자산에 붙일 수 있는 분류만. asset.classId 는 말단 분류만 가리킨다. */
export async function listLeafClasses(ctx: Ctx): Promise<ClassDto[]> {
  requireRead(ctx)
  const rows = await prisma.classification.findMany({
    orderBy: [{ level: 'asc' }, { order: 'asc' }],
    include: { _count: { select: { children: true } } },
  })
  return rows
    .filter((r) => r._count.children === 0)
    .map((r) => ({
      id: r.id, version: r.version, parentId: r.parentId, level: r.level as 1 | 2 | 3,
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
// 화면이 둘이므로 navs 에 두 줄을 적는다. 하나만 적으면 나머지 화면은 진입점이 없다.
export const slot: Slot = {
  id: 'classification',
  layer: 0,
  navs: [
    { label: '분류', href: '/settings/classification', order: 90 },
    { label: '속성 정의', href: '/settings/attributes', order: 91 },
  ],
}
```

**`modules/index.ts`**

```ts
import type { Slot } from '@/core/slots'
import { slot as classification } from './classification/slot'
import { slot as directory } from './directory/slot'
import { slot as lifecycle } from './lifecycle/slot'

// 모듈을 추가할 때 여기에 한 줄씩 넣는다. 지울 때도 여기서 한 줄을 뺀다.
export const slots: Slot[] = [classification, directory, lifecycle]
```

**`modules/classification/locales/ko.ts`**

```ts
// 화면 문구를 한곳에 모은다. 모듈을 지우면 함께 사라진다.
// JSX 에 한국어를 직접 박지 않는다 — 반만 지키면 모듈을 지울 때 문구가 남는다.
export const ko = {
  classTitle: '분류 관리',
  classHelp: '대 · 중 · 소 3단계까지 만들 수 있습니다. 자산번호의 {분류} 자리에 코드가 들어갑니다.',
  classEmpty: '등록된 분류가 없습니다. 아래에서 대분류를 먼저 추가하세요.',
  colClass: '분류',
  colCode: '코드',
  colLevel: '단계',
  levels: ['', '대', '중', '소'],
  parentLabel: '상위 분류',
  parentRoot: '(대분류로 추가)',
  nameLabel: '이름',
  codeLabel: '코드',

  attrTitle: '속성 정의',
  attrHelp: '여기 적은 칸이 자산 등록 화면과 목록 열과 내보내기 칼럼을 함께 만듭니다.',
  attrEmpty: '이 분류에는 속성이 없습니다. 아래에서 첫 속성을 추가하세요.',
  attrPickClass: '분류를 먼저 고르세요.',
  attrClassGone: '고른 분류가 없습니다. 지워졌을 수 있습니다. 다시 고르세요.',
  attrLoad: '불러오기',
  colKey: '키',
  colLabel: '라벨',
  colType: '타입',
  colRequired: '필수',
  colOrder: '순서',
  colSource: '출처',
  required: '필수',
  inherited: '상위에서 물려받음',
  keyLabel: '키',
  labelLabel: '라벨',
  typeLabel: '타입',
  optionsLabel: '선택지 (쉼표로 구분)',

  actions: '동작',
  add: '추가',
  rename: '이름 바꾸기',
  save: '저장',
  remove: '삭제',
  cancel: '취소',
  up: '위로',
  down: '아래로',
  failed: '요청이 처리되지 않았습니다. 잠시 뒤 다시 시도하세요.',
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

// 형식은 여기서 막는다. 룰북 03 의 표에서 입력 오류는 400 이다.
const CreateInput = z.object({
  parentId: z.string().uuid().nullable(),
  name: z.string().trim().min(1).max(60),
  code: z.string().regex(/^[A-Z]{2,4}$/, '코드는 영문 대문자 2~4자'),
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

const Id = z.string().uuid()

const UpdateInput = z.object({
  version: z.number().int().min(0),
  name: z.string().trim().min(1).max(60).optional(),
  code: z.string().regex(/^[A-Z]{2,4}$/, '코드는 영문 대문자 2~4자').optional(),
  order: z.number().int().min(0).optional(),
})

type Params = { params: Promise<{ id: string }> }

export const PATCH = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  // 경로 인자도 검증한다. uuid 가 아닌 값이 Prisma 까지 가면 500 으로 샌다.
  const id = Id.parse((await params).id)
  const input = UpdateInput.parse(await req.json())
  return Response.json(await updateClass(ctx, { id, ...input }))
})

export const DELETE = handler(async (_req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = Id.parse((await params).id)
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

const ClassId = z.string().uuid()

// select 일 때만 선택지를 요구한다. 빈 배열은 받지 않는다 —
// 선택지가 없는 select 는 그 분류의 자산을 저장할 수 없게 만든다.
const CreateInput = z.discriminatedUnion('type', [
  z.object({
    classId: ClassId,
    key: z.string().regex(/^[a-z][a-z0-9_]{0,29}$/, '키는 영소문자 snake_case'),
    label: z.string().trim().min(1).max(60),
    type: z.literal('select'),
    required: z.boolean(),
    options: z.array(z.string().trim().min(1).max(60)).min(1).max(50),
  }),
  z.object({
    classId: ClassId,
    key: z.string().regex(/^[a-z][a-z0-9_]{0,29}$/, '키는 영소문자 snake_case'),
    label: z.string().trim().min(1).max(60),
    type: z.enum(['text', 'number', 'date', 'boolean']),
    required: z.boolean(),
    options: z.null().optional(),
  }),
])

export const GET = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const classId = ClassId.parse(new URL(req.url).searchParams.get('classId'))
  return Response.json(await listAttrDefs(ctx, classId))
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const input = CreateInput.parse(await req.json())
  return Response.json(
    await createAttrDef(ctx, { ...input, options: input.options ?? null }),
    { status: 201 },
  )
})
```

**`modules/classification/api/attr-def-item.ts`**

```ts
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { deleteAttrDef, updateAttrDef } from '../service'

const Id = z.string().uuid()

// 키와 타입은 바꾸지 않는다. 이미 들어간 asset.attrs 의 값이 의미를 잃는다.
const UpdateInput = z.object({
  version: z.number().int().min(0),
  label: z.string().trim().min(1).max(60).optional(),
  required: z.boolean().optional(),
  options: z.array(z.string().trim().min(1).max(60)).min(1).max(50).nullable().optional(),
  order: z.number().int().min(0).optional(),
})

type Params = { params: Promise<{ id: string }> }

export const PATCH = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = Id.parse((await params).id)
  const input = UpdateInput.parse(await req.json())
  await updateAttrDef(ctx, { id, ...input })
  return new Response(null, { status: 204 })
})

export const DELETE = handler(async (_req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = Id.parse((await params).id)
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
    <section className="classification">
      <header className="classification__head">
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

type Flat = { node: ClassNodeDto; depth: number; siblings: ClassNodeDto[]; index: number }

function flatten(nodes: ClassNodeDto[], depth = 0): Flat[] {
  return nodes.flatMap((n, index) => [
    { node: n, depth, siblings: nodes, index },
    ...flatten(n.children, depth + 1),
  ])
}

export function ClassEditor({ tree, canManage }: { tree: ClassNodeDto[]; canManage: boolean }) {
  const router = useRouter()
  const rows = flatten(tree)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [draftName, setDraftName] = useState('')
  const [draftCode, setDraftCode] = useState('')
  const [parentId, setParentId] = useState('')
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
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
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

  function startEdit(n: ClassNodeDto) {
    setEditing(n.id)
    setDraftName(n.name)
    setDraftCode(n.code)
    setError('')
  }

  async function saveEdit(n: ClassNodeDto) {
    const ok = await send(`/api/classification/classes/${n.id}`, 'PATCH', {
      version: n.version,
      name: draftName,
      code: draftCode.toUpperCase(),
    })
    if (ok) setEditing(null)
  }

  /** 형제와 order 를 맞바꾼다. version 을 각각 넘기므로 남이 먼저 고쳤으면 막힌다. */
  async function swap(row: Flat, delta: -1 | 1) {
    const other = row.siblings[row.index + delta]
    if (!other) return
    const a = row.node
    if (await send(`/api/classification/classes/${a.id}`, 'PATCH', { version: a.version, order: other.order })) {
      await send(`/api/classification/classes/${other.id}`, 'PATCH', { version: other.version, order: a.order })
    }
  }

  return (
    <>
      {rows.length === 0 ? (
        <p className="classification__empty">{ko.classEmpty}</p>
      ) : (
        <div className="classification__scroll">
          <table className="classification__table">
            <thead>
              <tr>
                <th>{ko.colClass}</th>
                <th>{ko.colCode}</th>
                <th>{ko.colLevel}</th>
                {canManage && <th className="classification__actions" aria-label={ko.actions} />}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const n = row.node
                const open = editing === n.id
                return (
                  <tr key={n.id}>
                    <td style={{ paddingLeft: 10 + row.depth * 18 }}>
                      {open ? (
                        <input
                          aria-label={ko.nameLabel} value={draftName}
                          onChange={(e) => setDraftName(e.target.value)} maxLength={60}
                        />
                      ) : n.name}
                    </td>
                    <td className="classification__code">
                      {open ? (
                        <input
                          aria-label={ko.codeLabel} value={draftCode}
                          onChange={(e) => setDraftCode(e.target.value.toUpperCase())}
                          pattern="[A-Za-z]{2,4}"
                        />
                      ) : n.code}
                    </td>
                    <td>{ko.levels[n.level]}</td>
                    {canManage && (
                      <td className="classification__actions">
                        {open ? (
                          <>
                            <button type="button" className="btn btn--primary" disabled={busy}
                              onClick={() => saveEdit(n)}>{ko.save}</button>
                            <button type="button" className="btn" disabled={busy}
                              onClick={() => setEditing(null)}>{ko.cancel}</button>
                          </>
                        ) : (
                          <>
                            <button type="button" className="btn" disabled={busy || row.index === 0}
                              aria-label={ko.up} onClick={() => swap(row, -1)}>↑</button>
                            <button type="button" className="btn"
                              disabled={busy || row.index === row.siblings.length - 1}
                              aria-label={ko.down} onClick={() => swap(row, 1)}>↓</button>
                            <button type="button" className="btn" disabled={busy}
                              onClick={() => startEdit(n)}>{ko.rename}</button>
                            <button type="button" className="btn btn--danger" disabled={busy}
                              onClick={() => send(`/api/classification/classes/${n.id}`, 'DELETE')}>
                              {ko.remove}
                            </button>
                          </>
                        )}
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {error && <p className="classification__error" role="alert">{error}</p>}

      {canManage && (
        <form className="classification__form" onSubmit={add}>
          <div>
            <label htmlFor="parent">{ko.parentLabel}</label>
            <select id="parent" value={parentId} onChange={(e) => setParentId(e.target.value)}>
              <option value="">{ko.parentRoot}</option>
              {rows
                .filter(({ node }) => node.level < 3)
                .map(({ node, depth }) => (
                  <option key={node.id} value={node.id}>
                    {' '.repeat(depth * 2)}{node.name}
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label htmlFor="name">{ko.nameLabel}</label>
            <input id="name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} />
          </div>
          <div>
            <label htmlFor="code">{ko.codeLabel}</label>
            <input
              id="code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())}
              required pattern="[A-Za-z]{2,4}" placeholder="NB"
            />
          </div>
          <button type="submit" className="btn btn--primary" disabled={busy}>{ko.add}</button>
        </form>
      )}
    </>
  )
}
```

**`modules/classification/pages/attr-list.tsx`**

```tsx
// 분류를 고르는 것은 폼 이동으로 처리한다. 고르기만 하는 화면에 자바스크립트를 들이지 않는다.
import { requireCtx } from '@/core/auth/require-ctx'
import { canManageClassification } from '@/core/domain/auth/policy'
import { NotFound } from '@/core/domain/errors'
import { listAttrDefs, listClassTree } from '../service'
import type { AttrDefDto, ClassNodeDto } from '../dto'
import { ko } from '../locales/ko'
import { AttrEditor } from './attr-editor'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function flatten(nodes: ClassNodeDto[], depth = 0): { node: ClassNodeDto; depth: number }[] {
  return nodes.flatMap((n) => [{ node: n, depth }, ...flatten(n.children, depth + 1)])
}

export default async function AttrListPage(props: {
  searchParams: Promise<{ classId?: string }>
}) {
  const ctx = await requireCtx()
  const raw = (await props.searchParams).classId
  // 북마크나 뒤로가기로 지워진 분류가 올 수 있다. 화면이 죽지 않게 여기서 떨어뜨린다.
  const classId = raw && UUID.test(raw) ? raw : null

  const rows = flatten(await listClassTree(ctx))
  let defs: AttrDefDto[] = []
  let gone = Boolean(raw) && !classId

  if (classId) {
    try {
      defs = await listAttrDefs(ctx, classId)
    } catch (e) {
      if (!(e instanceof NotFound)) throw e
      gone = true
    }
  }

  const canManage = canManageClassification(ctx)
  const picked = Boolean(classId) && !gone

  return (
    <section className="attr-def">
      <header className="attr-def__head">
        <h1>{ko.attrTitle}</h1>
        <p>{ko.attrHelp}</p>
      </header>

      <form className="attr-def__pick" method="get">
        <div>
          <label htmlFor="classId">{ko.colClass}</label>
          <select id="classId" name="classId" defaultValue={classId ?? ''}>
            <option value="">{ko.attrPickClass}</option>
            {rows.map(({ node, depth }) => (
              <option key={node.id} value={node.id}>
                {' '.repeat(depth * 2)}{node.name} ({node.code})
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="btn">{ko.attrLoad}</button>
      </form>

      {gone && <p className="attr-def__error" role="alert">{ko.attrClassGone}</p>}

      {!picked ? (
        !gone && <p className="attr-def__empty">{ko.attrPickClass}</p>
      ) : (
        <>
          {defs.length === 0 ? (
            <p className="attr-def__empty">{ko.attrEmpty}</p>
          ) : (
            <div className="attr-def__scroll">
              <table className="attr-def__table">
                <thead>
                  <tr>
                    <th>{ko.colKey}</th>
                    <th>{ko.colLabel}</th>
                    <th>{ko.colType}</th>
                    <th>{ko.colRequired}</th>
                    <th>{ko.colOrder}</th>
                    <th>{ko.colSource}</th>
                    {canManage && <th className="attr-def__actions" aria-label={ko.actions} />}
                  </tr>
                </thead>
                <tbody>
                  {defs.map((d) => (
                    <tr key={d.id}>
                      <td className="attr-def__key">{d.key}</td>
                      <td>{d.label}</td>
                      <td>
                        {d.type}
                        {d.type === 'select' && d.options ? ` (${d.options.join(' · ')})` : ''}
                      </td>
                      <td>{d.required ? ko.required : ''}</td>
                      <td className="attr-def__num">{d.order}</td>
                      <td>{d.inherited ? <span className="tag">{ko.inherited}</span> : ''}</td>
                      {canManage && (
                        <td className="attr-def__actions">
                          {d.inherited ? null : <AttrEditor mode="remove" def={d} />}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {canManage && classId && <AttrEditor mode="add" classId={classId} />}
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
import type { AttrDefDto, AttrType } from '../dto'
import { ko } from '../locales/ko'

type Props =
  | { mode: 'add'; classId: string; def?: never }
  | { mode: 'remove'; def: AttrDefDto; classId?: never }

const TYPES: AttrType[] = ['text', 'number', 'select', 'date', 'boolean']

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
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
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
          onClick={() => send(`/api/classification/attr-defs/${props.def.id}`, 'DELETE')}
        >
          {ko.remove}
        </button>
        {error && <p className="attr-def__error" role="alert">{error}</p>}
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
    <form className="attr-def__form" onSubmit={add}>
      <div>
        <label htmlFor="key">{ko.keyLabel}</label>
        <input id="key" value={key} onChange={(e) => setKey(e.target.value)} required placeholder="cpu_core" />
      </div>
      <div>
        <label htmlFor="label">{ko.labelLabel}</label>
        <input id="label" value={label} onChange={(e) => setLabel(e.target.value)} required />
      </div>
      <div>
        <label htmlFor="type">{ko.typeLabel}</label>
        <select id="type" value={type} onChange={(e) => setType(e.target.value as AttrType)}>
          {TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </div>

      {type === 'select' && (
        <div>
          <label htmlFor="options">{ko.optionsLabel}</label>
          <input id="options" value={options} onChange={(e) => setOptions(e.target.value)} required />
        </div>
      )}

      <label className="attr-def__check">
        <input type="checkbox" checked={required} onChange={(e) => setRequired(e.target.checked)} />
        {ko.required}
      </label>

      <button type="submit" className="btn btn--primary" disabled={busy}>{ko.add}</button>
      {error && <p className="attr-def__error" role="alert">{error}</p>}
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
.classification, .attr-def { padding: 24px 16px; max-width: 900px; }
.classification__head h1, .attr-def__head h1 {
  font-size: 22px; font-weight: 650; margin: 0 0 4px;
}
.classification__head p, .attr-def__head p {
  font-size: 12.5px; color: var(--ink3); margin: 0 0 20px;
}

.classification__scroll, .attr-def__scroll { overflow-x: auto; }
.classification__table, .attr-def__table {
  width: 100%; min-width: 460px; border-collapse: collapse; table-layout: fixed;
}
.classification__table th, .attr-def__table th {
  text-align: left; padding: 7px 10px; border-bottom: 1px solid var(--line);
  font-size: 10.5px; font-weight: 600; color: var(--ink3);
  text-transform: uppercase; letter-spacing: .07em;
}
.classification__table td, .attr-def__table td {
  padding: 7px 10px; border-bottom: 1px solid var(--line); font-size: 13px;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.classification__table tbody tr:hover, .attr-def__table tbody tr:hover { background: var(--sunk); }
.classification__code, .attr-def__key, .attr-def__num {
  font-family: var(--mono); font-variant-numeric: tabular-nums;
}
.classification__actions, .attr-def__actions {
  text-align: right; white-space: nowrap;
}
.classification__actions .btn, .attr-def__actions .btn { margin-left: 4px; }
.classification__table td input, .attr-def__table td input {
  height: 28px; width: 100%; border: 1px solid var(--line2); border-radius: 6px;
  background: var(--surface); color: var(--ink); padding: 0 8px; font-size: 13px;
}

/* 점검·출처 표시는 회색이다. 색은 운영 상태·사고 상태·만료 임박 세 곳에만 쓴다. */
.tag {
  display: inline-block; font-size: 10px; line-height: 16px; padding: 0 8px;
  border-radius: 8px; background: var(--sunk); color: var(--ink3);
}

.classification__form, .attr-def__form, .attr-def__pick {
  display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: flex-end;
  margin-top: 20px; padding: 20px; border: 1px solid var(--line);
  border-radius: 10px; background: var(--surface);
}
.classification__form label, .attr-def__form label, .attr-def__pick label {
  display: block; font-size: 12.5px; color: var(--ink2); margin-bottom: 4px;
}
.classification__form input, .classification__form select,
.attr-def__form input, .attr-def__form select, .attr-def__pick select {
  height: 32px; border: 1px solid var(--line2); border-radius: 6px;
  background: var(--surface); color: var(--ink); padding: 0 8px; font-size: 13px;
}
.classification__form input:focus, .classification__form select:focus,
.attr-def__form input:focus, .attr-def__form select:focus, .attr-def__pick select:focus {
  outline: none; border-color: var(--green);
}
.attr-def__check { display: flex; align-items: center; gap: 8px; font-size: 13px; }

.btn {
  height: 32px; border-radius: 6px; font-size: 13px; padding: 0 12px;
  border: 1px solid var(--line2); background: transparent; color: var(--ink2); cursor: pointer;
}
.btn--primary { background: var(--green); border-color: var(--green); color: var(--on-fill); }
.btn--danger { border-color: var(--coral); color: var(--coral); }
.btn:disabled { opacity: .5; cursor: not-allowed; }

.classification__empty, .attr-def__empty { color: var(--ink2); font-size: 13px; }
.classification__error, .attr-def__error { color: var(--coral); font-size: 12px; margin: 8px 0 0; }
```

---

## 단계 10 · service 테스트

인가와 트랜잭션은 눈으로 보고 넘어가기 쉬우므로 테스트로 못 박는다 — `docs/rulebook/05-test.md`.

이 테스트는 **DB 를 쓴다.** 순수 함수 테스트와 섞어 돌리면 DB 없는 환경에서 전부 빨개진다. **파일 이름으로 가른다** — DB 가 필요한 테스트는 `*.db.test.ts` 로 쓰고 기본 실행에서 뺀다. 경로를 박아 두면 모듈이 늘 때마다 설정을 고쳐야 한다.

단계 1 에서 이 파일은 `vitest.config.ts` 였다. `.mts` 로 바꾸고 `__dirname` 을 `import.meta.dirname` 으로 고친다. 그대로 두면 테스트를 돌릴 때마다 Vite 가 호환 경고를 낸다.

**`vitest.config.mts`**

```ts
import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

// DB 가 필요한 테스트(*.db.test.ts)는 여기서 뺀다. npm run test:db 로 따로 돌린다.
// 섞어 돌리면 DB 없는 환경에서 전부 빨개진다.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['{app,core,modules,tests}/**/*.test.{ts,tsx}'],
    exclude: ['**/node_modules/**', '.next/**', 'tests/e2e/**', '**/*.db.test.ts'],
  },
  resolve: {
    alias: { '@': resolve(import.meta.dirname, '.') },
  },
})
```

**`vitest.db.config.mts`**

```ts
import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

// DB 가 필요한 테스트만 돌린다. 이름이 *.db.test.ts 인 것들이다.
// .env 를 읽어야 DATABASE_URL 이 들어온다 — 운영에서는 환경변수로 주입되므로 없으면 넘어간다.
try {
  process.loadEnvFile('.env')
} catch {
  // 이미 주입된 경우
}

export default defineConfig({
  test: {
    environment: 'node',
    include: ['modules/**/*.db.test.ts'],
    // 같은 테이블을 건드리는 파일이 동시에 돌면 서로의 행을 지운다.
    fileParallelism: false,
  },
  resolve: {
    alias: { '@': resolve(import.meta.dirname, '.') },
  },
})
```

**`package.json — scripts 에 한 줄 추가`**

```
    "test:db": "vitest run --config vitest.db.config.mts",
```

**`modules/classification/tests/service.db.test.ts`**

```ts
// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { exportChangesCsv, listChanges } from '@/core/app/record/change-log'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, Forbidden } from '@/core/domain/errors'
import {
  createAttrDef, createClass, deleteClass, listAttrDefs, listClassTree, updateClass,
} from '../service'

const admin: Ctx = { userId: 'u-admin', role: 'ADMIN', personId: null }
const user: Ctx = { userId: 'u-user', role: 'USER', personId: null }

beforeEach(async () => {
  // CASCADE 를 쓰지 않는다. asset.class_id FK 때문에 asset·asset_event·attachment 까지 비워진다.
  await prisma.changeLog.deleteMany()
  await prisma.attrDef.deleteMany()
  await prisma.classification.deleteMany()
})

afterAll(async () => {
  // CASCADE 를 쓰지 않는다. asset.class_id FK 때문에 asset·asset_event·attachment 까지 비워진다.
  await prisma.changeLog.deleteMany()
  await prisma.attrDef.deleteMany()
  await prisma.classification.deleteMany()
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
    await expect(createClass(admin, { parentId: c.id, name: '세', code: 'DD' }))
      .rejects.toThrow(Conflict)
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

describe('변경 이력', () => {
  it('분류를 만들면 CLASS_CREATE 가 같은 트랜잭션에서 남는다', async () => {
    const a = await createClass(admin, { parentId: null, name: '노트북', code: 'NB' })
    const logs = await prisma.changeLog.findMany({ where: { entityId: a.id } })
    expect(logs).toHaveLength(1)
    expect(logs[0].type).toBe('CLASS_CREATE')
    expect(logs[0].label).toBe('노트북 (NB)')
    expect(logs[0].actorId).toBe(admin.userId)
    expect(logs[0].before).toBeNull()
    expect(logs[0].after).not.toBeNull()
  })

  it('수정 이력에 전후 값이 모두 남는다', async () => {
    const a = await createClass(admin, { parentId: null, name: '노트북', code: 'NB' })
    await updateClass(admin, { id: a.id, version: 0, name: '랩톱' })
    const log = await prisma.changeLog.findFirst({
      where: { entityId: a.id, type: 'CLASS_UPDATE' },
    })
    expect((log!.before as { name: string }).name).toBe('노트북')
    expect((log!.after as { name: string }).name).toBe('랩톱')
  })

  it('변경이 막히면 이력도 남지 않는다', async () => {
    const a = await createClass(admin, { parentId: null, name: '대', code: 'AA' })
    await createClass(admin, { parentId: a.id, name: '중', code: 'BB' })
    await expect(deleteClass(admin, a.id)).rejects.toThrow(Conflict)
    const logs = await prisma.changeLog.findMany({ where: { type: 'CLASS_DELETE' } })
    expect(logs).toHaveLength(0)
  })

  it('낙관적 잠금 충돌이면 이력도 남지 않는다', async () => {
    const a = await createClass(admin, { parentId: null, name: '대', code: 'AA' })
    await updateClass(admin, { id: a.id, version: 0, name: '먼저' })
    await expect(updateClass(admin, { id: a.id, version: 0, name: '나중' })).rejects.toThrow(Conflict)
    const logs = await prisma.changeLog.findMany({ where: { entityId: a.id, type: 'CLASS_UPDATE' } })
    expect(logs).toHaveLength(1)
  })

  it('USER 는 이력을 볼 수 없다', async () => {
    await expect(listChanges(user)).rejects.toThrow(Forbidden)
  })

  it('목록에는 전후 값이 담기지 않는다', async () => {
    await createClass(admin, { parentId: null, name: '노트북', code: 'NB' })
    const rows = await listChanges(admin)
    expect(rows).toHaveLength(1)
    expect(Object.keys(rows[0])).not.toContain('before')
    expect(rows[0].hasDetail).toBe(true)
  })

  it('CSV 내보내기에는 전후 값이 들어간다', async () => {
    const a = await createClass(admin, { parentId: null, name: '노트북', code: 'NB' })
    await updateClass(admin, { id: a.id, version: 0, name: '랩톱' })
    const csv = await exportChangesCsv(admin)
    expect(csv).toContain('변경 전')
    expect(csv).toContain('노트북')
    expect(csv).toContain('랩톱')
    expect(csv.startsWith('﻿')).toBe(true)
  })
})
```

---

## 검증

`docs/implementation/verify.md` 대로 DB 를 띄운 뒤 아래를 돌린다.

```bash
npm run test:arch        # 층 규칙
npm test                 # 순수 함수와 층 규칙 — DB 없이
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
| 4 | account | 1 | software, license_plan, software_account, shared_account_access |
| 5 | cost | **2** | contract, cost_accrual |
| 6 | expiry | **3** | — |
| 7 | eol | **2** | os_eol, hw_support |
| 8 | loss | 2 | — |
| 9 | inventory-audit | 2 | audit_round, audit_item |
| 10 | integrity | 2 | — |
| 11 | ip-guard | 2 | (ip_setting·ip_allowlist 는 코어) |
| 12 | evidence | 3 | evidence_run |
| 13 | asset-map | 3 | — |
| 14 | pii-flow | 3 | pii_flow |

각 모듈마다 같은 순서를 반복한다.

1. `docs/design/07-permissions.md` 의 해당 행을 보고 `core/domain/auth/policy.ts` 에 `can...` 함수를 더한다. **설계 문서의 코드 블록도 같이 고친다** — 함수만 늘리면 문서가 코드를 못 따라온다
2. `prisma/schema/<이름>.prisma` 에 전용 테이블 — 없으면 건너뜀. 폴더 이름을 미래 날짜로 적지 않는다
3. `dto.ts` — 내려보낼 필드만. 사람이 고치는 테이블이면 `version` 을 넣는다
4. `rules.ts` + `rules.test.ts` — DB 없이 되는 판단은 전부 여기
5. `service.ts` — 인가(조회도 호출) → 트랜잭션 → dto.
   **쓰기 지점마다 같은 트랜잭션에서 `writeChangeLog` 를 부른다.** 이벤트 이름은 `docs/design/03-flows.md` 의 목록에서 고르고, `label` 에는 목록에서 바로 알아볼 값을 넣는다
6. `reads.ts` — 다른 모듈에 공개할 것만. 쓰기는 공개하지 않음
7. `api/` + `app/api/<이름>/.../route.ts` re-export. 형식 검증은 zod 로 올려 400 으로 내보낸다
8. `pages/` + `app/[locale]/<경로>/page.tsx` re-export
9. `locales/ko.ts` — JSX 에 한국어를 박지 않는다
10. `app/globals.css` 끝에 그 화면의 클래스를 더한다. 수치는 `docs/design-system.md` 를 따른다
11. `slot.ts` → `modules/index.ts` 에 한 줄. 화면이 여럿이면 `navs` 에 여러 줄
12. `tests/service.db.test.ts` — 인가·트랜잭션·낙관적 잠금을 못 박는다. 정리는 `deleteMany()` 로 한다(`TRUNCATE CASCADE` 는 코어 테이블까지 비운다)
13. `npm run test:arch` → `npm test` → `npm run test:db` → `npx tsc --noEmit` → `npm run build`
14. `docs/implementation/verify.md` 의 브라우저 점검표에 그 화면의 행을 더하고, 그대로 한 번 돌린다

**모듈을 만들기 전에 반드시 읽을 것** — `docs/screens.md` 의 해당 화면, `docs/design/03-flows.md` 의 해당 흐름, `docs/design/07-permissions.md` 의 해당 행. 세 곳에 적힌 것과 다르게 만들면 뒤에서 어긋난다.

**설계에 없는 테이블을 만들지 않는다.** 필요해 보이면 먼저 묻는다 — `docs/rulebook/07-pitfalls.md` 13번.
