'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { MoreMenu } from '@/core/ui/more-menu'
import type { AttrDefDto } from '../dto'
import { ko } from '../locales/ko'

/**
 * 속성 정의 표의 줄 끝(리뷰 R-43, 기준 그림 U5) — "수정"(보통 단추, 오른쪽에 수정 칸을 연다)과 ⋯(안에 "삭제").
 * 빨간 테두리의 삭제 단추를 줄마다 두면 목록이 빨간 단추로 덮인다 — 되돌리기 어려운 일은 ⋯ 안으로 옮긴다(03-decisions S-2).
 * "수정" 의 id 는 수정 칸이 닫힐 때 초점을 돌려받는 자리다(`AttrEdit`).
 */
export function AttrRowActions({ def, editHref, closeHref, canDelete, editing }: {
  def: AttrDefDto
  editHref: string
  /** 수정 칸을 닫은 표 주소 — 열어 둔 줄을 지우면 여기로 간다 */
  closeHref: string
  canDelete: boolean
  /** 이 줄의 수정 칸이 열려 있다 */
  editing: boolean
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function remove() {
    setBusy(true)
    setError('')
    const res = await fetch(`/api/classification/attr-defs/${def.id}`, { method: 'DELETE' })
    setBusy(false)
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.attrRemoveFailed }))
      setError(j.message ?? ko.attrRemoveFailed)
      return
    }
    if (editing) router.push(closeHref, { scroll: false })
    router.refresh()
  }

  return (
    <>
      <span className="attr-def__row-actions">
        <Link
          id={attrEditButtonId(def.id)} className={editing ? 'btn btn--sm btn--primary' : 'btn btn--sm'}
          href={editHref} scroll={false} aria-current={editing ? 'true' : undefined}
          aria-label={`${def.label} ${ko.attrEdit}`}
        >
          {ko.attrEdit}
        </Link>
        {canDelete && (
          <MoreMenu
            label={ko.attrMore(def.label)} buttonClass="btn btn--sm more__btn" row
            items={[{ label: ko.remove, danger: true, disabled: busy, onSelect: remove }]}
          />
        )}
      </span>
      {error && <p className="attr-def__error" role="alert">{error}</p>}
    </>
  )
}

/** 줄의 "수정" 단추 id — 수정 칸이 닫히면 초점을 여기로 돌려준다 */
export const attrEditButtonId = (id: string) => `attr-edit-${id}`
