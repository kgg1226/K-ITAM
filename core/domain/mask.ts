// 개인정보 가림 — 즉시 내보내기의 "개인정보 가리기"(03-flows 15 "즉시 내보내기" 의 가림 표, 단계 U-12i).
// 순수 함수다. 글자 단위로 자른다 — 한글 · 영문 · 이모지 모두 한 글자가 하나(Array.from).

const STAR = '*'
/** 이메일 · 아이디에서 남기는 앞 글자 수 */
const KEEP_HEAD = 3
/** 이메일 · 아이디의 가린 부분 — 글자 수를 드러내지 않도록 늘 세 개 */
const HIDDEN = '***'

/**
 * 이름 — 3자 이상은 첫 · 끝 글자만 남기고 가운데를 `*`(`김지원` → `김*원`), 2자는 끝 글자를 `*`(`이산` → `이*`),
 * 1자는 `*`. 앞뒤 빈칸은 떼고 센다. 빈 값은 그대로.
 */
export function maskName(name: string | null | undefined): string | null {
  if (name === null || name === undefined) return null
  const chars = Array.from(name.trim())
  if (chars.length === 0) return ''
  if (chars.length === 1) return STAR
  if (chars.length === 2) return chars[0] + STAR
  return chars[0] + STAR.repeat(chars.length - 2) + chars[chars.length - 1]
}

/**
 * 이메일 · 로그인 아이디 — `@` 가 있으면 앞 3글자 + `***` + `@` 뒤(`jiwon@example.com` → `jiw***@example.com`),
 * 앞이 3자 이하면 그대로 + `***`. `@` 가 없으면 앞 3글자 + `***`. 빈 값은 그대로.
 */
export function maskLogin(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null
  const v = value.trim()
  if (v === '') return ''
  const at = v.lastIndexOf('@')
  const local = at < 0 ? v : v.slice(0, at)
  const domain = at < 0 ? '' : v.slice(at)
  return Array.from(local).slice(0, KEEP_HEAD).join('') + HIDDEN + domain
}
