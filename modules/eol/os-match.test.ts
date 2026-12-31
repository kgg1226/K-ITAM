import { describe, expect, it } from 'vitest'
import { normalizeOs, splitMaxOs } from '@/core/domain/os-name'
import { decide, pickEol } from './rules'

// 조사 문서 docs/survey/os-select-survey.md 2절의 종료일 표 — 직접 입력한 값(Microsoft 공식 문서 · 저장소에 기록된 API 응답)
const EOL: Record<string, { edition: string; eolDate: string; label: string; policyLink: null }[]> = {
  'windows/11-24h2': [
    { edition: 'w', eolDate: '2026-10-13', label: '11 24H2 (W)', policyLink: null },
    { edition: 'e', eolDate: '2027-10-12', label: '11 24H2 (E)', policyLink: null },
  ],
  'windows/11-23h2': [
    { edition: 'w', eolDate: '2025-11-11', label: '11 23H2 (W)', policyLink: null },
    { edition: 'e', eolDate: '2026-11-10', label: '11 23H2 (E)', policyLink: null },
  ],
  'windows/10-22h2': [{ edition: '', eolDate: '2025-10-14', label: '10 22H2', policyLink: null }],
  'macos/14': [{ edition: '', eolDate: '2026-09-14', label: '14 Sonoma', policyLink: null }],
  // 26 은 종료일이 발표되지 않아 수집하지 않는다(core/app/eol pickReleases)
}
const TODAY = '2026-12-31'

/** 판정 목록과 같은 순서 — 통일 → 고르기 → 판정. 모델은 등록되어 있고 상위 OS 는 지원 중으로 둔다 */
function judge(product: string, release: string, edition: string) {
  const k = normalizeOs(product, release, edition)
  const hit = pickEol(EOL[`${k.product}/${k.release}`] ?? [], k.edition)
  const verdict = decide({ eolDate: hit?.eolDate ?? null, maxOsEolDate: '2029-10-09', modelKnown: true }, TODAY)
  return { ended: verdict !== 'NONE', guessed: hit?.guessed ?? false, collected: hit !== null }
}

describe('입력 표기에 따른 판정 — 조사 문서 2절의 13가지(리뷰 R-372)', () => {
  it.each([
    ['windows', '11-24h2', 'home', true, false],
    ['windows', '11-24h2', 'pro', true, false],
    ['windows', '11-24h2', '', true, true],
    ['windows', '11-24h2', 'w', true, false],
    ['windows', '11-24h2', 'e', false, false],
    ['Windows', '11 24H2', 'Pro', true, false],
    ['Windows 11', '24H2', 'Pro', true, false],
    ['Windows', '11-24h2', '', true, true],
    ['macos', '14', '', true, false],
    ['macOS', '14.6', '', true, false],
    ['windows', '10-22h2', 'pro', true, false],
    ['windows', '10-22h2', '', true, false],
  ] as const)('%s / %s / %s → 지원 종료 %s · 에디션 미확인 %s', (p, r, e, ended, guessed) => {
    expect(judge(p, r, e)).toEqual({ ended, guessed, collected: true })
  })

  it('macos / 26 — 종료일이 발표되지 않아 수집분이 없다(건수 제외는 R-373)', () => {
    expect(judge('macos', '26', '')).toEqual({ ended: false, guessed: false, collected: false })
  })
})

describe('상위 OS 의 표기 — 조사 문서 3절의 네 가지(리뷰 R-372)', () => {
  it.each(['windows 11-23h2', 'windows 11 23h2', 'Windows 11 23H2', 'windows 11-23H2'])('%s → 기기 교체', (raw) => {
    const p = splitMaxOs(raw)
    expect(p).toEqual({ product: 'windows', release: '11-23h2' })
    const rows = EOL[`${p!.product}/${p!.release}`]!
    const maxEol = pickEol(rows, '')!.eolDate
    expect(decide({ eolDate: '2025-10-14', maxOsEolDate: maxEol, modelKnown: true }, TODAY)).toBe('REPLACE')
  })

  it.each([null, '', 'windows', '   '])('읽을 수 없으면 null: %s', (raw) => {
    expect(splitMaxOs(raw)).toBeNull()
  })
})

