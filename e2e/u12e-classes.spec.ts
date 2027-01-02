import { expect, test, type Page } from '@playwright/test'
import { overflowsX } from './helpers'

/**
 * 분류 관리(03-decisions ⑩ S-2 · S-4, 정본 Ex08, step-U U-12e) — 좌측 분류 트리 + 우측 수정 칸.
 * 머리의 "분류 추가" 가 오른쪽에 새 분류 칸을 열고, 트리에서 분류를 고르면 오른쪽에 이름 · 분류 코드 · 상위 분류(옮기기) ·
 * 다음 번호 미리보기(말단 분류만)가 오고, 그 아래 "이 분류의 자산"(lifecycle 조각 — 최근 10건 + "전체 n대 →")이 온다.
 * 트리의 숫자는 하위 분류를 포함한 자산 수, 폐기 제외(03-decisions 13-45). 순서 바꾸기 · 삭제는 수정 칸의 ⋯ 안에 있다.
 * 옮기기 흐름 자체는 e2e/class-move.spec.ts 가 본다. 빈 DB 를 전제하지 않는다 — 자기가 만든 분류만 본다.
 */

const letters = () => Array.from({ length: 3 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('')

/**
 * 쓰이지 않은 세 글자. 분류 코드는 유일해서, 쌓인 DB 에서 무작위 코드가 겹치면 서버가 "이미 쓰고 있습니다" 로 막는다 —
 * 지금 있는 코드를 읽어 `tails` 를 붙인 코드(4자까지)까지 모두 비어 있는 것을 고른다. `avoid` 는 같은 테스트에서 이미 고른 글자.
 */
async function freshLetters(page: Page, tails: string[] = [''], avoid: string[] = []): Promise<string> {
  type Node = { code: string; name: string; children: Node[] }
  const used = new Set<string>(avoid)
  // 코드만이 아니라 앞선 실행이 이름에 남긴 글자도 피한다 — 코드를 고친 분류("E2E 분류 FRF 고침", 코드 CRC)가 남으면
  // 같은 글자를 다시 골라 이름 정규식(`^E2E 분류 FRF `)이 둘을 잡는다
  const named = new Set<string>()
  const walk = (ns: Node[]) => {
    for (const n of ns) {
      used.add(n.code)
      const m = /^E2E 분류 ([A-Z]+)/.exec(n.name ?? '')
      if (m) named.add(m[1]!)
      walk(n.children)
    }
  }
  walk((await (await page.request.get('/api/classification/classes')).json()) as Node[])
  for (;;) {
    const t = letters()
    if (!named.has(t) && tails.every((tail) => !used.has(`${t}${tail}`.slice(0, 4)))) return t
  }
}

async function addClass(page: Page, name: string, code: string, parentId: string | null) {
  const res = await page.request.post('/api/classification/classes', { data: { parentId, name, code } })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string }
}

const tree = (page: Page) => page.getByRole('navigation', { name: '분류 목록' })
const pick = (page: Page, name: string) => tree(page).getByRole('treeitem', { name: new RegExp(`^${name} `) }).click()

test('분류 화면 — "분류 추가" 로 만들면 그 분류를 고른 채 돌아오고, 말단이면 다음 번호 미리보기 · 이름과 코드를 함께 고친다', async ({ page }) => {
  const t = await freshLetters(page)
  await page.goto('/ko/settings/classification')
  const side = page.getByRole('complementary', { name: '분류 수정 영역' })
  await expect(side).toContainText('목록에서 분류를 선택하면')

  // 머리의 주 버튼 — 오른쪽에 새 분류 칸(S-2)
  await page.getByRole('link', { name: '분류 추가' }).click()
  await expect(page).toHaveURL(/new=1/)
  const add = side.getByRole('form', { name: '새 분류' })
  await add.getByLabel('분류 이름').fill(`E2E 분류 ${t}`)
  // 소문자로 쳐도 대문자로 — 미리보기가 입력을 따라간다
  await add.getByLabel('분류 코드').fill(t.toLowerCase())
  await expect(add.locator('.class-edit__preview code')).toContainText(`${t}-`)
  await add.getByRole('button', { name: '추가' }).click()

  // 만든 분류를 고른 채로 — 대분류 · 최하위 분류 꼬리표, 경로, 미리보기
  await expect(page).toHaveURL(/class=/)
  const edit = side.getByRole('form', { name: `E2E 분류 ${t} 분류 수정` })
  await expect(edit).toBeVisible()
  await expect(edit.locator('.tag')).toHaveText(['대분류', '최하위 분류'])
  await expect(edit.locator('.class-edit__parent')).toContainText('없음 (대분류)')
  await expect(edit.locator('.class-edit__preview code')).toContainText(`${t}-`)
  await expect(tree(page).getByRole('treeitem', { name: new RegExp(`^E2E 분류 ${t} `) })).toHaveAttribute('aria-current', 'true')

  // 이름과 코드를 함께 고친다
  const code2 = await freshLetters(page, [''], [t])
  await edit.getByLabel('분류 이름').fill(`E2E 분류 ${t} 고침`)
  await edit.getByLabel('분류 코드').fill(code2)
  await expect(edit.locator('.class-edit__preview code')).toContainText(`${code2}-`)
  await edit.getByRole('button', { name: '저장' }).click()
  // 저장하면 칸의 이름(폼 이름)도 바뀐다 — 안내는 오른쪽 영역에서 찾는다
  await expect(side.getByRole('status')).toHaveText('저장했습니다.')
  // 이름 · 코드 · 자산 수(하위 포함 · 폐기 제외) — 새 분류라 0대
  await expect(tree(page).getByRole('treeitem', { name: new RegExp(`^E2E 분류 ${t} 고침 ${code2} 0대$`) })).toBeVisible()
})

test('분류 화면 — 하위가 있으면 말단이 아니라 미리보기가 없고, "전체 n대" 는 아래 말단들로 거르며, ⋯ 로 순서를 바꾸고 지운다', async ({ page }) => {
  const t = await freshLetters(page, ['P', 'A', 'B'])
  const top = await addClass(page, `E2E 상위 ${t}`, `${t}P`.slice(0, 4), null)
  const a = await addClass(page, `E2E 가 ${t}`, `${t}A`.slice(0, 4), top.id)
  const b = await addClass(page, `E2E 나 ${t}`, `${t}B`.slice(0, 4), top.id)

  await page.goto(`/ko/settings/classification?class=${top.id}`)
  const side = page.getByRole('complementary', { name: '분류 수정 영역' })
  const topCard = side.getByRole('form', { name: `E2E 상위 ${t} 분류 수정` })
  await expect(topCard.locator('.tag')).toHaveText(['대분류'])
  await expect(topCard.locator('.class-edit__preview')).toHaveCount(0)
  // "이 분류의 자산" — 자산이 없으면 빈 안내뿐, 있으면 제목 오른쪽 "전체 n대 →" 가 아래 말단들로 거른다(lifecycle 조각)
  const assets = side.getByRole('region', { name: /이 분류의 자산/ })
  await expect(assets).toContainText('이 분류에 속한 자산이 없습니다.')
  await expect(assets.getByRole('link')).toHaveCount(0)
  const asset = await page.request.post('/api/lifecycle/assets', { data: {
    name: `E2E 말단 자산 ${t}`, classId: a.id, serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
  } })
  expect(asset.status()).toBe(201)
  await page.reload()
  const href = await assets.getByRole('link', { name: '전체 1대 →' }).getAttribute('href')
  expect(href).toContain(`classId=${a.id}`)
  expect(href).toContain(`classId=${b.id}`)

  // 트리에서 하위는 상위 아래 목록 — 가 · 나 순서
  const children = tree(page).locator('li').filter({ has: page.getByRole('treeitem', { name: new RegExp(`^E2E 상위 ${t} `) }) })
    .getByRole('group').getByRole('treeitem')
  await expect(children).toHaveText([new RegExp(`^E2E 가 ${t} `), new RegExp(`^E2E 나 ${t} `)])

  // ⋯ → 아래로 — 가 가 나 아래로 간다
  await pick(page, `E2E 가 ${t}`)
  const aCard = side.getByRole('form', { name: `E2E 가 ${t} 분류 수정` })
  await expect(aCard.locator('.tag')).toHaveText(['중분류', '최하위 분류'])
  await expect(aCard.locator('.class-edit__path')).toHaveText(`E2E 상위 ${t} › E2E 가 ${t}`)
  await aCard.getByRole('button', { name: `E2E 가 ${t} 분류 더 보기` }).click()
  await aCard.getByRole('button', { name: '아래로' }).click()
  await expect(children).toHaveText([new RegExp(`^E2E 나 ${t} `), new RegExp(`^E2E 가 ${t} `)])

  // ⋯ → 삭제 — 고르기가 풀리고 트리에서 빠진다
  await pick(page, `E2E 나 ${t}`)
  const bCard = side.getByRole('form', { name: `E2E 나 ${t} 분류 수정` })
  await bCard.getByRole('button', { name: `E2E 나 ${t} 분류 더 보기` }).click()
  await bCard.getByRole('button', { name: '삭제' }).click()
  await expect(page).not.toHaveURL(/class=/)
  await expect(tree(page).getByRole('treeitem', { name: new RegExp(`^E2E 나 ${t} `) })).toHaveCount(0)
})

test('분류 화면 — 트리 숫자는 하위 포함 · 폐기 제외, "이 분류의 자산" 은 최근 등록 순으로 자산번호 · 이름 · 사용자 · 상태', async ({ page }) => {
  const t = await freshLetters(page, ['Q', 'R'])
  const top = await addClass(page, `E2E 수 ${t}`, `${t}Q`.slice(0, 4), null)
  const leaf = await addClass(page, `E2E 수 말단 ${t}`, `${t}R`.slice(0, 4), top.id)
  const blank = { serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }
  const made: string[] = []
  for (const n of [1, 2, 3]) {
    const res = await page.request.post('/api/lifecycle/assets', { data: { name: `E2E 수 자산 ${t} ${n}`, classId: leaf.id, ...blank } })
    expect(res.status()).toBe(201)
    made.push(((await res.json()) as { id: string }).id)
  }
  // 하나는 폐기까지 — 숫자와 목록에서 빠진다(자산 목록 "전체" 는 넣는다)
  const gone = made[0]!
  const { assetNo } = (await (await page.request.get(`/api/lifecycle/assets/${gone}`)).json()) as { assetNo: string }
  const res = await page.request.post(`/api/lifecycle/assets/${gone}/action`, {
    data: { action: 'DISPOSE', confirmAssetNo: assetNo, confirmSerial: '', reason: 'E2E 폐기' },
  })
  expect(res.ok()).toBe(true)

  await page.goto(`/ko/settings/classification?class=${top.id}`)
  await expect(tree(page).getByRole('treeitem', { name: new RegExp(`^E2E 수 ${t} \\S+ 2대$`) })).toBeVisible()
  await expect(tree(page).getByRole('treeitem', { name: new RegExp(`^E2E 수 말단 ${t} \\S+ 2대$`) })).toBeVisible()
  await expect(tree(page).locator('.class-tree__note')).toContainText('폐기 제외')

  const side = page.getByRole('complementary', { name: '분류 수정 영역' })
  const assets = side.getByRole('region', { name: /이 분류의 자산/ })
  const table = assets.getByRole('table')
  await expect(table.getByRole('columnheader')).toHaveText(['자산번호', '이름', '사용자', '상태'])
  // 최근 등록이 위 — 3 · 2, 폐기한 1 은 없다
  await expect(table.getByRole('row').nth(1)).toContainText(`E2E 수 자산 ${t} 3`)
  await expect(table.getByRole('row')).toHaveCount(3)
  await expect(table).not.toContainText(`E2E 수 자산 ${t} 1`)
  await expect(table.getByRole('row').nth(1)).toContainText('재고')
  // 자산번호를 누르면 자산 상세
  await expect(table.getByRole('link').first()).toHaveAttribute('href', /\/ko\/assets\//)
})

test('390px — 분류 화면이 옆으로 밀리지 않고, 수정 칸이 트리 아래로 내려온다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/ko/settings/classification?new=1')
  const side = page.getByRole('complementary', { name: '분류 수정 영역' })
  await expect(side.getByRole('form', { name: '새 분류' })).toBeVisible()
  expect((await side.boundingBox())!.y).toBeGreaterThan((await tree(page).boundingBox())!.y)
  expect(await overflowsX(page)).toBe(false)
})
