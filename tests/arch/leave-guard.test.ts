import { describe, expect, it } from 'vitest'
import { screenSources } from './source-text'

/**
 * 저장하지 않은 입력의 이동 확인(rulebook 04-ui "저장하지 않은 입력" · 03-decisions 13-442 · 리뷰 R-407).
 * 저장 요청(POST · PUT · PATCH)을 보내는 화면 파일에 입력 칸이 3개 이상이거나 여러 줄 입력 칸이 있으면 이동 확인
 * (`FormGuard` · `LeaveGuard`)을 쓰거나, 아래 제외 목록에 이유와 함께 있어야 한다. `<dialog>` 안의 입력은 제외 목록에 적는다.
 */
const SAVE = /method:\s*['"](?:POST|PUT|PATCH)['"]|['"](?:POST|PUT|PATCH)['"]\s*[,)]/
const FIELD = /<(?:input|select|textarea|DateInput|PersonPick|PersonPickChips)\b/g
const MULTI = /<textarea\b/
const GUARD = /<(?:FormGuard|LeaveGuard)\b/

/** 이동 확인을 쓰지 않는 파일과 이유 — 이유가 없는 줄은 실패한다 */
const EXEMPT: Record<string, string> = {
  'core/ui/admin-users.tsx': '사용자 한 명의 권한 그룹 · 접속 제한 변경 — leave-guard-0102 2절의 대상 화면이 아니다',
  'core/ui/check-dialog.tsx': '<dialog> 안의 입력',
  'core/ui/cloud-key.tsx': '<dialog> 안의 입력',
  'core/ui/feature-form.tsx': '<dialog> 안의 입력',
  'core/ui/login-accounts.tsx': '<dialog> 안의 입력',
  'core/ui/manager.tsx': '관리 책임자 지정 — 사람 선택과 사유만 입력하는 상자(leave-guard-0102 2절)',
  'core/ui/password-form.tsx': '비밀번호 변경 — leave-guard-0102 2절의 대상 화면이 아니다',
  'modules/account/pages/account-rows.tsx': '계정 줄의 칸 — 칸 하나씩 저장한다',
  'modules/account/pages/seat-conn-menu.tsx': '<dialog> 안의 입력',
  'modules/account/pages/software-review-form.tsx': '<dialog> 안의 입력',
  'modules/asset-map/pages/cloud-map.tsx': '<dialog> 안의 입력',
  'modules/asset-map/pages/network-map-upload.tsx': '<dialog> 안의 입력',
  'modules/cost/pages/contract-security-form.tsx': '<dialog> 안의 입력',
  'modules/directory/pages/org-editor.tsx': '조직 추가 — 함께 저장하는 입력 칸이 2개 이하(leave-guard-0102 2절)',
  'modules/eol/pages/eol-actions.tsx': '모델별 설치 가능한 최신 OS 등록 — 모델과 설치 가능한 최신 OS 한 값(13-450 에서 선택 칸 두 개로 나눔)만 저장한다. 함께 저장하는 값이 2개 이하(leave-guard-0102 2절)',
  'modules/evidence/pages/instant-export.tsx': '내보내기 — 저장하는 값이 없다(leave-guard-0102 2절)',
  'modules/feedback/pages/feedback-dialog.tsx': '<dialog> 안의 입력',
  'modules/ip-guard/pages/access-setting-form.tsx': '접속 보안 — <dialog> 안의 입력(leave-guard-0102 2절)',
  'modules/lifecycle/pages/carry-parts.tsx': '<dialog> 안의 입력',
  'modules/lifecycle/pages/cloud-added.tsx': '<dialog> 안의 입력',
  'modules/lifecycle/pages/loan-parts.tsx': '<dialog> 안의 입력',
  'modules/lifecycle/pages/recovery-parts.tsx': '<dialog> 안의 입력',
  'modules/lifecycle/pages/site-work-form.tsx': '<dialog> 안의 입력',
  'modules/loss/pages/report-form.tsx': '분실 신고 — 함께 저장하는 입력 칸이 2개 이하(leave-guard-0102 2절)',
  'modules/loss/pages/violation-form.tsx': '<dialog> 안의 입력',
}

describe('저장하지 않은 입력의 이동 확인', () => {
  const sources = screenSources((file, raw) => file.endsWith('.tsx') && SAVE.test(raw))
  const targets = sources.filter(({ text }) => (text.match(FIELD)?.length ?? 0) >= 3 || MULTI.test(text))

  it('입력 칸이 3개 이상이거나 여러 줄 입력이 있는 저장 화면은 이동 확인을 쓰거나 제외 목록에 있다', () => {
    const missing = targets.filter(({ file, text }) => !GUARD.test(text) && !(file in EXEMPT)).map((s) => s.file)
    expect(missing).toEqual([])
  })

  it('제외 목록의 파일은 있고, 이동 확인을 쓰지 않으며, 이유가 적혀 있다', () => {
    const files = new Map(sources.map((s) => [s.file, s.text]))
    const stale = Object.entries(EXEMPT).filter(([file, why]) => !files.has(file) || GUARD.test(files.get(file)!) || why.trim() === '')
    expect(stale.map(([f]) => f)).toEqual([])
  })

  it('대상 화면이 모두 이동 확인을 쓴다(leave-guard-0102 2절)', () => {
    const must = [
      'modules/lifecycle/pages/asset-form.tsx',
      'modules/cost/pages/contract-form.tsx', 'modules/cost/pages/payment-block.tsx',
      'modules/account/pages/software-form.tsx', 'modules/account/pages/plan-form.tsx', 'modules/account/pages/shared-new.tsx',
      'modules/account/pages/request-box.tsx',
      'modules/directory/pages/person-new.tsx', 'modules/directory/pages/person-action.tsx',
      'modules/directory/pages/role-editor.tsx', 'modules/directory/pages/criteria-editor.tsx',
      'modules/classification/pages/class-editor.tsx', 'modules/classification/pages/attr-editor.tsx',
      'modules/classification/pages/attr-edit.tsx',
      'modules/feedback/pages/feedback-detail.tsx',
      'core/ui/admin-groups.tsx', 'core/ui/admin-visibility.tsx', 'core/ui/receiver-table.tsx',
      'modules/asset-map/pages/network-draw-editor.tsx',
    ]
    const files = new Map(screenSources((file) => must.includes(file)).map((s) => [s.file, s.text]))
    expect(must.filter((f) => !GUARD.test(files.get(f) ?? ''))).toEqual([])
  })

  /** 버튼으로 값을 선택하지만 `fieldsSnapshot` 으로 비교하지 않는 파일과 이유(리뷰 R-410) */
  const PRESSED_EXEMPT: Record<string, string> = {
    'modules/asset-map/pages/network-draw-editor.tsx': '구성도 그리기 — 칸 값이 아니라 그린 상자 · 선의 목록으로 변경을 판정한다(LeaveGuard active)',
  }

  it('이동 확인을 쓰는 화면에서 aria-pressed 버튼으로 값을 선택하면 data-leave-value 로 지금 값을 둔다(리뷰 R-410)', () => {
    const guarded = screenSources((file, raw) => file.endsWith('.tsx') && GUARD.test(raw) && /aria-pressed/.test(raw))
    const missing = guarded.filter(({ file, text }) => !/data-leave-value=/.test(text) && !(file in PRESSED_EXEMPT)).map((s) => s.file)
    expect(missing).toEqual([])
    const files = new Set(guarded.map((s) => s.file))
    expect(Object.keys(PRESSED_EXEMPT).filter((f) => !files.has(f))).toEqual([])
  })

  it('사람 선택 · 선택지 목록은 지금 값을, 달력용 숨은 칸은 비교 제외를 둔다(리뷰 R-410)', () => {
    const text = new Map(screenSources((file) => ['core/ui/person-pick.tsx', 'core/ui/date-input.tsx', 'core/ui/leave-guard.tsx', 'modules/classification/pages/attr-edit.tsx'].includes(file)).map((s) => [s.file, s.text]))
    expect(text.get('core/ui/person-pick.tsx')?.match(/data-leave-value=/g)?.length).toBe(2)
    expect(text.get('modules/classification/pages/attr-edit.tsx')).toMatch(/attr-edit__options"[^>]*data-leave-value=/)
    expect(text.get('core/ui/date-input.tsx')).toMatch(/date-field__native" data-leave-skip/)
    expect(text.get('core/ui/leave-guard.tsx')).toMatch(/\[data-leave-value\]/)
  })
})
