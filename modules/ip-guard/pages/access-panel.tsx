import Link from 'next/link'
import type { PanelProps } from '@/core/slots'
import { kstToday } from '@/core/domain/day'
import { myAccount } from '@/core/app/account/names'
import { accessLocationHref } from '@/core/ui/links'
import { listAccessLocations } from '../service'
import { ko } from '../locales/ko'
import { AccessCredit, AccessRows } from './access-rows'

const t = ko.access

/** 구획에 보일 줄 수(screens "접속 위치" — 최근 5줄 + "전체 n건 →") */
const RECENT = 5

/**
 * 임직원 상세 · 자산 상세의 "접속 위치" 구획(screens "접속 위치", 03-flows 30 "표시"). 로그인 이력 조회 권한일 때만(조각의 `can`), 0건이면
 * 그리지 않는다. 꺼진 뒤에도 받은 기록은 보이고, "확인" 만 없다.
 */
export async function AccessSection({ ctx, locale, subjectId, side }: PanelProps & { side: 'person' | 'asset' }) {
  if (!subjectId) return null
  const list = await listAccessLocations(ctx, side === 'person' ? { personId: subjectId, take: RECENT } : { assetId: subjectId, take: RECENT })
  if (list.total === 0) return null
  const me = (await myAccount(ctx.userId))?.name || '—'
  const id = `access-${side}-title`
  return (
    <section className="info-card access-section" aria-labelledby={id}>
      <h2 className="info-card__title" id={id}>{t.title}</h2>
      <AccessRows rows={list.rows} who={side === 'person' ? 'asset' : 'person'} locale={locale} on={list.on} today={kstToday()} me={me} />
      {list.total > RECENT && (
        <p className="access-section__more">
          <Link href={accessLocationHref(locale, side === 'person' ? { person: subjectId } : { asset: subjectId })}>{t.more(list.total)}</Link>
        </p>
      )}
      <AccessCredit />
    </section>
  )
}

export default async function PersonAccess(props: PanelProps) {
  return AccessSection({ ...props, side: 'person' })
}
