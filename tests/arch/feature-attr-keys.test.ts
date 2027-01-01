import { describe, expect, it } from 'vitest'
import { FEATURE_ATTR_KEYS } from '@/core/domain/feature-attr-keys'
import { DOMAIN_KEYS } from '@/core/domain/domain-check'
import { screenSources } from './source-text'

/**
 * 속성 삭제 확인 창의 둘째 줄("알림 · 점검에서도 제외됩니다")이 보는 키 목록(`core/domain/feature-attr-keys.ts`)과
 * 기능이 속성 정의로 대상을 고르는 코드의 키가 같은지 대조한다(confirm-0101 "영향의 집계", 03-decisions 13-431 · 리뷰 R-389).
 * 대상을 고르는 코드는 `listClassIdsWithAttrIn(키)` · 도메인 자동 확인(`DOMAIN_KEYS`) · 클라우드 연결(`RESOURCE_ID_KEY`) 세 가지다.
 * 새 기능이 속성 키로 대상을 고르면서 목록에 더하지 않으면 실패한다.
 */
describe('기능이 사용하는 속성 키 목록', () => {
  const sources = screenSources((_file, raw) => /listClassIdsWithAttrIn|RESOURCE_ID_KEY/.test(raw))
  // 키 상수는 다른 파일(rules.ts 등)에 있을 수 있어 속성 키 상수를 적은 파일 전체에서 찾는다
  const all = screenSources((_file, raw) => /const [A-Z_]+_KEYS?\s*=/.test(raw)).map((s) => s.text).join('\n')

  /** `const 이름 = '키'` 또는 `const 이름 = ['키', …]` 를 파일 안에서 찾는다 */
  function resolve(expr: string): string[] {
    const lit = /^'([a-z_]+)'$/.exec(expr)
    if (lit) return [lit[1]!]
    const idx = /^([A-Z_]+)\[(\d)\]$/.exec(expr)
    const name = idx ? idx[1]! : expr
    const m = new RegExp(`const ${name}\\s*=\\s*(\\[[^\\]]*\\]|'[a-z_]+')`).exec(all)
    if (!m) return []
    const values = [...m[1]!.matchAll(/'([a-z_]+)'/g)].map((x) => x[1]!)
    return idx ? [values[Number(idx[2])]!].filter(Boolean) : values
  }

  const used = new Set<string>([...DOMAIN_KEYS, ...resolve('RESOURCE_ID_KEY')])
  const unresolved: string[] = []
  for (const { file, text } of sources) {
    for (const m of text.matchAll(/listClassIdsWithAttrIn\(\s*([^,)\s]+)/g)) {
      if (file.endsWith('classification/reads.ts')) continue // 정의하는 곳
      const keys = resolve(m[1]!)
      if (keys.length === 0) unresolved.push(`${file}: ${m[1]}`)
      keys.forEach((k) => used.add(k))
    }
  }

  it('대상을 고르는 코드의 키를 모두 읽었다', () => {
    expect(unresolved).toEqual([])
    expect(used.size).toBeGreaterThan(5)
  })

  it('목록과 코드의 키가 같다', () => {
    expect([...used].sort()).toEqual([...FEATURE_ATTR_KEYS].sort())
  })
})
