/**
 * 입력 글자의 정규화(rulebook 03-service "입력 글자의 정규화", 03-decisions 13-436 · 리뷰 R-395). 화면에 같게 표시되는 글자는 저장 값도
 * 같아야 한다 — 분리형 한글(NFD)은 결합형(NFC)으로, 폭 없는 공백(U+200B) · BOM(U+FEFF) · 방향 표시 · 소프트 하이픈(U+00AD) ·
 * 단어 결합(U+2060)은 삭제, 유니코드의 공백 문자(`\p{Zs}`)는 일반 공백, 줄바꿈이 없는 값의 탭과 연속 공백은 공백 하나(13-441 · 리뷰 R-403).
 *
 * 호출 위치는 네 곳뿐이다: `core/http` `handler()`(요청 본문) · `multi-filter.ts` `queryText`(주소 조건) · `csv/parse.ts` `parseCsv` ·
 * `cleanFileName`(업로드 파일 이름). 모듈이 따로 부르지 않는다. 호환 정규화(NFKC)는 쓰지 않는다 — 전각 문자 · 원문자가 다른 글자가 된다.
 * 폭 없는 결합 문자(U+200C · U+200D)와 줄바꿈은 그대로 두고, 줄바꿈이 있는 값(메모 등)의 탭 · 연속 공백도 그대로 둔다. 비밀번호는 이 경로를 거치지 않는다(Better Auth 경로).
 * 외부 라이브러리를 쓰지 않는다(절대 규칙 5).
 */

/**
 * 삭제할 보이지 않는 글자 — 폭 없는 공백(U+200B) · BOM(U+FEFF) · 방향 표시(U+200E · U+200F · U+202A ~ U+202E · U+2066 ~ U+2069) ·
 * 소프트 하이픈(U+00AD) · 단어 결합(U+2060). 코드 포인트로 적는다(CSV 구조 테스트는 BOM 글자 표기를 CSV 직접 작성으로 본다).
 */
const INVISIBLE = /[\u{200B}\u{FEFF}\u{200E}\u{200F}\u{202A}-\u{202E}\u{2066}-\u{2069}\u{00AD}\u{2060}]/gu
/** 유니코드의 공백 문자(줄바꿈 없는 공백 · 좁은 공백 · 전각 공백 등). 일반 공백(U+0020)도 포함한다 */
const SPACE = /\p{Zs}/gu
/** 줄바꿈이 없는 값에서 하나로 줄일 탭 · 연속 공백 */
const SPACE_RUN = /[ \t]+/g

/** 글자 하나를 정규화한다 */
export function normalizeText(s: string): string {
  const out = s.replace(INVISIBLE, '').replace(SPACE, ' ').normalize('NFC')
  return /[\n\r]/.test(out) ? out : out.replace(SPACE_RUN, ' ')
}

/**
 * JSON 값의 모든 문자열(객체의 키 포함)을 정규화한 사본. 바뀐 글자가 없으면 같은 값을 돌려준다 — 호출한 쪽이 `===` 로 변화를 안다.
 * 깊이 64 를 넘는 값은 그대로 둔다(`hasBadText` 와 같은 상한).
 */
export function normalizeJson(v: unknown, depth = 0): unknown {
  if (depth > 64) return v
  if (typeof v === 'string') return normalizeText(v)
  if (Array.isArray(v)) {
    let changed = false
    const out = v.map((x) => {
      const y = normalizeJson(x, depth + 1)
      if (y !== x) changed = true
      return y
    })
    return changed ? out : v
  }
  if (v !== null && typeof v === 'object') {
    let changed = false
    const out: Record<string, unknown> = {}
    for (const [k, x] of Object.entries(v)) {
      const nk = normalizeText(k)
      const y = normalizeJson(x, depth + 1)
      if (nk !== k || y !== x) changed = true
      out[nk] = y
    }
    return changed ? out : v
  }
  return v
}

/** 저장할 파일 이름의 최대 글자 수 */
export const FILE_NAME_MAX = 200

/**
 * 업로드한 파일의 저장 이름 — 경로와 제어 문자를 삭제하고 정규화한 뒤, 200자를 넘으면 확장자를 유지하고 이름을 자른다. 형식 판정이
 * 확장자로 하므로 자를 때 확장자를 잃으면 "받지 않는 형식" 이 된다(R-395). 남는 글자가 없으면 `fallback`.
 */
export function cleanFileName(name: string, fallback = 'file'): string {
  // eslint-disable-next-line no-control-regex
  const base = normalizeText(name.split(/[\\/]/).pop() ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim()
  if (!base) return fallback
  if (base.length <= FILE_NAME_MAX) return base
  const ext = /\.[A-Za-z0-9]{1,10}$/.exec(base)?.[0] ?? ''
  let head = base.slice(0, FILE_NAME_MAX - ext.length)
  // 자른 끝이 짝을 이루는 글자(이모지 등)의 앞 절반이면 함께 뺀다 — 깨진 UTF-16 은 PostgreSQL 이 거부한다
  if (/[\uD800-\uDBFF]$/.test(head)) head = head.slice(0, -1)
  return head.trimEnd() + ext
}
