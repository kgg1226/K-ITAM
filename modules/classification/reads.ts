// 다른 모듈에 공개하는 읽기 전용 창구. 쓰기는 공개하지 않는다.
import type { Prisma } from '@prisma/client'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canReadClassification } from '@/core/domain/auth/policy'
import { prisma } from '@/core/infra/db'
import { Conflict, Invalid, NotFound } from '@/core/domain/errors'
import { inheritedLifeYears } from '@/core/domain/depreciation'
import type { AttrDefDto, ClassDto, ClassLifeDto, ClassPathDto } from './dto'

// 공개 함수가 돌려주는 타입도 여기서 내보낸다. 상대 모듈은 dto.ts 를 직접 보지 않는다.
export type { AttrDefDto, AttrType, ClassDto, ClassLifeDto, ClassPathDto } from './dto'
import { listAttrDefs, listAttrEmptyAssets } from './service'
import { matchClassPath, validateAttrValues } from './rules'

const MAX_DEPTH = 3

function requireRead(ctx: Ctx) {
  if (!canReadClassification(ctx)) throw new NotFound()
}

/** 자산 등록·수정 화면이 입력칸을 그릴 때 쓴다. 상속이 적용된 목록이다. */
export async function listResolvedAttrDefs(ctx: Ctx, classId: string): Promise<AttrDefDto[]> {
  return listAttrDefs(ctx, classId)
}

/**
 * 자산 목록 `?attrEmpty=` 의 재료(03-decisions 13-69 · 13-95, 리뷰 R-43) — 그 속성 정의의 **적용 범위에서 값이 빈 자산**(폐기 제외)의 id 와
 * 라벨. 속성 수정 칸의 막는 문구 · "빈 자산 n대 보기" 와 같은 판정 함수를 지난다. 없는 정의면 NotFound — 자산 목록이 빈 목록과 까닭을 보인다.
 */
export async function listAttrEmptyAssetIds(ctx: Ctx, attrDefId: string): Promise<{ label: string; ids: string[] }> {
  return listAttrEmptyAssets(ctx, attrDefId)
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

/**
 * 자산에 붙일 수 있는 분류인지 본다 — 02-data-model.md: `asset.classId` 는 말단만 가리킨다.
 * 중간 분류를 허용하면 자산번호의 분류 코드가 어느 분류인지 모호해지고
 * 나중에 그 아래에 소분류를 만들 때 이미 붙은 자산을 옮길 길이 없다.
 */
export async function assertLeafClass(ctx: Ctx, classId: string): Promise<void> {
  requireRead(ctx)
  const row = await prisma.classification.findUnique({
    where: { id: classId },
    include: { _count: { select: { children: true } } },
  })
  if (!row) throw new NotFound(classId)
  if (row._count.children > 0) {
    // 조사는 분류 이름이 아니라 고정된 말 "분류" 에 붙인다(13-171 ④ · 리뷰 R-82 나)
    throw new Invalid(`분류(${row.name})는 하위 분류가 있어 자산에 붙일 수 없습니다. 최하위 분류를 선택하십시오.`)
  }
}

/** 목록·상세에서 "노트북 > 업무용 > 14인치" 처럼 보여줄 때 쓴다. */
export async function getClassPath(ctx: Ctx, classId: string): Promise<ClassPathDto> {
  requireRead(ctx)
  const ids: string[] = []
  const names: string[] = []
  const codes: string[] = []

  let cur = await prisma.classification.findUnique({ where: { id: classId } })
  // 없는 분류에 빈 경로를 돌려주면 끊어진 참조가 조용히 묻힌다.
  if (!cur) throw new NotFound(classId)

  while (cur) {
    ids.unshift(cur.id)
    names.unshift(cur.name)
    codes.unshift(cur.code)
    if (!cur.parentId) break
    if (names.length > MAX_DEPTH) throw new Conflict(`분류 ${classId} 의 상위 관계가 끊어져 있습니다.`)
    cur = await prisma.classification.findUnique({ where: { id: cur.parentId } })
  }
  return { id: classId, ids, names, codes }
}

/**
 * 말단 분류 전부와 그 경로 — 한 번에 읽어 위로 이어 붙인다. CSV 예시 파일의 "가져올 분류" 가 쓴다(03-flows 14 "예시 파일",
 * 05-questions U9-2 (가) — 말단만 고른다). 순서는 트리 순서(대분류 `order` → 그 아래 `order`)다.
 */
export async function listLeafClassPaths(ctx: Ctx): Promise<ClassPathDto[]> {
  requireRead(ctx)
  const rows = await prisma.classification.findMany({
    select: { id: true, parentId: true, name: true, code: true, order: true, _count: { select: { children: true } } },
  })
  const byId = new Map(rows.map((r) => [r.id, r]))
  const pathOf = (id: string) => {
    const chain: typeof rows = []
    for (let cur = byId.get(id); cur && chain.length <= MAX_DEPTH; cur = cur.parentId ? byId.get(cur.parentId) : undefined) {
      chain.unshift(cur)
    }
    return chain
  }
  return rows
    .filter((r) => r._count.children === 0)
    .map((r) => pathOf(r.id))
    .sort((a, b) => {
      for (let i = 0; i < Math.min(a.length, b.length); i++) {
        const d = a[i]!.order - b[i]!.order || a[i]!.name.localeCompare(b[i]!.name)
        if (d !== 0) return d
      }
      return a.length - b.length
    })
    .map((chain) => ({
      id: chain.at(-1)!.id, ids: chain.map((c) => c.id), names: chain.map((c) => c.name), codes: chain.map((c) => c.code),
    }))
}

/**
 * 그 분류의 코드 한 자. 자산번호 발급(lifecycle, 층 1)이 쓴다.
 *
 * 없는 분류면 null 을 돌려준다 — 부르는 쪽이 이미 `assertLeafClass` 로 확인한 뒤
 * 쓰는 자리이고, 여기서 던지면 번호 발급이 분류 검증을 두 번 하게 된다.
 */
export async function getClassCode(ctx: Ctx, classId: string): Promise<string | null> {
  requireRead(ctx)
  const row = await prisma.classification.findUnique({
    where: { id: classId },
    select: { code: true },
  })
  return row?.code ?? null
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
      name: r.name, code: r.code, order: r.order, usefulLifeYears: r.usefulLifeYears, removableMedia: r.removableMedia, securitySystem: r.securitySystem,
    }))
}

/**
 * 이 분류 아래의 말단 분류 id(자기가 말단이면 자기). 분류 상세의 "이 분류의 자산"(조각 `class.detail`, 03-decisions 13-45)이
 * 하위 분류 전체의 자산을 고르고 "자산 목록에서 보기" 로 넘길 때 쓴다 — 자산은 말단에만 붙는다(02-data-model). 없는 분류면 NotFound.
 */
export async function listLeafIdsUnder(ctx: Ctx, classId: string): Promise<string[]> {
  requireRead(ctx)
  const rows = await prisma.classification.findMany({ select: { id: true, parentId: true } })
  if (!rows.some((r) => r.id === classId)) throw new NotFound(classId)
  const kids = new Map<string, string[]>()
  for (const r of rows) if (r.parentId) kids.set(r.parentId, [...(kids.get(r.parentId) ?? []), r.id])
  const out: string[] = []
  const seen = new Set<string>()
  const walk = (id: string) => {
    // 상위 관계가 끊겨 순환이 있어도 멈춘다
    if (seen.has(id)) return
    seen.add(id)
    const under = kids.get(id) ?? []
    if (under.length === 0) out.push(id)
    else under.forEach(walk)
  }
  walk(classId)
  return out
}

/** 분류 코드로 말단 분류를 찾는다. CSV 가져오기가 쓴다(03-flows 14). 없거나 말단이 아니면 null. */
export async function findLeafClassByCode(ctx: Ctx, code: string): Promise<{ id: string; code: string } | null> {
  requireRead(ctx)
  const row = await prisma.classification.findFirst({
    where: { code },
    select: { id: true, code: true, _count: { select: { children: true } } },
  })
  if (!row || row._count.children > 0) return null
  return { id: row.id, code: row.code }
}

/**
 * 분류 칸의 값 하나로 최하위 분류를 찾는다 — 분류 **코드**를 먼저 보고, 없으면 최상위부터의 **경로**(`IT 장비 > 노트북`, 구분 기호 `>` · `›`)로
 * 찾는다(03-flows 14 "가져오는 칸", 03-decisions 13-402 ② · 리뷰 R-355). 내보낸 자산 목록의 분류 열이 경로라서 그대로 다시 가져올 수 있게 한다.
 * 같은 경로의 최하위 분류가 둘 이상이면 `dup`(코드로 적어야 한다), 상위 분류이거나 없으면 null.
 * `leaves` 를 넘기면 다시 읽지 않는다 — 한 파일의 여러 행이 한 번만 읽는다.
 */
export async function findLeafClassByCodeOrPath(
  ctx: Ctx, text: string, leaves?: ClassPathDto[],
): Promise<{ id: string; code: string } | 'dup' | null> {
  requireRead(ctx)
  const byCode = await findLeafClassByCode(ctx, text.trim())
  if (byCode) return byCode
  return matchClassPath(leaves ?? await listLeafClassPaths(ctx), text)
}

/**
 * 모든 분류의 내용연수 — 물려받은 값까지(02-data-model `classification.usefulLifeYears`, 리뷰 R-99). 자산 등록의 "내용연수 만료"
 * 미리 채우기(lifecycle)와 재무 감가상각(cost)이 쓴다. 한 번에 읽어 위로 이어 붙인다 — 상위 관계가 끊겨도 3단계에서 멈춘다.
 */
export async function listClassLives(ctx: Ctx): Promise<ClassLifeDto[]> {
  requireRead(ctx)
  const rows = await prisma.classification.findMany({
    select: { id: true, parentId: true, level: true, name: true, order: true, usefulLifeYears: true, removableMedia: true },
    orderBy: [{ level: 'asc' }, { order: 'asc' }, { name: 'asc' }],
  })
  const byId = new Map(rows.map((r) => [r.id, r]))
  return rows.map((r) => {
    const chain: typeof rows = []
    for (let cur: typeof r | undefined = r; cur && chain.length <= MAX_DEPTH; cur = cur.parentId ? byId.get(cur.parentId) : undefined) {
      chain.unshift(cur)
    }
    const top = chain[0]!
    return {
      id: r.id, parentId: r.parentId, level: r.level, own: r.usefulLifeYears,
      years: inheritedLifeYears(chain.map((c) => c.usefulLifeYears)),
      // 보조저장매체 표시 — 위에서 하나라도 켜면 켜짐(02-data-model `classification.removableMedia`, 13-255)
      removable: chain.some((c) => c.removableMedia),
      topId: top.id, topName: top.name, topOrder: top.order, path: chain.map((c) => c.name),
    }
  })
}

/**
 * 보조저장매체 표시가 켜진 분류 — 물려받은 것까지(02-data-model `classification.removableMedia`, 03-decisions 13-255, 리뷰 R-193).
 * 자산 배정의 대여 칸 · 관리대장 거르기(lifecycle)가 쓴다.
 */
export async function listRemovableClassIds(ctx: Ctx): Promise<string[]> {
  return (await listClassLives(ctx)).filter((c) => c.removable).map((c) => c.id)
}

/**
 * 보조저장매체 표시가 켜진 분류가 하나라도 있는가 — 정기 점검 "보조저장매체 실태 점검" 의 대상 판정(04-architecture `checkTargets`,
 * 03-decisions 13-326 ① · 리뷰 R-278). 있고 없음만 돌려준다. 아래 분류는 위에서 물려받으므로 켠 분류가 하나라도 있으면 대상이 있다.
 * 정기 점검이 그 줄의 권한(최고 관리자)을 먼저 본다.
 */
export async function hasRemovableMediaClass(): Promise<boolean> {
  return (await prisma.classification.count({ where: { removableMedia: true } })) > 0
}

/**
 * 보안시스템 표시가 켜진 분류 — 물려받은 것까지(02-data-model `classification.securitySystem`, 03-decisions 13-314 · 리뷰 R-266).
 * 정기 점검 "보안시스템 정책 검토" 의 대상 자산 줄(lifecycle `checkItems`)이 쓴다. **받은 `db` 로만 읽는다** — 저장 때 같은 트랜잭션에서 다시 읽는다.
 */
export async function listSecuritySystemClassIdsIn(db: Pick<Prisma.TransactionClient, 'classification'> = prisma): Promise<string[]> {
  const rows = await db.classification.findMany({ select: { id: true, parentId: true, securitySystem: true } })
  const byId = new Map(rows.map((r) => [r.id, r]))
  return rows.filter((r) => {
    for (let cur: typeof r | undefined = r, n = 0; cur && n <= MAX_DEPTH; cur = cur.parentId ? byId.get(cur.parentId) : undefined, n++) {
      if (cur.securitySystem) return true
    }
    return false
  }).map((r) => r.id)
}

/**
 * 속성 `key` 를 가진 분류 — 위 분류에 정의된 속성은 아래 분류가 물려받는다(03-flows 23). 설치 위치의 "위치 미지정"
 * (03-flows 26 "설치 위치 목록", 03-decisions 13-316 · 리뷰 R-268)이 그 속성을 가진 분류의 자산만 세려고 쓴다.
 * **받은 `db` 로만 읽는다** — 정기 점검 완료 때 같은 트랜잭션에서 다시 센다.
 */
export async function listClassIdsWithAttrIn(
  key: string, db: Pick<Prisma.TransactionClient, 'classification' | 'attrDef'> = prisma,
): Promise<string[]> {
  const [rows, defs] = await Promise.all([
    db.classification.findMany({ select: { id: true, parentId: true } }),
    db.attrDef.findMany({ where: { key }, select: { classId: true } }),
  ])
  const owners = new Set(defs.map((d) => d.classId))
  const byId = new Map(rows.map((r) => [r.id, r]))
  return rows.filter((r) => {
    for (let cur: typeof r | undefined = r, n = 0; cur && n <= MAX_DEPTH; cur = cur.parentId ? byId.get(cur.parentId) : undefined, n++) {
      if (owners.has(cur.id)) return true
    }
    return false
  }).map((r) => r.id)
}

/**
 * 이름(조상 분류 포함)에 그 낱말이 들어간 분류 id — 업무환경 보안 점검의 "복합기" 줄(03-flows 26 "업무환경 보안 점검 줄", 13-321 · 리뷰 R-273).
 * 정기 점검 저장 트랜잭션이 부르므로 받은 db 로만 읽는다
 */
export async function listClassIdsNamedIn(
  word: string, db: Pick<Prisma.TransactionClient, 'classification'> = prisma,
): Promise<string[]> {
  const rows = await db.classification.findMany({ select: { id: true, parentId: true, name: true } })
  const byId = new Map(rows.map((r) => [r.id, r]))
  return rows.filter((r) => {
    for (let cur: typeof r | undefined = r, n = 0; cur && n <= MAX_DEPTH; cur = cur.parentId ? byId.get(cur.parentId) : undefined, n++) {
      if (cur.name.includes(word)) return true
    }
    return false
  }).map((r) => r.id)
}
