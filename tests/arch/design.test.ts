import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

const css = readFileSync('app/globals.css', 'utf8')
const doc = readFileSync('docs/design-system.md', 'utf8')

/** `:root { … }` 안의 --토큰 이름을 모은다. */
function declared(block: string): Set<string> {
  return new Set([...block.matchAll(/--([a-zA-Z0-9-]+)\s*:/g)].map((m) => m[1]!))
}
const rootBlock = css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {')))

describe('디자인 토큰', () => {
  it('쓰는 토큰은 전부 선언되어 있다', () => {
    const used = new Set([...css.matchAll(/var\(--([a-zA-Z0-9-]+)\)/g)].map((m) => m[1]!))
    const have = declared(rootBlock)
    const missing = [...used].filter((t) => !have.has(t))
    // 선언하지 않은 변수는 조용히 투명이 된다 (07-pitfalls 50).
    expect(missing, `선언되지 않은 토큰: ${missing.join(', ')}`).toEqual([])
  })

  it('토큰 블록 밖에 리터럴 색이 없다', () => {
    const outside = css.replace(/:root[^{]*\{[^}]*\}/g, '')
                       .replace(/@media[^{]*\{[\s\S]*?\n\}/g, '')
    // hex 만 보면 rgba()·hsl() 이 빠져나간다 — 그 구멍으로 다크에서 안 보이는 그림자가 남았다(PR #4 C-3).
    const hits = [...outside.matchAll(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(/g)].map((m) => m[0])
    // 리터럴 색은 다크에서 반드시 깨진다.
    expect(hits, `리터럴 색: ${hits.join(', ')}`).toEqual([])
  })

  it('표 머리글을 대문자로 만들지 않는다', () => {
    expect(css).not.toMatch(/text-transform:\s*uppercase/)
  })

  it('design-system.md 가 선언한 토큰과 css 가 같다', () => {
    const inDoc = new Set([...doc.matchAll(/`--([a-zA-Z0-9-]+)`/g)].map((m) => m[1]!))
    const inCss = declared(rootBlock)
    const onlyCss = [...inCss].filter((t) => !inDoc.has(t))
    // 문서와 코드가 어긋나는 것을 아무도 막지 않아 베이지 팔레트가 반년 갔다.
    expect(onlyCss, `문서에 없는 토큰: ${onlyCss.join(', ')}`).toEqual([])
  })
})
