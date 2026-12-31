// 오류 화면(docs/screens/core-login.md "오류 화면", 03-decisions 13-404 · 리뷰 R-357) — 화면을 조회하지 못한 때(500)의 문구와
// [다시 시도]. 서버 렌더링 오류는 e2e 에서 일으킬 수 없어 오류 경계 컴포넌트를 직접 부른다: [다시 시도] 가 서버 화면을 다시 조회하고
// (router.refresh) 경계를 초기화(reset)하는지, 문구에 오류 내용이 실리지 않는지 본다
import { describe, expect, it, vi } from 'vitest'
import { isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))

const { default: ScreenError } = await import('@/app/[locale]/error')
const { FailedScreen, NotFoundScreen } = await import('@/core/ui/error-screen')

/** 요소 트리에서 그 컴포넌트의 요소를 찾는다 */
function find(node: ReactNode, type: unknown): ReactElement<{ retry: () => void }> | null {
  if (!isValidElement(node)) return null
  if (node.type === type) return node as ReactElement<{ retry: () => void }>
  const kids = (node.props as { children?: ReactNode }).children
  for (const k of Array.isArray(kids) ? kids : [kids]) {
    const hit = find(k, type)
    if (hit) return hit
  }
  return null
}

describe('화면을 조회하지 못함(500)', () => {
  it('제목 · 설명 한 줄 · [다시 시도] 만 그리고 오류 내용은 싣지 않는다', () => {
    const reset = vi.fn()
    const tree = ScreenError({ error: Object.assign(new Error('connect ECONNREFUSED 10.0.0.1:5432'), { digest: 'd1' }), reset })
    const html = renderToStaticMarkup(tree)
    expect(html).toContain('<h1>화면을 표시하지 못했습니다</h1>')
    expect(html).toContain('<p>잠시 뒤 다시 시도하십시오.</p>')
    expect(html).toMatch(/<button type="button" class="btn error-screen__retry">다시 시도<\/button>/)
    expect(html).toContain('<title>화면을 표시하지 못했습니다 · K-ITAM</title>')
    expect(html).not.toMatch(/ECONNREFUSED|10\.0\.0\.1|d1/)
  })

  it('[다시 시도] 는 서버 화면을 다시 조회하고 오류 경계를 초기화한다', () => {
    const reset = vi.fn()
    refresh.mockClear()
    const failed = find(ScreenError({ error: new Error('x'), reset }), FailedScreen)
    expect(failed).not.toBeNull()
    failed!.props.retry()
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(reset).toHaveBeenCalledTimes(1)
  })
})

describe('화면을 찾을 수 없음(404)', () => {
  it('제목과 설명 한 줄만 — 버튼이 없다', () => {
    const html = renderToStaticMarkup(NotFoundScreen())
    expect(html).toContain('<h1>화면을 찾을 수 없습니다</h1>')
    expect(html).toContain('<p>삭제되었거나 볼 수 있는 권한이 없는 화면입니다.</p>')
    expect(html).not.toContain('<button')
  })
})
