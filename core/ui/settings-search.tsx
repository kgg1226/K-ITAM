'use client'

import { useId, useState } from 'react'
import Link from 'next/link'
import { searchSettings, type SearchableSetting } from '@/core/domain/settings-search'
import { settingsText as t } from '@/core/locales/ko'

export type SettingSearchItem = SearchableSetting & { href: string }

/**
 * 설정 검색(screens.md "설정 검색", 시안 AdminSettings, 단계 U-6). 세 설정 화면의 머리 오른쪽에 둔다.
 *
 * **찾을 거리는 서버가 권한으로 거른 목록(`settingsOf`)뿐이다** — 이 조각은 받은 것 안에서만 고른다. 숨긴 메뉴가 검색으로
 * 드러나지 않는다. 결과는 "탭 › 항목" 을 굵게, 그 아래 "설정 이름 · 한 줄 설명" 이다.
 */
export function SettingsSearch({ items, locale }: { items: SettingSearchItem[]; locale: string }) {
  const [q, setQ] = useState('')
  const listId = useId()
  const found = searchSettings(items, q)
  const open = q.trim().length > 0

  return (
    <div className="sset">
      <input
        type="search"
        className="input sset__box"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape') setQ('') }}
        placeholder={t.searchPlaceholder}
        aria-label={t.searchLabel}
        aria-controls={open ? listId : undefined}
        aria-expanded={open}
        role="combobox"
        aria-autocomplete="list"
      />
      {open && (
        <div className="sset__res" id={listId} role="listbox" aria-label={t.searchLabel}>
          {found.length === 0 ? (
            <p className="sset__none">{t.searchNone}</p>
          ) : (
            found.map((i) => {
              const [setting, ...tab] = i.path.split(' › ')
              return (
                <Link key={`${i.href}|${i.label}`} href={`/${locale}${i.href}`} role="option" aria-selected={false} onClick={() => setQ('')}>
                  <b>{[...tab, i.label].join(' › ')}</b>
                  <span>{setting} · {i.description}</span>
                </Link>
              )
            })
          )}
          <p className="sset__help">{t.searchHelp}</p>
        </div>
      )}
    </div>
  )
}
