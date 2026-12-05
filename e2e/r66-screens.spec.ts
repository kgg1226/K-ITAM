import { expect, test } from '@playwright/test'
import { uniqueTag } from './helpers'

/**
 * R-66 ②(docs/review/01-structure.md "QA 순회 2026-12-03 둘째 옮김") — 모양 · 배치.
 * 나: 변경 이력의 말줄임 칸(수행자 · 대상 · 변경 내용)은 보이는 글과 같은 `title`.
 * 마: 회사 정보 두 칸 · 설정 검색 · 내보내기 달 고르기가 design-system "입력"(32px · 1px · var(--r)).
 * 바: 표 칸의 한글은 낱말 단위로 줄을 바꾼다 — 1280px 정보 공개 범위 일반 사용자 열의 "보임" 이 한 줄.
 * 사: 접속 보안 탭의 본문 폭이 다른 관리자 설정 탭과 같다 — 설정 검색 칸 오른쪽 끝이 같다.
 * 빈 DB 를 전제하지 않는다. 실제 개인정보를 쓰지 않는다.
 */

const tag = () => uniqueTag(6)
const flat = (s: string) => s.replace(/\s+/g, ' ').trim()

test.describe('1280px', () => {
  test.use({ viewport: { width: 1280, height: 900 } })

  test('나 — 변경 이력의 수행자 · 대상 · 변경 내용 칸은 보이는 글과 같은 title 을 단다', async ({ page }) => {
    const t = tag()
    const name = `E2E 말줄임 확인용으로 아주 길게 지은 이름 ${t}`
    const made = await page.request.post('/api/directory/people', {
      data: { email: `e2e-r66-title-${t}@k-itam.local`, name, orgId: null, jobRoleId: null },
    })
    expect(made.status()).toBe(201)
    const { id } = (await made.json()) as { id: string }

    await page.goto(`/ko/settings/changes?entity=person&id=${id}`)
    const row = page.locator('.changes__table > tbody > tr').first()
    const cells = row.locator('td')
    // 시각 · 수행자 · 작업 · 대상 · 변경 내용 · 펼치기
    for (const i of [1, 3, 4]) {
      const cell = cells.nth(i)
      const text = flat(await cell.innerText())
      await expect(cell).toHaveAttribute('title', text)
    }
    await expect(cells.nth(3)).toHaveAttribute('title', new RegExp(`^임직원 · ${name} <`))
    // 칸이 실제로 말줄임하는 줄이다 — title 이 필요한 경우를 본다
    expect(await cells.nth(3).evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true)
  })

  test('마 — 회사 정보 두 칸 · 설정 검색 · 내보내기 달 고르기는 높이 32px · 테두리 1px · 둥글기 6px', async ({ page }) => {
    const look = (sel: string) => page.locator(sel).first().evaluate((e) => {
      const c = getComputedStyle(e)
      return { h: c.height, border: `${c.borderTopWidth} ${c.borderTopStyle}`, radius: c.borderTopLeftRadius }
    })
    const want = { h: '32px', border: '1px solid', radius: '6px' }
    await page.goto('/ko/settings/admin/company')
    expect(await look('#company-name')).toEqual(want)
    expect(await look('#asset-no')).toEqual(want)
    expect(await look('.sset__box')).toEqual(want)
    await page.goto('/ko/exports')
    expect(await look('.exports__form select')).toEqual(want)
  })

  test('바 — 정보 공개 범위 일반 사용자 열의 "보임" · "숨김" 은 한 줄이다', async ({ page }) => {
    await page.goto('/ko/admin/visibility')
    const words = page.locator('.vis-table tbody tr:not(.vis-group) > td:nth-child(2) .switch-field > span[aria-hidden]')
    expect(await words.count()).toBeGreaterThan(0)
    const tall = await words.evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height > parseFloat(getComputedStyle(e).lineHeight) * 1.5).map((e) => e.textContent))
    expect(tall).toEqual([])
  })

  test('사 — 접속 보안 탭의 설정 검색 칸 오른쪽 끝이 회사 정보 탭과 같다', async ({ page }) => {
    const rightOf = async (url: string) => {
      await page.goto(url)
      const b = (await page.locator('.sset__box').boundingBox())!
      return Math.round(b.x + b.width)
    }
    expect(await rightOf('/ko/settings/ip')).toBe(await rightOf('/ko/settings/admin/company'))
  })

  test('자 — 라이선스 탭: 설명 아래 12px, "꺼짐 · 켜짐" 꼬리표와 단추는 세로 가운데', async ({ page }) => {
    await page.goto('/ko/settings/admin/license')
    const m = await page.locator('main .settings__card').first().evaluate((card) => {
      const help = card.querySelector('.form-help')!
      const row = help.nextElementSibling!
      const mid = (e: Element) => { const r = e.getBoundingClientRect(); return r.top + r.height / 2 }
      return { gap: Math.round(row.getBoundingClientRect().top - help.getBoundingClientRect().bottom), mid: Math.round(mid(row.querySelector('.tag')!) - mid(row.querySelector('.btn')!)) }
    })
    expect(m).toEqual({ gap: 12, mid: 0 })
  })
})

test.describe('390px', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('바 — 권한 그룹의 단계 단추(없음 · 조회 · 수정 · 삭제)가 글자 단위로 끊기지 않는다', async ({ page }) => {
    await page.goto('/ko/admin/groups')
    const broken = await page.locator('.admin__table td').evaluateAll((tds) => {
      const out: string[] = []
      for (const el of tds.flatMap((td) => [...td.querySelectorAll('button, label')])) {
        const t = el.textContent?.trim() ?? ''
        if (!t || t.length > 4) continue
        const r = document.createRange(); r.selectNodeContents(el)
        if (new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size > 1) out.push(t)
      }
      return out
    })
    expect(broken).toEqual([])
  })
})
