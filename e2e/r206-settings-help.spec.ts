import { expect, test, type Page } from '@playwright/test'
import { watchErrors } from './helpers'

/**
 * 리뷰 R-206 — 설정 화면 본문 안내 문단 걷기(03-decisions 13-264, design-system v3.9 "화면 글").
 * 사용자별 권한 탭: 세 문단(일반 사용자 설명 · 단계 설명 · 5년 보관 설명)이 없고, 목록 · "항목별 권한" 제목에 `title`,
 * 변경 사유 칸 이름 끝에 "· 5년 보관". 같은 꼴의 다른 탭(권한 그룹 · 정보 공개 범위 · 권한 변경 기록 · 접속 보안)도 본문 문단 없이
 * 제목 · 열 머리 `title` 로 옮겼다. 캡처는 `SHOT_DIR` 이 있을 때만(1280).
 */
const shot = async (page: Page, name: string) => {
  // 로그인 계정 메일은 가린다(지어낸 테스트 계정이라도 캡처에 남기지 않음)
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true, mask: [page.locator('.admin__sub .mono')] })
}

/** 본문에 남아 있으면 안 되는 안내 문장 머리 */
const GONE = [
  '관리 권한이 없는 임직원은 일반 사용자로 로그인합니다',
  '단계는 없음 · 조회 · 수정 · 삭제이며',
  '5년간 보관합니다',
  '권한 그룹은 자주 쓰는 권한 묶음을',
  '권한을 바꿀 때마다',
  '정보 공개 범위란',
  '관리 권한이 있는 사람은 권한 그룹에서',
  '현재 실제로 사용할 수 있는 권한입니다',
  '각 자산의 상세 화면에서 지정합니다',
  '같은 IP 에서 1초에',
  '사무실이 공인 IP 하나를',
  '회선이 바뀌어 모두 잠겼으면',
  '로그인한 뒤 8시간이 지나거나',
  '제한 대상이 아닌 임직원은 어디서든',
  '시스템 전체에 적용되는 설정을 관리합니다',
]

async function noParagraphs(page: Page) {
  const text = await page.locator('main').innerText()
  for (const g of GONE) expect(text, g).not.toContain(g)
}

test('설정 화면 — 본문 안내 문단 없음, 제목 title · "변경 사유 · 5년 보관" (R-206)', async ({ page }) => {
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 1280, height: 1000 })

  // 사용자별 권한 — 첫 사람을 골라 편집 칸까지 보이게
  await page.goto('/ko/admin/users')
  await page.locator('.admin__list li a').first().click()
  await expect(page.locator('.admin__areas h2')).toBeVisible()
  await noParagraphs(page)
  await expect(page.locator('.admin__list h2')).toHaveAttribute('title', '관리 권한이 없는 임직원은 일반 사용자입니다')
  await expect(page.locator('.admin__areas h2')).toHaveAttribute('title', /위 단계는 아래 단계를 모두 포함합니다/)
  const reasonLabel = page.locator('.admin__save .admin__field > span')
  await expect(reasonLabel).toHaveText('변경 사유 (필수) · 5년 보관')
  await expect(reasonLabel.locator('.admin__field-tail')).toHaveCSS('font-size', '12px')
  await shot(page, 'r206-users-1280')

  // 권한 그룹
  await page.goto('/ko/admin/groups')
  await page.locator('.admin__list li a').first().click()
  await expect(page.locator('.admin__save .admin__field > span')).toHaveText('변경 사유 (필수) · 5년 보관')
  await expect(page.locator('.admin__list h2')).toHaveAttribute('title', /자주 쓰는 권한 묶음/)
  await noParagraphs(page)
  await shot(page, 'r206-groups-1280')

  // 정보 공개 범위
  await page.goto('/ko/admin/visibility')
  await expect(page.locator('.vis-table thead th').first()).toHaveAttribute('title', /서버가 해당 사용자에게 보내는 값에서 제외/)
  await expect(page.locator('.admin__save .admin__field > span')).toHaveText('변경 사유 (필수) · 5년 보관')
  await noParagraphs(page)
  await shot(page, 'r206-visibility-1280')

  // 권한 변경 기록
  await page.goto('/ko/admin/log')
  await expect(page.locator('.admin__log h2')).toHaveAttribute('title', /5년 보관/)
  await noParagraphs(page)
  await shot(page, 'r206-log-1280')

  // 접속 보안
  await page.goto('/ko/settings/ip')
  await expect(page.locator('#allow h2')).toHaveAttribute('title', /15분 안에 확인/)
  await expect(page.locator('#session h2')).toHaveAttribute('title', /8시간/)
  await expect(page.locator('#blocks h2')).toHaveAttribute('title', /1초에/)
  await noParagraphs(page)
  await shot(page, 'r206-ip-1280')

  expect(errors).toEqual([])
})
