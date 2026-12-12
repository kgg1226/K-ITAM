import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { screenSources } from './source-text'

/**
 * 한 화면 안의 상자(03-decisions 13-63 · 13-117 · 13-118, 리뷰 R-47 — rulebook 04-ui "한 화면 안의 상자").
 *
 * - 요약은 **요약 띠** 하나(`core/ui/summary-band.tsx`) — 예전 요약 카드 조각(`SummaryCards`)이 다시 생기지 않는다.
 * - 거르기는 **필터 줄** 하나(`core/ui/filter-bar.tsx`) — 화면이 거르기 폼(`AutoFilter`)을 따로 그리지 않는다.
 *   화면마다 테두리를 주던 거르기 상자 클래스가 화면 코드에도 CSS 에도 남지 않는다.
 * - 계정 목록에는 요약 띠가 없다(13-117 — 필터 버튼과 같은 숫자 · 같은 기준).
 *
 * 화면 모양 자체(줄바꿈 · 720px 접기 · 390px 가로 넘침 없음)는 `e2e/list-boxes.spec.ts` 가 본다.
 */

const ROOT = join(__dirname, '..', '..')
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8')

/** 예전 화면마다의 테두리 거르기 상자 · 숫자 상자 · 요약 카드 클래스 */
const OLD_BOXES = [
  'summary-cards', 'summary-card',
  'assets__filter', 'software__filter', 'contracts__filter', 'costs__filter', 'changes__filter', 'people__filter', 'attr-def__pick',
  'costs__totals', 'eol__stats',
]

describe('한 화면 안의 상자 — 요약 띠 · 필터 줄(리뷰 R-47)', () => {
  const sources = screenSources()

  it('요약 카드 조각이 없고, 아무도 그 이름을 쓰지 않는다', () => {
    expect(existsSync(join(ROOT, 'core/ui/summary-card.tsx'))).toBe(false)
    const users = sources.filter((s) => /\bSummaryCards?\b|summary-card['"]/.test(s.text)).map((s) => s.file)
    expect(users).toEqual([])
  })

  it('거르기 폼(AutoFilter)은 필터 줄 조각 안에서만 그린다 — 화면이 테두리 상자를 따로 만들지 않게', () => {
    const users = sources
      .filter((s) => /<AutoFilter\b/.test(s.text))
      .map((s) => s.file)
    expect(users).toEqual(['core/ui/filter-bar.tsx'])
  })

  it('예전 상자 클래스가 화면 코드 · CSS 어디에도 남지 않는다', () => {
    const css = read('app/globals.css')
    const left: string[] = []
    for (const cls of OLD_BOXES) {
      const re = new RegExp(`(^|[^a-z0-9_-])${cls.replace(/[-_]/g, (c) => `\\${c}`)}(?![a-z0-9_-])`)
      for (const s of sources) if (re.test(s.text)) left.push(`${s.file}: ${cls}`)
      if (new RegExp(`\\.${cls.replace(/[-_]/g, (c) => `\\${c}`)}(?![a-z0-9_-])`).test(css)) left.push(`app/globals.css: .${cls}`)
    }
    expect(left).toEqual([])
  })

  it('계정 목록에는 요약 띠가 없다 — 회수 대상 · 전체는 필터 버튼이 같은 숫자를 보인다(13-117)', () => {
    const page = sources.find((s) => s.file === 'modules/account/pages/account-list.tsx')!
    expect(page.text).not.toMatch(/SummaryBand/)
    expect(page.text).toMatch(/<FilterBar\b/)
  })

  // 보안 지원 종료는 요약 띠 대신 칸 넷이다(03-decisions 13-193 ②, screens "표기 다듬기")
  // 소프트웨어 현황은 인포그래픽형 세 카드로 바꾸었다(리뷰 R-154, 03-decisions 13-234)
  it('요약 띠를 쓰는 화면 — 로그인 이력 · 비용·계약 목록과 계약 상세의 합계', () => {
    const users = sources.filter((s) => /<SummaryBand\b/.test(s.text)).map((s) => s.file).sort()
    expect(users).toEqual([
      'modules/cost/pages/contract-detail.tsx',
      'modules/cost/pages/cost-dashboard.tsx',
      'modules/ip-guard/pages/login-log.tsx',
    ])
  })

  it('상세는 정보 상자 하나 — 자산 · 계약 상세의 카드 여럿이 한 상자의 구획이다(13-63 원칙 ④ · 13-120, 리뷰 R-47 ②)', () => {
    for (const file of ['modules/lifecycle/pages/asset-detail.tsx', 'modules/cost/pages/contract-detail.tsx']) {
      const text = sources.find((s) => s.file === file)!.text
      expect(text.match(/\binfo-box\b/g), file).toHaveLength(1)
    }
    // 계약 상세에는 변경 이력을 더하지 않는다(13-120)
    const contract = sources.find((s) => s.file === 'modules/cost/pages/contract-detail.tsx')!.text
    expect(contract).not.toMatch(/listChanges|change-log|ChangeHistory/)
  })
})
