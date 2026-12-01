// 의견의 GitHub 이슈 본문 거름(03-decisions 13-111, 03-flows 24 "거름", 리뷰 R-46). 순수 함수 — 외부 라이브러리를 쓰지 않는다(절대 규칙 5).
//
// 공개 저장소에 한 번 올라간 글은 고쳐도 수정 기록에 남는다. 그래서 **덜 지우는 쪽보다 더 지우는 쪽**을 고른다 —
// 이메일은 꼴로, 이름 · 자산번호 · 시리얼은 원장에 있는 값과 맞대어 바꾼다. 원장 목록은 서버에서만 읽고 넘긴다(화면에 가지 않는다).

/** 바꿔 넣는 말. 06-glossary "의견" — "가림" */
export const REDACT_MARK = { name: '[이름]', email: '[이메일]', assetNo: '[자산번호]', serial: '[시리얼]' } as const

/** 이보다 짧은 값은 맞대지 않는다 — 한 글자 이름 · 시리얼이 보통 글자를 모두 지운다(13-111 "2글자 이상") */
export const REDACT_MIN_LENGTH = 2

/** 원장에서 읽은 맞댈 값 — 임직원 · 로그인 계정 이름, 자산번호, 시리얼(재직 · 퇴사 · 폐기 모두) */
export type RedactWords = {
  names: readonly string[]
  assetNos: readonly string[]
  serials: readonly string[]
}

/** 거른 글과 바꾼 곳의 수. 무엇을 가렸는지(값)는 돌려주지 않는다 — 화면 · 로그로 새지 않게 */
export type Redacted = { text: string; count: number }

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g

function escape(word: string): string {
  return word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

type Matcher = { re: RegExp | null; markOf: Map<string, string> }

/**
 * 맞댈 값으로 찾는 식 하나를 만든다. **긴 값이 먼저**다 — "김민" 과 "김민수" 가 함께 있으면 "김민수" 를 통째로 바꾼다.
 * 같은 값이 둘 이상의 갈래에 있으면 자산번호 → 시리얼 → 이름 순으로 앞의 것을 쓴다. 영문은 대소문자를 가리지 않는다.
 */
export function redactMatcher(words: RedactWords): Matcher {
  const markOf = new Map<string, string>()
  const add = (list: readonly string[], mark: string) => {
    for (const raw of list) {
      const w = raw.trim()
      if (w.length < REDACT_MIN_LENGTH) continue
      const key = w.toLowerCase()
      if (!markOf.has(key)) markOf.set(key, mark)
    }
  }
  add(words.assetNos, REDACT_MARK.assetNo)
  add(words.serials, REDACT_MARK.serial)
  add(words.names, REDACT_MARK.name)
  if (markOf.size === 0) return { re: null, markOf }
  const sorted = [...markOf.keys()].sort((a, b) => b.length - a.length || a.localeCompare(b))
  return { re: new RegExp(sorted.map(escape).join('|'), 'gi'), markOf }
}

/** 글 하나를 거른다. 이메일 → 원장 값 순서 — 이메일 안의 이름을 먼저 지우면 이메일 꼴이 깨져 남는다 */
export function redactWith(text: string, m: Matcher): Redacted {
  let count = 0
  let out = text.replace(EMAIL, () => {
    count++
    return REDACT_MARK.email
  })
  if (m.re) {
    out = out.replace(m.re, (hit) => {
      count++
      return m.markOf.get(hit.toLowerCase()) ?? REDACT_MARK.name
    })
  }
  return { text: out, count }
}

/** 글 하나를 원장 목록으로 거른다 — 여러 글을 거를 때는 `redactMatcher` 를 한 번 만들어 `redactWith` 로 */
export function redactText(text: string, words: RedactWords): Redacted {
  return redactWith(text, redactMatcher(words))
}
