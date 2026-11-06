# 단계 D — 디자인 시스템 교체

> v1.0 · 2026-11-06
> 로드맵의 단계 번호가 아니다. 단계 6 **앞에** 끼워 넣는다 — 지금 고치지 않으면 단계 6~8 화면이 전부 틀린 팔레트로 쌓인다.

## 이 문서를 쓰는 법

> AI 코딩 도구에 넘길 때

| 원칙 | 이유 |
|---|---|
| 한 번에 한 하위 단계만 지시함 | 여러 개를 한꺼번에 주면 중간에서 매핑을 바꿔버림 |
| 완료 조건을 확인하고 다음으로 | D-2 가 틀린 채 D-6 을 얹으면 원인을 찾을 수 없음 |
| 코드를 그대로 붙여넣음 | 요약해 옮기면 빠진 줄이 생김 |
| 매핑 예외 네 곳을 기계 치환에서 **뺌** | `sed` 로 일괄 치환하면 장식 선이 폼 컨트롤 색이 됨 |

## 완료 조건

1. 기본으로 들어가면 **다크 화면**이 뜬다. 설정에서 라이트로 바꾸면 유지된다.
2. `app/globals.css` 에 `--paper`·`--ink`·`--coral`·`--gold`·`--navy`·`--on-fill` 이 **한 글자도 남아 있지 않다.**
3. 주 버튼이 청록(`--a700`)이다. 초록이 아니다.
4. 표 머리글이 대문자가 아니다.
5. `npm run test:arch` 가 통과하고, 새 가드 3개가 **실제로 깨지는 것을 한 번 확인했다.**
6. `docs/implementation/verify.md` 의 e2e 가 전부 통과한다.

## 시작 전에 정해진 것

| 무엇 | 정한 것 | 근거 |
|---|---|---|
| 정본 | 화면 시안 `docs/design/mockup/app.html` | `v2`·`v3`·`v4` 토큰 동일 — 확정값 |
| 기본 테마 | **다크.** 라이트는 토글 | 사용자 선호. 시안 팔레트는 라이트 정본으로 보존 |
| 코드 폰트 | JetBrains Mono | 사용자 선호 |
| 시안 보정 | `--tx3`·`--amber`·`--a400`·`--bd2` 네 개 | WCAG 2.1 미달 (design-system.md "시안에서 보정한 것") |
| 의미색 알약 | 하드코딩 → 토큰 승격 | 시안이 `#FDF4E6` 식이라 다크 짝을 만들 수 없었음 |
| 주 버튼 | `--green` → `--a700` | 한 색에 "정상"과 "주 동작" 두 의미를 담고 있었음 |

색의 근거와 역할은 `docs/design-system.md` v2.0 이 정본이다. 이 문서는 **바꾸는 순서**만 적는다.

---

## D-0 · 폰트

`app/globals.css` 맨 위에 넣는다.

```css
@import url('https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500&display=swap');
```

> 외부 폰트를 하나 더 받는 것이 `06-tech-choices.md` 의 "외부 서비스를 늘리지 않는다" 와 부딪힌다. 이것은 **수탁자가 아니라 정적 자산**이라 계약·점검 대상이 아니다. 그래도 운영에서 외부 요청을 줄이려면 단계 9 에서 `public/fonts/` 로 내려 `@font-face` 로 바꾼다. 지금은 바꾸지 않는다.

## D-1 · 토큰 블록 교체

`app/globals.css` 의 `:root { … }` 와 `@media (prefers-color-scheme: dark) { … }` 와 `:root[data-theme="dark"] { … }` **세 블록을 통째로 지우고** 아래로 바꾼다.

```css
/* 기본은 다크다. 라이트는 고른 사람에게만 준다. */
:root {
  --bg: #17181C;   --hover: #212329;  --sel: #15302C;
  --bd: #2C2E36;   --bd2: #5F6475;
  --tx: #ECEDF0;   --tx2: #A6A9B2;    --tx3: #8A8D96;

  --a900: #8FD9CC; --a700: #5FC0B0;   --a400: #3A7E75;
  --a200: #245049; --a50:  #15302C;   --on-a: #0C1412;

  --red:   #E8817B; --redF:   #3B2322; --redB:   #6E3F3B;
  --amber: #DFB155; --amberF: #362B15; --amberB: #6B552A;
  --green: #6DC48A; --greenF: #16301F; --greenB: #35704A;
  --blue:  #9CABCC; --blueF:  #242939; --blueB:  #4A5570;
  --neutF: #242529;

  --u0: #5A7FA8; --u1: #7AA6D8; --u2: #E0AD5E; --u3: #D4776A; --u4: #B04A3C;
  /* 비용 차트 전용. 좌석 토큰을 가져다 쓰면 다크에서 두 막대가 같은 파랑이 된다. */
  --paid: #5FBFA6; --accrued: #4A6A63;

  --r: 6px;
  --font: 'Pretendard Variable', Pretendard, -apple-system, BlinkMacSystemFont,
          'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif;
  --mono: 'JetBrains Mono', ui-monospace, Menlo, Consolas, monospace;
  color-scheme: dark;
}

/* 라이트 — 화면 시안의 팔레트. WCAG 보정 네 개가 들어가 있다. */
:root[data-theme="light"] {
  --bg: #FFFFFF;   --hover: #F6F6F8;  --sel: #EDF5F4;
  --bd: #E7E6EC;   --bd2: #9693A1;
  --tx: #242424;   --tx2: #6A6A6A;    --tx3: #717073;

  --a900: #0A3F3A; --a700: #0E5C55;   --a400: #709D99;
  --a200: #C9DCDA; --a50:  #EDF5F4;   --on-a: #FFFFFF;

  --red:   #B5392B; --redF:   #FBEDEB; --redB:   #E6B3AB;
  --amber: #9D640C; --amberF: #FDF4E6; --amberB: #E3C68C;
  --green: #2F7D4F; --greenF: #EDF6F0; --greenB: #A9CDB7;
  --blue:  #375281; --blueF:  #EAF1F8; --blueB:  #AEC0D8;
  --neutF: #F1F3F2;

  --u0: #A8C8E8; --u1: #5B8DC8; --u2: #D99A3C; --u3: #C0564A; --u4: #8E2A1E;
  --paid: #2F6F62; --accrued: #9FB9B2;

  color-scheme: light;
}

/* 아무것도 고르지 않았는데 OS 가 라이트면 라이트로 준다. */
@media (prefers-color-scheme: light) {
  :root:not([data-theme="dark"]) {
    --bg: #FFFFFF;   --hover: #F6F6F8;  --sel: #EDF5F4;
    --bd: #E7E6EC;   --bd2: #9693A1;
    --tx: #242424;   --tx2: #6A6A6A;    --tx3: #717073;
    --a900: #0A3F3A; --a700: #0E5C55;   --a400: #709D99;
    --a200: #C9DCDA; --a50:  #EDF5F4;   --on-a: #FFFFFF;
    --red:   #B5392B; --redF:   #FBEDEB; --redB:   #E6B3AB;
    --amber: #9D640C; --amberF: #FDF4E6; --amberB: #E3C68C;
    --green: #2F7D4F; --greenF: #EDF6F0; --greenB: #A9CDB7;
    --blue:  #375281; --blueF:  #EAF1F8; --blueB:  #AEC0D8;
    --neutF: #F1F3F2;
    --u0: #A8C8E8; --u1: #5B8DC8; --u2: #D99A3C; --u3: #C0564A; --u4: #8E2A1E;
    --paid: #2F6F62; --accrued: #9FB9B2;
    color-scheme: light;
  }
}
```

> 라이트 값이 두 번 나오는 것은 의도다. CSS 변수는 `@media` 안에서 선언을 **합칠 수 없다** — `[data-theme="light"]` 와 미디어 질의는 서로 다른 조건이라 한쪽으로 묶으면 다른 쪽이 비어버린다.

## D-2 · 토큰 이름 바꾸기

**예외 네 곳을 먼저 손으로 고치고**, 그다음 일괄 치환한다. 순서를 바꾸면 예외를 구분할 수 없다.

### 먼저 손으로 (4곳)

`--line2` 는 대부분 폼 컨트롤 경계라 `--bd2` 가 맞지만, 아래 네 곳은 **장식**이라 `--bd` 여야 한다. 진해진 `--bd2` 가 들어가면 화면이 지저분해진다.

| 행 | 지금 | 바꿀 것 |
|---|---|---|
| 367 | `padding: 16px; border: 1px solid var(--line2)` | `var(--bd)` |
| 557 | `padding: 12px 16px; border: 1px solid var(--line2)` | `var(--bd)` |
| 812 | `border-left: 2px solid var(--line2)` | `var(--bd)` |
| 954 | `border: 1px solid var(--line2); border-radius: 8px` | `var(--bd)` |

403 행의 `background: var(--line2)` (막대 바탕)은 `var(--a200)` 으로 바꾼다. 테두리가 아니라 채움이다.

### 그다음 일괄

```bash
cd app && sed -i \
  -e 's/var(--paper)/var(--bg)/g' \
  -e 's/var(--surface)/var(--bg)/g' \
  -e 's/var(--sunk)/var(--hover)/g' \
  -e 's/var(--ink3)/var(--tx3)/g' \
  -e 's/var(--ink2)/var(--tx2)/g' \
  -e 's/var(--ink)/var(--tx)/g' \
  -e 's/var(--line2)/var(--bd2)/g' \
  -e 's/var(--line)/var(--bd)/g' \
  -e 's/var(--coralF)/var(--redF)/g' \
  -e 's/var(--coral)/var(--red)/g' \
  -e 's/var(--goldF)/var(--amberF)/g' \
  -e 's/var(--gold)/var(--amber)/g' \
  -e 's/var(--navyF)/var(--blueF)/g' \
  -e 's/var(--navy)/var(--blue)/g' \
  -e 's/var(--on-fill)/var(--on-a)/g' \
  globals.css
```

치환 **순서는 상관없다.** 패턴에 닫는 괄호가 들어 있어 `var(--ink)` 는 `var(--ink3)` 안에서 걸리지 않는다 — 실제로 순서를 뒤집어 돌려 확인했다. 다만 긴 것부터 적어 두면 나중에 괄호 없는 패턴으로 고칠 때 안전하다.

**`--mono` 와 `--font` 는 치환 목록에 없다.** 이름이 그대로이고 값만 D-1 에서 바뀌었다.

`--green`·`--greenF`·`--u0`~`--u4`·`--paid`·`--accrued` 는 이름이 그대로라 치환하지 않는다. **값만 D-1 에서 바뀌었다.**

### 확인

```bash
grep -c "paper\|--ink\|--line\|coral\|gold\|navy\|on-fill\|surface\|sunk" app/globals.css
```

**0 이 나와야 한다.** 0 이 아니면 남은 것을 손으로 본다.

## D-3 · 주 버튼

136 행.

```css
/* 전 */ .btn--primary { background: var(--green); border-color: var(--green); color: var(--on-fill); }
/* 후 */ .btn--primary { background: var(--a700); border-color: var(--a700); color: var(--on-a); }
.btn--primary:hover { background: var(--a900); border-color: var(--a900); }
```

`--green` 은 "정상" 전용으로 되돌린다. 주 동작과 상태가 같은 색이면 둘 다 안 읽힌다.

## D-4 · 대문자 머리글 제거

16곳이다. 시안에도 Wiz 에도 없는 것이 구현에서 생겼다.

```bash
sed -i -e 's/text-transform: uppercase; letter-spacing: \.07em;//g' \
       -e 's/text-transform: uppercase; letter-spacing: \.04em;//g' \
       app/globals.css
```

지운 자리의 글자 크기를 `design-system.md` 의 타이포 표에 맞춘다 — 표 머리글 **11.5px / 600**. 대문자를 뺐으니 10.5px 는 너무 작다.

## D-5 · 정의되지 않은 토큰

427~428 행이 `var(--bg)` 를 쓰는데 **그 토큰은 지금 존재하지 않는다.** 표 가로 스크롤의 가장자리 흐림이 조용히 작동하지 않고 있었다.

D-1 에서 `--bg` 를 정의했으므로 이제 살아난다. **고치지 말고, 살아난 뒤 모양을 눈으로 확인한다.** 다크에서 흐림 방향이 반대로 보이면 그때 손본다.

이미 `07-pitfalls.md` 50번에 적혀 있다. 가드는 D-7 에 있다.

## D-6 · 테마 토글

### 1) 쿠키를 읽어 `<html>` 에 적는다

`app/layout.tsx`:

```tsx
// Next.js App Router 의 루트 레이아웃. <html> 과 <body> 는 여기서만 렌더한다.
import { cookies } from 'next/headers'
import './globals.css'

export const metadata = { title: '자산 원장' }

/** 쿠키에 적힌 값만 믿는다. 아무 문자열이나 data-theme 에 그대로 넣지 않는다. */
function readTheme(v: string | undefined): 'dark' | 'light' | undefined {
  return v === 'dark' || v === 'light' ? v : undefined
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Next 16 에서 cookies() 는 await 한다.
  const theme = readTheme((await cookies()).get('theme')?.value)
  return (
    <html lang="ko" data-theme={theme}>
      <body>{children}</body>
    </html>
  )
}
```

`localStorage` 로 하지 않는 이유는 첫 그림이 기본 테마로 한 번 번쩍이기 때문이다. 서버가 처음부터 맞는 값을 그린다.

### 2) 바꾸는 api

`app/api/me/theme/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { requireCtx } from '@/core/auth/require-ctx'

export async function POST(req: Request) {
  await requireCtx()
  const { theme } = await req.json().catch(() => ({ theme: null }))
  if (theme !== 'dark' && theme !== 'light') {
    return NextResponse.json({ error: 'BAD_THEME' }, { status: 400 })
  }
  const res = NextResponse.json({ ok: true })
  res.cookies.set('theme', theme, {
    httpOnly: false,          // 화면에서도 읽어 즉시 반영한다
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
  })
  return res
}
```

> 이 쿠키는 세션이 아니다. 로그인 상태를 담지 않으므로 `httpOnly` 가 아니어도 된다. **세션 쿠키 설정을 여기서 복사해 오지 않는다.**

### 3) 설정 화면의 토글

`modules/*/ui.tsx` 가 아니라 **일반 설정 화면**에 둔다 (`screens.md` 의 설정 묶음). 모듈에 넣으면 층 규칙에 걸린다.

```tsx
'use client'
export function ThemeToggle({ current }: { current: 'dark' | 'light' }) {
  async function set(theme: 'dark' | 'light') {
    const res = await fetch('/api/me/theme', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ theme }),
    }).catch(() => null)
    // 응답을 확인하지 않으면 실패해도 바뀐 것처럼 보인다 (07-pitfalls 47 과 같은 실수).
    if (!res?.ok) return
    document.documentElement.setAttribute('data-theme', theme)
  }
  return (
    <div className="seg">
      <button className={current === 'dark' ? 'on' : ''} onClick={() => set('dark')}>어두움</button>
      <button className={current === 'light' ? 'on' : ''} onClick={() => set('light')}>밝음</button>
    </div>
  )
}
```

## D-7 · 가드

`tests/arch/design.test.ts` 를 새로 만든다. **셋 다 일부러 깨뜨려 빨개지는 것을 확인한 뒤** 되돌린다 — 통과만 하는 검사는 가드가 아니다 (07-pitfalls 41·43·45·48 이 전부 같은 실수였다).

```ts
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

const css = readFileSync('app/globals.css', 'utf8')
const doc = readFileSync('docs/design-system.md', 'utf8')

/** `:root { … }` 안의 --토큰 이름을 모은다. */
function declared(block: string): Set<string> {
  return new Set([...block.matchAll(/--([a-zA-Z0-9-]+)\s*:/g)].map((m) => m[1]))
}
const rootBlock = css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {')))

describe('디자인 토큰', () => {
  it('쓰는 토큰은 전부 선언되어 있다', () => {
    const used = new Set([...css.matchAll(/var\(--([a-zA-Z0-9-]+)\)/g)].map((m) => m[1]))
    const have = declared(rootBlock)
    const missing = [...used].filter((t) => !have.has(t))
    // 선언하지 않은 변수는 조용히 투명이 된다 (07-pitfalls 50).
    expect(missing, `선언되지 않은 토큰: ${missing.join(', ')}`).toEqual([])
  })

  it('토큰 블록 밖에 리터럴 색이 없다', () => {
    const outside = css.replace(/:root[^{]*\{[^}]*\}/g, '')
                       .replace(/@media[^{]*\{[\s\S]*?\n\}/g, '')
    const hits = [...outside.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) => m[0])
    // 리터럴 색은 다크에서 반드시 깨진다.
    expect(hits, `리터럴 색: ${hits.join(', ')}`).toEqual([])
  })

  it('표 머리글을 대문자로 만들지 않는다', () => {
    expect(css).not.toMatch(/text-transform:\s*uppercase/)
  })

  it('design-system.md 가 선언한 토큰과 css 가 같다', () => {
    const inDoc = new Set([...doc.matchAll(/`--([a-zA-Z0-9-]+)`/g)].map((m) => m[1]))
    const inCss = declared(rootBlock)
    const onlyCss = [...inCss].filter((t) => !inDoc.has(t))
    // 문서와 코드가 어긋나는 것을 아무도 막지 않아 베이지 팔레트가 반년 갔다.
    expect(onlyCss, `문서에 없는 토큰: ${onlyCss.join(', ')}`).toEqual([])
  })
})
```

## D-8 · 검증

`docs/implementation/verify.md` 대로 돌린다. 추가로 **눈으로** 본다 — 정적 검사만 통과한 코드는 검증된 것이 아니다.

| 보는 것 | 어디서 |
|---|---|
| 기본이 다크인가 | 쿠키를 지우고 들어간다 |
| 토글이 유지되는가 | 라이트로 바꾸고 새로고침 |
| 주 버튼이 청록인가 | 자산 등록 화면 |
| 표 머리글이 대문자가 아닌가 | 소프트웨어 현황 |
| 알약 세 겹이 보이는가 | 지원 종료 목록의 판정 네 갈래 |
| 390px 에서 안 밀리는가 | e2e `narrow` |

e2e 에 한 줄 더한다.

```ts
test('기본 테마가 다크다', async ({ page }) => {
  await page.context().clearCookies()
  await loginEither(page)
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  expect(bg).toBe('rgb(23, 24, 28)')
})
```

---

## 뒤에 남는 것

| 항목 | 언제 |
|---|---|
| JetBrains Mono 를 `public/fonts/` 로 내리기 | 단계 9 |
| 시안에 있으나 아직 안 만든 화면 (정합성 점검 등) | 단계 7 — 시안을 보고 만든다 |
| 시안의 `--blue` 채움 | 이 문서에서 신설했다. 시안에 없던 값이므로 실제로 쓰일 때 눈으로 한 번 본다 |
