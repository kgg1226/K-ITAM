import { describe, expect, it } from 'vitest'
import { screenSources } from './source-text'

/**
 * 저장한 뒤의 화면(rulebook 04-ui "저장한 뒤의 화면" · 리뷰 R-413). 뒤로 가기는 이전에 받은 화면을 서버에 요청하지 않고 표시한다.
 * 그래서 저장 요청(POST · PUT · PATCH · DELETE)을 보내는 클라이언트 파일은 `router.refresh()` 를 호출하거나
 * `window.location` 으로 이동하거나, 아래 제외 목록에 이유와 함께 있어야 한다.
 */
const SAVE = /method:\s*['"](?:POST|PUT|PATCH|DELETE)['"]|['"](?:POST|PUT|PATCH|DELETE)['"]\s*[,)]/
const FRESH = /router\.refresh\(\)|window\.location\.(?:assign|replace|reload)\(|window\.location\.href\s*=/

/** 새로 고침하지 않는 파일과 이유 — 이유가 없는 줄은 실패한다 */
const EXEMPT: Record<string, string> = {
  'core/ui/device-key.ts': '기기 키 로그인 · 등록 함수만 둔 파일 — 호출하는 로그인 · 기기 등록 화면이 window.location 으로 이동한다',
  'core/ui/device-admin.tsx': '기기 등록 코드 발급 — 코드는 창 안에만 보이고 화면의 내용은 바뀌지 않는다',
  'core/ui/slack-channel.tsx': '발송 채널 저장 — 결과를 onSaved 로 넘기고 부모(messenger-box)가 새로 고친다',
  'core/ui/theme-toggle.tsx': '화면 테마 — html 의 data-theme 을 바로 바꾸고, 뒤로 가기는 layout 을 다시 그리지 않는다',
  'modules/account/pages/seat-sku-field.tsx': '연동 라이선스 저장 함수만 둔 파일 — 호출하는 plan-form · software-form 이 새로 고친다',
}

const sources = screenSources((_file, raw) => raw.startsWith("'use client'") && SAVE.test(raw))

describe('저장한 뒤의 화면 — 저장하면 새로 고친다 (04-ui, 리뷰 R-413)', () => {
  it('저장 요청을 보내는 클라이언트 파일은 router.refresh() · window.location 이동 · 제외 목록 중 하나다', () => {
    const bad = sources.filter((s) => SAVE.test(s.text) && !FRESH.test(s.text) && !EXEMPT[s.file]).map((s) => s.file)
    expect(bad, '저장한 뒤 router.refresh() 를 호출하거나 제외 목록에 이유를 적는다').toEqual([])
  })

  it('제외 목록의 파일은 있고, 저장 요청을 보내며, 새로 고치지 않는다 — 고쳐진 파일은 목록에서 뺀다', () => {
    for (const [file, why] of Object.entries(EXEMPT)) {
      expect(why.trim(), `${file} 의 이유`).not.toBe('')
      const s = sources.find((x) => x.file === file)
      expect(s, `${file} 은 저장 요청을 보내는 클라이언트 파일이어야 한다`).toBeDefined()
      expect(FRESH.test(s!.text), `${file} 은 이미 새로 고친다 — 제외 목록에서 뺀다`).toBe(false)
    }
  })

  it('제외한 파일의 호출자가 새로 고친다 — 발송 채널 · 연동 라이선스 · 기기 키', () => {
    const text = (file: string) => screenSources((f) => f === file)[0]!.text
    expect(text('core/ui/messenger-box.tsx')).toMatch(/onSaved=\{[^}]*router\.refresh\(\)/)
    for (const f of ['core/ui/login-form.tsx', 'core/ui/device-register-form.tsx']) expect(text(f), f).toMatch(/window\.location\.(?:assign|replace)\(/)
    for (const f of ['modules/account/pages/plan-form.tsx', 'modules/account/pages/software-form.tsx']) {
      expect(text(f), f).toMatch(/saveSeatSku\(/)
      expect(text(f), f).toMatch(/router\.refresh\(\)/)
    }
  })

  it('삭제한 대상의 상세에서는 router.replace() 로 이동한다 — 계약 · 조직 · 권한 그룹', () => {
    const text = (file: string) => screenSources((f) => f === file)[0]!.text
    expect(text('modules/cost/pages/contract-actions.tsx')).toMatch(/DELETE[\s\S]{0,200}router\.replace\(contractListHref/)
    // 조직 삭제는 확인 창을 거친다(리뷰 R-424) — 성공한 뒤에만 이동한다
    expect(text('modules/directory/pages/org-editor.tsx')).toMatch(/method: 'DELETE'[\s\S]{0,400}router\.replace\(base\)/)
    expect(text('core/ui/admin-groups.tsx')).toMatch(/'DELETE'[\s\S]{0,200}router\.replace\(/)
  })

  it('뒤로 가기의 스크롤 · 포커스 복원 조각을 layout 에 둔다', () => {
    const layout = screenSources((f) => f === 'app/[locale]/layout.tsx')[0]!.text
    expect(layout).toMatch(/<ScrollReturn \/>/)
  })
})
