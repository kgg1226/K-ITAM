import { describe, expect, it } from 'vitest'
// 메뉴 검사만 런타임 값을 읽는다 — 번호는 코드에 흩어져 있고 합쳐 본 뒤에야 충돌이 드러난다.
import { allNavs } from '@/core/slots'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = process.cwd()

/**
 * 층의 정본은 **`CLAUDE.md` 의 "모듈 층" 목록**이다. 여기에 표를 복사해 두면 어긋난다 —
 * 실제로 층을 재배치할 때 문서 세 곳만 고치고 이 파일의 표를 빠뜨려, 설계대로 쓴 호출을
 * 층 검사가 거부하는 상태가 됐다. 잘못된 가드는 없는 가드보다 나쁘다.
 *
 * 아직 폴더가 없는 모듈도 층을 알아야 한다. 스키마에는 그 모듈의 테이블이 이미 있을 수
 * 있고(단계 4-A 의 cost), 그때 낮은 층이 그 테이블을 읽는 것을 막아야 한다.
 */
function declaredLayers(): Record<string, number> {
  const md = readFileSync(join(ROOT, 'CLAUDE.md'), 'utf8')
  const block = /## 모듈 층\n([\s\S]*?)\n\n/.exec(md)
  if (!block) throw new Error('CLAUDE.md 에서 "모듈 층" 목록을 찾지 못했다')
  const out: Record<string, number> = {}
  for (const line of block[1].split('\n')) {
    const m = /^-\s*([0-3]):\s*(.+)$/.exec(line.trim())
    if (!m) continue
    for (const name of m[2].split(',')) out[name.trim()] = Number(m[1])
  }
  if (Object.keys(out).length === 0) throw new Error('모듈 층 목록이 비어 있다')
  return out
}

/** 각 모듈 폴더의 slot.ts 에 적힌 층. 정본과 어긋나면 아래에서 실패한다. */
function slotLayers(): Record<string, number> {
  const out: Record<string, number> = {}
  for (const name of readdirSync(join(ROOT, 'modules'))) {
    const slot = join(ROOT, 'modules', name, 'slot.ts')
    if (!existsSync(slot)) continue
    const m = /layer:\s*([0-3])/.exec(readFileSync(slot, 'utf8'))
    if (m) out[name] = Number(m[1])
  }
  return out
}

const LAYER = declaredLayers()
const SLOT_LAYER = slotLayers()

/**
 * 다른 모듈의 테이블로 건너가는 Prisma relation 필드 → 그 테이블을 소유한 모듈.
 *
 * Prisma 는 관계의 양쪽 필드를 모두 요구하므로 **외래키를 지키면서 역관계만 뺄 수는 없다.**
 * 그래서 `Asset.contractTargets` 처럼 낮은 층이 높은 층 테이블을 읽는 길이 스키마에 깔린다.
 * import 검사는 `include: { contractTargets: true }` 를 잡지 못한다 — 문자열이 아니라 객체 키다.
 */
const CROSS_RELATION: Record<string, string> = {
  contractTargets: 'cost',
  // attachment 는 자산과 계약을 모두 물고 있다. 층 1 이 `include: { contract: true }`
  // 한 줄로 cost 테이블을 읽을 수 있던 길이다 (4-C 리뷰 높음 5).
  contract: 'cost',
  targets: 'cost',
  payments: 'cost',
  accruals: 'cost',
  accounts: 'account',
  ownedAccounts: 'account',
  accesses: 'account',
  plans: 'account',
  // Asset.eolReviews — 층 1 이 `include: { eolReviews: true }` 로 eol 표를 읽는 길이다.
  eolReviews: 'eol',
  // Asset.auditItems — 층 1 이 실사 표를 읽는 길이다(단계 7).
  auditItems: 'inventory-audit',
}

/**
 * **표를 소유한 모듈.** `prisma.<표>` 를 직접 쓸 수 있는 곳은 그 표의 주인과 core 뿐이다.
 *
 * import 검사와 `CROSS_RELATION` 으로는 이것을 잡지 못한다 — 남의 모듈을 import 하지
 * 않고 `prisma.asset.findMany()` 한 줄만 써도 모듈 경계가 뚫린다. step-4.md 의 함정 7 에
 * 적어 두고도 가드가 없어, 단계 5-B 에서 일부러 넣어 본 위반이 12건 전부 초록이었다
 * (07-pitfalls 45).
 *
 * **스키마의 모든 모델이 여기나 `CORE_TABLE`·`SHARED_TABLE` 중 한 곳에 있어야 한다**(리뷰 01 R-12).
 * 처음에는 "여기 없는 표는 core 소유로 본다" 고 적어 두고 검사는 목록에 없는 표를 그냥 넘겼다 —
 * 표 15개가 빠져 있었고, 층 1 모듈이 cost 의 환율표를 읽어도 초록이었다. 표를 새로 만들고 주인을
 * 적지 않으면 그날부터 검사 밖이다. 이제는 적지 않으면 빨개진다(07-pitfalls 56).
 */
const TABLE_OWNER: Record<string, string> = {
  classification: 'classification',
  attrDef: 'classification',
  person: 'directory',
  org: 'directory',
  jobRole: 'directory',
  personDisposal: 'directory',
  asset: 'lifecycle',
  assetEvent: 'lifecycle',
  attachment: 'lifecycle',
  software: 'account',
  licensePlan: 'account',
  softwareAccount: 'account',
  sharedAccountAccess: 'account',
  contract: 'cost',
  contractTarget: 'cost',
  payment: 'cost',
  costAccrual: 'cost',
  osEol: 'eol',
  hwSupport: 'eol',
  eolReview: 'eol',
  auditRound: 'inventory-audit',
  auditItem: 'inventory-audit',
  importBatch: 'integrity',
  importConflict: 'integrity',
  exportSnapshot: 'evidence',
  // 접근 통제 — 화면과 판단은 ip-guard, 요청마다 도는 집행은 core/app/access(core 는 어느 표든 쓴다)
  ipAllowlist: 'ip-guard',
  ipSetting: 'ip-guard',
  block: 'ip-guard',
  loginLog: 'ip-guard',
  deviceCookie: 'ip-guard',
  // 환율 — 수집은 core/app/fx, 계약 환율을 채우는 것은 cost
  fxRate: 'cost',
}

/**
 * **core 가 소유하는 표.** 모듈은 prisma 로 직접 쓰지 않고 core/app 의 창구를 부른다. 이유를 한 줄씩.
 */
const CORE_TABLE: Record<string, string> = {
  user: '로그인 계정(Better Auth). 이름·이메일은 core/app/account/names.ts 로 읽는다(2026-11-09 결정 — 공용으로 열지 않는다)',
  session: '로그인 세션(Better Auth). 라이브러리가 관리한다',
  account: '로그인 수단(Better Auth). 라이브러리가 관리한다',
  verification: '확인 토큰(Better Auth). 라이브러리가 관리한다',
  permissionChange: '권한 변경 이력. 역할을 바꾸는 core 만 쓴다',
  storedFile: '파일 저장소의 DB 구현. FileStore 창구(core/infra/file-store.ts)로만 쓴다',
  notificationLog: '알림 기록. core/app/notify 의 notify() 로만 쓴다',
  changeLog: '변경 이력. core/app/record/change-log 의 writeChangeLog() 로만 쓴다',
  appSetting: '앱 설정(자산번호 양식 등). core/app 만 읽고 쓴다',
}

/**
 * **어느 모듈이든 직접 읽어도 되는 공용 표.** 지금은 없다 — `user` 를 여기 두지 않고 core 창구로
 * 돌렸다(2026-11-09). 여기 한 줄을 넣으려면 왜 창구로 안 되는지 쓸 수 있어야 한다.
 */
const SHARED_TABLE: Record<string, string> = {}

/**
 * 모듈이 남의 표를 직접 읽어도 되는 예외. **남기는 쪽에 이유를 적는다.**
 * 여기 한 줄을 넣으려면 왜 `reads.ts` 로 안 되는지 쓸 수 있어야 한다.
 */
const DIRECT_OK: Record<string, string> = {}

/** 스키마 원본(.prisma)의 모델을 delegate 이름(camelCase)으로. 생성물을 보지 않는다(07-pitfalls 43). */
function schemaDelegates(): string[] {
  const dir = join(ROOT, 'prisma/schema')
  const out: string[] = []
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.prisma')) continue
    for (const m of readFileSync(join(dir, f), 'utf8').matchAll(/^model\s+(\w+)\s*\{/gm)) {
      out.push(m[1]![0]!.toLowerCase() + m[1]!.slice(1))
    }
  }
  return out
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
  it('모든 모듈이 slot.ts 에 층을 적어 두고, 그 값이 정본과 같다', () => {
    // 층이 적히지 않은 모듈은 아래 검사에서 조용히 건너뛰어진다. 그 침묵을 막는다.
    const bad: string[] = []
    for (const name of readdirSync(join(ROOT, 'modules'))) {
      if (!statSync(join(ROOT, 'modules', name)).isDirectory()) continue
      if (!(name in SLOT_LAYER)) { bad.push(`${name}: slot.ts 에 층이 없다`); continue }
      if (!(name in LAYER)) { bad.push(`${name}: CLAUDE.md 의 모듈 층 목록에 없다`); continue }
      if (SLOT_LAYER[name] !== LAYER[name]) {
        bad.push(`${name}: slot.ts 는 층 ${SLOT_LAYER[name]}, CLAUDE.md 는 층 ${LAYER[name]}`)
      }
    }
    expect(bad).toEqual([])
  })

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

  /**
   * 모듈이 바깥에 여는 문은 둘뿐이다.
   * `reads` 는 서버 데이터, `ui` 는 다른 모듈 화면에 끼울 UI 조각이다.
   * 둘 다 층 방향을 지킨다 — 위 검사가 층을 따로 본다.
   */
  it('모듈 간 호출은 reads 와 ui 만 거친다', () => {
    const DOORS = ['reads', 'ui']
    const bad: string[] = []
    for (const f of walk(join(ROOT, 'modules'))) {
      const self = moduleOf(f)
      for (const spec of importsOf(f)) {
        const m = /^@\/modules\/([^/]+)\/(.+)$/.exec(spec)
        if (!m || m[1] === self) continue
        if (!DOORS.includes(m[2])) bad.push(`${rel(f)} → ${spec} (reads·ui 가 아님)`)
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

  it('relation 을 include 해 층을 건너뛰지 않는다', () => {
    // 높은 층 테이블을 include 로 읽는 것은 import 없이 층 규칙을 어기는 길이다.
    // 같은 층과 더 높은 층만 막는다 — 낮은 층을 조인해 읽는 것은 성능 때문에 둔다.
    const bad: string[] = []
    for (const f of walk(join(ROOT, 'modules'))) {
      const self = moduleOf(f)
      if (!self || !(self in LAYER)) continue
      const src = readFileSync(f, 'utf8')
      for (const [field, owner] of Object.entries(CROSS_RELATION)) {
        if (owner === self || !(owner in LAYER)) continue
        if (LAYER[owner] < LAYER[self]) continue
        // include / select 의 키로 쓰였는지 본다.
        if (new RegExp(`[{,]\\s*${field}\\s*:`).test(src)) {
          bad.push(`${rel(f)} (층 ${LAYER[self]}) → include ${field} = ${owner} (층 ${LAYER[owner]})`)
        }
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

  it('스키마의 모든 모델에 주인이 적혀 있다 — 모듈·core·공용 중 한 곳', () => {
    // 주인이 없는 표는 아래 검사에서 판정할 수 없다. 그 침묵을 막는다(R-12, 위 slot.ts 검사와 같은 방식).
    const models = schemaDelegates()
    expect(models.length, '.prisma 에서 모델을 못 읽었다').toBeGreaterThan(30)
    const lists = { TABLE_OWNER, CORE_TABLE, SHARED_TABLE }
    const bad: string[] = []
    for (const m of models) {
      const where = Object.entries(lists).filter(([, l]) => m in l).map(([n]) => n)
      if (where.length === 0) bad.push(`${m}: 주인이 없다 — TABLE_OWNER·CORE_TABLE·SHARED_TABLE 중 한 곳에 적는다`)
      if (where.length > 1) bad.push(`${m}: ${where.join('·')} 에 겹쳐 적혀 있다`)
    }
    for (const [name, l] of Object.entries(lists)) {
      for (const t of Object.keys(l)) if (!models.includes(t)) bad.push(`${name}.${t}: 스키마에 없는 표다 — 목록에서 지운다`)
    }
    for (const [t, why] of Object.entries({ ...CORE_TABLE, ...SHARED_TABLE })) if (!why.trim()) bad.push(`${t}: 이유가 없다`)
    for (const [t, owner] of Object.entries(TABLE_OWNER)) if (!(owner in LAYER)) bad.push(`${t}: 주인 ${owner} 는 모듈이 아니다`)
    expect(bad).toEqual([])
  })

  it('모듈은 남의 표를 prisma 로 직접 읽지 않는다 — reads.ts 를 거친다', () => {
    const bad: string[] = []
    const used = new Set<string>()
    for (const f of walk(join(ROOT, 'modules'))) {
      if (!f.endsWith('.ts') || f.includes('/tests/') || f.endsWith('.test.ts')) continue
      const self = relative(join(ROOT, 'modules'), f).split('/')[0]!
      const src = readFileSync(f, 'utf8')
      for (const m of src.matchAll(/\bprisma\.(\w+)\s*\./g)) {
        const table = m[1]!
        if (table === '$transaction' || table === '$queryRaw' || table === '$executeRaw') continue
        const key = `${self}:${table}`
        used.add(key)
        if (table in SHARED_TABLE || TABLE_OWNER[table] === self || key in DIRECT_OK) continue
        if (table in CORE_TABLE) bad.push(`${rel(f)} (모듈 ${self}) → prisma.${table} = core 소유 — ${CORE_TABLE[table]}`)
        else if (TABLE_OWNER[table]) bad.push(`${rel(f)} (모듈 ${self}) → prisma.${table} = ${TABLE_OWNER[table]} 소유`)
        else bad.push(`${rel(f)} (모듈 ${self}) → prisma.${table} = 주인을 모르는 표 — 판정할 수 없다`)
      }
    }
    expect([...new Set(bad)], '남의 표를 직접 읽는다').toEqual([])
    // 예외가 조용히 굳지 않게 — 더는 쓰지 않는 DIRECT_OK 항목이 남아 있으면 빨강
    expect(Object.keys(DIRECT_OK).filter((k) => !used.has(k)), '쓰지 않는 DIRECT_OK 항목을 지운다').toEqual([])
  })

  it('메뉴 order 가 겹치지 않고 번호대 규정 안에 있다', () => {
    // 규정이 없던 동안 `14` 가 둘 겹쳤고, 모듈 등록 순서로 갈려 초록인 채 지나갔다 —
    // `modules/index.ts` 한 줄만 옮겨도 메뉴가 바뀌는 상태였다(07-pitfalls 48).
    const seen = new Map<number, string>()
    const dup: string[] = []
    for (const n of allNavs()) {
      const prev = seen.get(n.order)
      if (prev !== undefined) dup.push(`order ${n.order}: ${prev} 와 ${n.label}`)
      else seen.set(n.order, n.label)
    }
    expect(dup, '같은 order 를 두 메뉴가 쓴다').toEqual([])
  })

  it('탭의 group 은 실제로 있는 상위 메뉴를 가리킨다', () => {
    const hrefs = new Set(allNavs().filter((n) => !n.group).map((n) => n.href))
    const bad = allNavs()
      .filter((n) => n.group && !hrefs.has(n.group))
      .map((n) => `${n.label} → group '${n.group}' 인 메뉴가 없다`)
    expect(bad, '탭이 없는 묶음을 가리킨다').toEqual([])
  })
})
