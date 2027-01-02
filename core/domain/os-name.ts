// 입력한 OS 표기의 대조와 화면 표기(docs/flows/eol.md "입력한 표기의 대조" · docs/screens/eol.md "OS 표기", 03-decisions 13-417 · 리뷰 R-372).
// **순수 함수다** — DB · 외부 라이브러리를 import 하지 않는다(절대 규칙 5).
//
// 자산의 OS 세 칸과 `hw_support.maxOs` 는 직접 입력하거나 CSV 로 가져온 값이다. 수집한 종료일 표(`os_eol`)와 비교하기 전에
// 양쪽을 이 규칙으로 통일한다. **저장된 값은 변경하지 않는다** — 자산 이력과 `eol_review` 의 스냅샷이 저장된 값을 비교한다.

/** 수집한 에디션 값(endoflife.date 릴리스 이름의 접미사). 이 다섯은 그대로 쓴다 */
export const OS_EDITIONS = ['w', 'e', 'e-lts', 'iot-lts', 'iot'] as const
export type OsEdition = (typeof OS_EDITIONS)[number]

/** 입력 이름 → 수집한 에디션 값. Home · Pro 계열은 `w`, Enterprise · Education 계열은 `e`(13-417 ①) */
const EDITION_ALIAS: Readonly<Record<string, OsEdition>> = {
  home: 'w', pro: 'w', 'pro education': 'w', 'pro for workstations': 'w',
  enterprise: 'e', education: 'e', 'iot enterprise': 'e',
}

export type OsKey = { product: string; release: string; edition: string }

const words = (v: string) => v.trim().toLowerCase().replace(/\s+/g, ' ')

/** macOS 는 주 버전만 쓴다 — `14.6` → `14`, 10.x 는 두 자리 `10.15.7` → `10.15`(`osFieldsOf` 와 같은 규칙) */
function macRelease(r: string): string {
  const m = /^(\d+)(?:\.(\d+))?(?:\.\d+)*$/.exec(r)
  if (!m) return r
  return m[1] === '10' && m[2] ? `10.${m[2]}` : m[1]!
}

/** 숫자로 시작하는 낱말 — 버전(`11` · `24h2` · `14.6` · `22.04`) */
const isVersionWord = (w: string) => /^\d/.test(w)

/** Ubuntu 는 앞의 두 자리만 — `20.04.6` → `20.04`. `LTS` 는 부르는 쪽이 이미 뺐다 */
function ubuntuRelease(r: string): string {
  const m = /^(\d+\.\d+)(?:\.\d+)*$/.exec(r)
  return m ? m[1]! : r
}

/**
 * 세 칸을 비교용 열쇠로 통일한다.
 * - 제품: 소문자. 앞의 `Microsoft` 는 뺀다. 제품 칸에 버전이 함께 있으면(`Windows 11`) 뒷부분을 릴리스 앞으로 옮긴다.
 *   두 칸에 같은 주 버전이 있으면(`Windows 11` + `11 24H2`) 한 번만 쓴다.
 * - 릴리스: 소문자, 공백 → 하이픈(`11 24H2` → `11-24h2`). macOS 는 별칭을 빼고 주 버전만, Ubuntu 는 `LTS` 를 빼고 앞의 두 자리만.
 * - 에디션: 이름(`Pro` · `Enterprise` …) → 수집한 값(`w` · `e`). 수집한 값은 그대로, 모르는 값은 소문자로만 바꿔 둔다.
 *   Windows 의 제품 칸에 에디션 이름이 있으면 릴리스에서 빼고, 에디션 칸이 비었을 때만 에디션으로 쓴다.
 *   `LTSC` 가 들어 있으면 종료일이 달라 이 변환을 하지 않는다(flows/eol "입력한 표기의 대조", 13-419).
 */
export function normalizeOs(product: string | null | undefined, release: string | null | undefined, edition?: string | null): OsKey {
  let [head = '', ...rest] = words(product ?? '').split(' ')
  if (head === 'microsoft' && rest.length > 0) [head = '', ...rest] = rest
  let relWords = words(release ?? '').split(' ').filter(Boolean)
  let ed = words(edition ?? '')

  if (head === 'windows' && ![...rest, ...relWords].some((w) => w.includes('ltsc'))) {
    const named = rest.filter((w) => !isVersionWord(w)).join(' ')
    const alias = EDITION_ALIAS[named]
    if (named && alias) {
      rest = rest.filter(isVersionWord)
      if (!ed) ed = named
    }
  }
  if (head === 'macos') {
    rest = rest.filter(isVersionWord)
    relWords = relWords.filter(isVersionWord)
  }
  if (head === 'ubuntu') {
    rest = rest.filter((w) => w !== 'lts')
    relWords = relWords.filter((w) => w !== 'lts')
  }
  // 두 칸에 같은 주 버전 — `Windows 11` + `11 24H2` · `11-24H2`, `macOS 14` + `14.6`
  const last = rest.at(-1)
  const first = relWords[0]
  if (last && first && isVersionWord(last) && (first === last || first.startsWith(`${last}.`) || first.startsWith(`${last}-`))) rest = rest.slice(0, -1)

  const rel = [...rest, ...relWords].join(' ').replace(/[\s-]+/g, '-')
  return {
    product: head,
    release: head === 'macos' ? macRelease(rel) : head === 'ubuntu' ? ubuntuRelease(rel) : rel,
    edition: (OS_EDITIONS as readonly string[]).includes(ed) ? ed : EDITION_ALIAS[ed] ?? ed,
  }
}

/** 수집한 에디션 값인가 — 아니면(빈 값 · 모르는 이름) 그 릴리스의 가장 이른 종료일을 쓴다(flows/eol "에디션을 모를 때") */
export const isOsEdition = (v: string): v is OsEdition => (OS_EDITIONS as readonly string[]).includes(v)

/**
 * 상위 OS 한 칸(`windows 11 23h2` · `Windows 11 23H2` · `windows 11-23h2`)을 제품과 릴리스로 나눈 뒤 같은 규칙으로 통일한다.
 * 에디션은 적지 않는다 — 올릴 수 있는 한계는 하드웨어의 성질이다. 제품과 릴리스가 둘 다 없으면 null
 */
export function splitMaxOs(raw: string | null | undefined): { product: string; release: string } | null {
  const k = normalizeOs(raw, '')
  return k.product && k.release ? { product: k.product, release: k.release } : null
}

/** 화면에 쓰는 제품 이름. 이 셋만 수집한다(core/app/eol PRODUCTS) */
const PRODUCT_NAME: Readonly<Record<string, string>> = { windows: 'Windows', macos: 'macOS', ubuntu: 'Ubuntu' }

/** 버전 글자 — `11-24h2` → `11 24H2`. 숫자 · 점만이면 그대로. OS 선택지(os-choice)도 같은 이름을 쓴다 */
export const versionText = (release: string) => release.split('-').map((p) => p.toUpperCase()).join(' ')

/** 제품의 화면 이름 — 모르는 제품이면 null */
export const productName = (product: string): string | null => PRODUCT_NAME[product] ?? null

export type OsView = {
  /** 주 표시 — "Windows 11 24H2" · "macOS 14" · "Ubuntu 24.04". 해석할 수 없으면 입력한 값 그대로 */
  name: string
  /** 이름 아래 보조 글자의 에디션 — 수집한 값일 때만. 화면 글은 부르는 쪽이 locale 로 바꾼다 */
  edition: OsEdition | null
}

/**
 * 화면 표기(screens/eol "OS 표기"). 릴리스를 앞세우고 에디션은 보조로 둔다.
 * 모르는 제품 · 빈 릴리스는 해석할 수 없는 값이라 입력한 값을 그대로 잇는다.
 */
export function osView(product: string | null | undefined, release: string | null | undefined, edition?: string | null): OsView {
  const raw = [product, release, edition].map((v) => (v ?? '').trim()).filter(Boolean).join(' ')
  const k = normalizeOs(product, release, edition)
  const name = PRODUCT_NAME[k.product]
  if (!name || !k.release) return { name: raw, edition: null }
  return { name: `${name} ${versionText(k.release)}`, edition: isOsEdition(k.edition) ? k.edition : null }
}

/** 상위 OS 한 칸의 표기 — 해석할 수 없으면 입력한 값 그대로 */
export function maxOsView(raw: string | null | undefined): string | null {
  if (!raw) return null
  const p = splitMaxOs(raw)
  return p ? osView(p.product, p.release).name : raw
}

/**
 * macOS 의 별칭 — 수집한 라벨 `14 Sonoma` 에서 릴리스 뒤의 글자. 없으면 null(화면은 title 로만 쓴다)
 */
export function osAlias(product: string, release: string, label: string | null | undefined): string | null {
  if (product !== 'macos' || !label) return null
  const t = label.trim()
  if (!t.startsWith(release)) return null
  const alias = t.slice(release.length).trim().replace(/^['"]|['"]$/g, '')
  return alias || null
}
