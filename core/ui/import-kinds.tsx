'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useId } from 'react'
import { importHref } from '@/core/ui/links'

/**
 * 가져오기 종류 선택(screens/integrity "가져오기 공통", 03-decisions 13-387 · 리뷰 R-322). 넓은 화면은 세그먼트 버튼(링크), 480px 이하는
 * 같은 값의 선택 칸 하나 — 가로 스크롤을 쓰지 않는다. 종류가 하나뿐이면 부르는 쪽이 그리지 않는다.
 * 종류를 바꾸면 주소가 바뀌어 종류 화면을 새로 그린다 — 선택한 파일 · 미리보기는 남지 않는다(저장 전이라 확인 창은 없다, 14-0 "선택").
 */
export function ImportKinds({ locale, kinds, current, label }: {
  locale: string
  kinds: readonly { kind: string; label: string }[]
  current: string
  label: string
}) {
  const router = useRouter()
  const id = useId()
  return (
    <div className="import-kinds">
      <nav className="seg import-kinds__seg" aria-label={label}>
        {kinds.map((k) => (
          <Link key={k.kind} href={importHref(locale, k.kind)} className={k.kind === current ? 'on' : undefined}
            aria-current={k.kind === current ? 'page' : undefined} scroll={false}>
            {k.label}
          </Link>
        ))}
      </nav>
      <div className="import-kinds__pick">
        <label htmlFor={id}>{label}</label>
        <select id={id} value={current} onChange={(e) => router.push(importHref(locale, e.target.value), { scroll: false })}>
          {kinds.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
        </select>
      </div>
    </div>
  )
}
