// OS 선택지와 입력 폼의 상태(docs/flows/eol.md "OS 선택지" · docs/screens/lifecycle.md "OS 선택", 03-decisions 13-450 · 리뷰 R-420).
// **순수 함수다** — DB · 외부 라이브러리를 import 하지 않는다(절대 규칙 5). 선택지의 원본은 `core/app/eol` 의 `listOsChoices` 가 읽는다.

import { WINDOWS_BUILDS } from './endpoint/parse'
import { normalizeOsDetail } from './asset/os-detail'
import { OS_EDITIONS, isOsEdition, normalizeOs, productName, versionText, type OsEdition } from './os-name'

/** 종료일 표(`os_eol`)의 한 행에서 선택지에 쓰는 세 칸 */
export type OsChoiceRow = { product: string; release: string; edition: string }

export type OsVersionChoice = {
  /** 저장하는 값 — `11-24h2` */
  release: string
  /** 화면 이름 — "11 24H2" */
  name: string
  /** 이 버전의 행에 있는 에디션 코드. 비었으면 에디션 구분이 없는 버전이다(에디션 칸을 표시하지 않는다) */
  editions: OsEdition[]
}

export type OsProductChoice = { product: string; name: string; versions: OsVersionChoice[] }

/** 제품 순서(flows/eol "OS 선택지") — 표에 릴리스가 있는 제품만 */
const PRODUCT_ORDER = ['windows', 'macos', 'ubuntu'] as const

/** 점으로 나눈 숫자 비교 — `10.15` < `11`, `22.04` < `24.04`. 숫자가 아니면 null */
function dotted(v: string): number[] | null {
  return /^\d+(?:\.\d+)*$/.test(v) ? v.split('.').map(Number) : null
}

function cmpNums(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0)
    if (d !== 0) return d
  }
  return 0
}

/**
 * 연도 버전 → 연 · 월의 수(yy × 100 + mm). `24h2` → 2412, `26h1` → 2606, `2004` → 2004, `1607` → 1607. 해석할 수 없으면 null.
 * 글자 순서로 정렬하면 2004(2020년 4월)가 20H2 보다 앞에 표시된다
 */
function yearVersion(v: string): number | null {
  const h = /^(\d{2})h([12])$/.exec(v)
  if (h) return Number(h[1]) * 100 + (h[2] === '1' ? 6 : 12)
  const m = /^(\d{2})(\d{2})$/.exec(v)
  return m ? Number(m[1]) * 100 + Number(m[2]) : null
}

/** 릴리스 비교 — 양수면 a 가 최신. 주 버전 → 연도 버전 순서로 비교하고, 해석할 수 없는 부분은 글자 순서 */
export function compareRelease(a: string, b: string): number {
  const [amaj = '', ...arest] = a.split('-')
  const [bmaj = '', ...brest] = b.split('-')
  const an = dotted(amaj)
  const bn = dotted(bmaj)
  if (an && bn) {
    const d = cmpNums(an, bn)
    if (d !== 0) return d
  } else if (amaj !== bmaj) return an ? 1 : bn ? -1 : amaj.localeCompare(bmaj)
  const ay = yearVersion(arest.join('-'))
  const by = yearVersion(brest.join('-'))
  if (ay !== null && by !== null) return ay - by
  if (ay !== null || by !== null) return ay !== null ? 1 : -1
  return arest.join('-').localeCompare(brest.join('-'))
}

/** 종료일 표의 행 → 선택지. 버전은 최신부터, 에디션은 수집한 값의 순서(OS_EDITIONS)다. 종료일은 쓰지 않는다 */
export function buildOsChoices(rows: readonly OsChoiceRow[]): OsProductChoice[] {
  const out: OsProductChoice[] = []
  for (const product of PRODUCT_ORDER) {
    const byRelease = new Map<string, Set<string>>()
    for (const r of rows) {
      if (r.product !== product || !r.release) continue
      const set = byRelease.get(r.release) ?? new Set<string>()
      if (r.edition) set.add(r.edition)
      byRelease.set(r.release, set)
    }
    if (byRelease.size === 0) continue
    const versions = [...byRelease.entries()]
      .map(([release, eds]) => ({
        release,
        name: versionText(release),
        editions: OS_EDITIONS.filter((e) => eds.has(e)),
      }))
      .sort((x, y) => compareRelease(y.release, x.release))
    out.push({ product, name: productName(product) ?? product, versions })
  }
  return out
}

/**
 * 상세 버전 → 버전(flows/eol "상세 버전 → 버전"). Windows 는 빌드 번호 표, macOS 는 주 버전(10.x 는 두 자리), Ubuntu 는 앞의 두 자리.
 * 변환할 수 없으면 null — 선택지에 있는지는 부르는 쪽이 본다
 */
export function releaseOfDetail(product: string, detail: string): string | null {
  const v = normalizeOsDetail(product, detail)
  if (!v) return null
  if (product === 'windows') {
    const m = /^(\d+)(?:\.\d+)?$/.exec(v)
    return m ? WINDOWS_BUILDS[m[1]!] ?? null : null
  }
  if (product === 'macos') {
    const m = /^(\d+)(?:\.(\d+))?/.exec(v)
    if (!m) return null
    return m[1] === '10' && m[2] ? `10.${m[2]}` : m[1]!
  }
  if (product === 'ubuntu') {
    const m = /^(\d+\.\d+)/.exec(v)
    return m ? m[1]! : null
  }
  return null
}

// ── 폼의 상태 ──────────────────────────────────────────

/**
 * 세 칸의 상태. `pick` 은 선택 칸(값은 저장 형식의 코드), `free` 는 직접 입력(입력한 글자 그대로).
 * `auto` 는 버전을 상세 버전으로 자동 선택했는지("자동" 태그), `manual` 은 이 화면에서 버전을 직접 선택했는지다 —
 * 직접 선택한 뒤에는 상세 버전을 변경해도 버전을 변경하지 않는다. 저장된 버전은 직접 선택한 값으로 처리하지 않는다
 */
export type OsPick = {
  mode: 'pick' | 'free'
  product: string
  release: string
  edition: string
  auto: boolean
  manual: boolean
  /** 이 화면에서 선택했다가 변경한 OS 의 값 — 그 OS 를 다시 선택하면 다시 표시한다(screens/lifecycle "OS 선택") */
  kept?: Readonly<Record<string, KeptOs>>
}

/** 다른 OS 로 변경하기 전의 버전 · 에디션 · 상세 버전 */
export type KeptOs = { release: string; edition: string; detail: string; auto: boolean; manual: boolean }

export const EMPTY_OS: OsPick = { mode: 'pick', product: '', release: '', edition: '', auto: false, manual: false }

export type StoredOs = { osProduct: string | null; osRelease: string | null; osEdition: string | null }

const productOf = (choices: readonly OsProductChoice[], product: string) => choices.find((c) => c.product === product) ?? null
export const versionOf = (choices: readonly OsProductChoice[], product: string, release: string) =>
  productOf(choices, product)?.versions.find((v) => v.release === release) ?? null

/**
 * 수정 화면을 열 때(flows/eol "수정 화면을 열 때") — 저장된 값을 "입력한 표기의 대조" 규칙으로 변환해 해당하는 항목을 선택한다.
 * 제품이나 버전이 선택지에 없거나 에디션을 해석할 수 없으면 직접 입력 상태로 열고 값을 유지한다
 */
export function openOs(choices: readonly OsProductChoice[], stored: StoredOs): OsPick {
  const raw = { product: stored.osProduct ?? '', release: stored.osRelease ?? '', edition: stored.osEdition ?? '' }
  if (!raw.product.trim() && !raw.release.trim() && !raw.edition.trim()) return EMPTY_OS
  const free: OsPick = { mode: 'free', ...raw, auto: false, manual: false }
  const k = normalizeOs(raw.product, raw.release, raw.edition)
  const p = productOf(choices, k.product)
  if (!p) return free
  if (!k.release) return raw.edition.trim() ? free : { ...EMPTY_OS, product: p.product }
  const v = p.versions.find((x) => x.release === k.release)
  if (!v) return free
  // 에디션 구분이 없는 버전은 적은 에디션을 무시한다(판정과 같다 — flows/eol "입력한 표기의 대조")
  if (v.editions.length === 0) return { ...EMPTY_OS, product: p.product, release: v.release }
  if (!k.edition) return { ...EMPTY_OS, product: p.product, release: v.release }
  if (isOsEdition(k.edition) && v.editions.includes(k.edition)) return { ...EMPTY_OS, product: p.product, release: v.release, edition: k.edition }
  return free
}

/** 상세 버전을 입력 · 삭제했을 때. 직접 선택한 버전은 유지하고, 변환할 수 없으면 현재 버전을 유지한다 */
export function withDetail(choices: readonly OsProductChoice[], s: OsPick, detail: string): OsPick {
  if (s.mode !== 'pick' || !s.product) return s
  if (!detail.trim()) return { ...s, auto: false }
  if (s.manual) return s
  const r = releaseOfDetail(s.product, detail)
  const v = r ? versionOf(choices, s.product, r) : null
  if (!v) return { ...s, auto: false }
  return { ...s, release: v.release, edition: v.editions.includes(s.edition as OsEdition) ? s.edition : '', auto: true }
}

/** OS 를 선택했을 때 — 버전과 에디션을 비우고 상세 버전으로 다시 선택한다. `''` 은 "—" */
export function withProduct(choices: readonly OsProductChoice[], product: string, detail: string): OsPick {
  return withDetail(choices, { ...EMPTY_OS, product }, detail)
}

/**
 * OS 선택 칸에서 목록의 OS 나 "—" 를 선택했을 때(screens/lifecycle "OS 선택"). 선택한 OS 나 직접 입력한 OS 를 다른 OS 로 변경하면
 * 상세 버전 · 버전 · 에디션을 함께 비우고 "자동" 태그를 삭제한다 — 비우지 않으면 Windows 의 빌드 번호가 Ubuntu 자산에 저장된다.
 * 같은 화면에서 이전 OS 를 다시 선택하면 그 OS 에 있던 값(입력한 상세 버전 포함)을 다시 표시한다.
 * OS 가 "—" 일 때 입력한 상세 버전과, 직접 입력한 OS 이름이 선택한 OS 와 같을 때(저장된 에디션을 해석하지 못해 직접 입력으로 열린 자산)의
 * 상세 버전은 유지하고 그 값으로 버전을 선택한다
 */
export function switchProduct(
  choices: readonly OsProductChoice[], s: OsPick, product: string, detail: string,
): { pick: OsPick; detail: string } {
  const kept = keep(s, detail)
  const sameFree = s.mode === 'free' && !!product && normalizeOs(s.product, '', '').product === product
  if (sameFree) return { pick: { ...withProduct(choices, product, detail), kept }, detail }
  const back = product ? kept[product] : undefined
  if (back) {
    const { detail: d, ...rest } = back
    return { pick: { mode: 'pick', product, ...rest, kept }, detail: d }
  }
  const clear = s.mode === 'free' || !!s.product
  const next = clear ? '' : detail
  return { pick: { ...withProduct(choices, product, next), kept }, detail: next }
}

/** 목록에서 선택한 OS 의 지금 값을 남긴다 — 다른 OS · 직접 입력으로 변경한 뒤 다시 선택하면 표시한다 */
function keep(s: OsPick, detail: string): Record<string, KeptOs> {
  const kept: Record<string, KeptOs> = { ...(s.kept ?? {}) }
  if (s.mode === 'pick' && s.product) kept[s.product] = { release: s.release, edition: s.edition, detail, auto: s.auto, manual: s.manual }
  return kept
}

/** 버전을 직접 선택했을 때 — "자동" 태그를 삭제하고, 그 버전에 없는 에디션은 비운다 */
export function withRelease(choices: readonly OsProductChoice[], s: OsPick, release: string): OsPick {
  const v = versionOf(choices, s.product, release)
  const edition = v && v.editions.includes(s.edition as OsEdition) ? s.edition : ''
  return { ...s, release, edition, auto: false, manual: true }
}

/**
 * 직접 입력으로 바꿀 때 — 버전 · 에디션 · 상세 버전은 이미 선택한 값을 유지하고 OS 이름은 비운다.
 * 목록에서 선택했던 값은 남겨 두어 그 OS 를 다시 선택하면 표시한다
 */
export const toFree = (s: OsPick, detail = ''): OsPick => ({ ...s, mode: 'free', product: '', auto: false, manual: false, kept: keep(s, detail) })

/**
 * 선택한 버전과 상세 버전이 다르면 상세 버전이 가리키는 버전(주황색 한 줄 "상세 버전은 11 24H2의 번호입니다.").
 * 같거나 변환할 수 없으면 null. 저장은 허용한다
 */
export function detailMismatch(choices: readonly OsProductChoice[], s: OsPick, detail: string): OsVersionChoice | null {
  if (s.mode !== 'pick' || !s.product || !s.release || !detail.trim()) return null
  const r = releaseOfDetail(s.product, detail)
  if (!r || r === s.release) return null
  return versionOf(choices, s.product, r)
}

/** 에디션 칸을 표시하는가 — 직접 입력은 항상, 선택은 버전을 선택했으면 그 버전, 아니면 제품의 어느 버전에든 에디션이 있을 때 */
export function showsEdition(choices: readonly OsProductChoice[], s: OsPick): boolean {
  if (s.mode === 'free' || !s.product) return true
  if (s.release) return (versionOf(choices, s.product, s.release)?.editions.length ?? 0) > 0
  return (productOf(choices, s.product)?.versions ?? []).some((v) => v.editions.length > 0)
}

const val = (v: string) => v.trim() || null

/**
 * 저장할 세 칸(flows/eol "저장" · "OS 를 변경하지 않은 저장"). 연 상태에서 바뀌지 않았으면 **저장된 글자를 그대로** 보낸다 —
 * `Pro` 를 `w` 로 변환해 저장하면 교체 판정의 확인 기록과 글자가 달라져 "재확인 필요" 로 표시된다
 */
export function osSubmit(opened: OsPick, now: OsPick, stored: StoredOs): StoredOs {
  const same = opened.mode === now.mode && opened.product === now.product && opened.release === now.release && opened.edition === now.edition
  if (same) return { osProduct: val(stored.osProduct ?? ''), osRelease: val(stored.osRelease ?? ''), osEdition: val(stored.osEdition ?? '') }
  return { osProduct: val(now.product), osRelease: val(now.release), osEdition: val(now.edition) }
}

/** 설치 가능한 최신 OS 한 칸의 값(flows/eol "저장") — `windows 11-24h2`. 직접 입력은 두 칸을 공백으로 잇는다 */
export function maxOsOf(product: string, release: string): string {
  return [product.trim(), release.trim()].filter(Boolean).join(' ')
}

