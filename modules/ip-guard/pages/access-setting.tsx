import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { canManageAccessLocation } from '@/core/domain/auth/policy'
import { getAccessLocationSetting } from '@/core/app/settings/access-location'
import { showDate } from '@/core/ui/date'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { countryOptions } from '@/core/ui/countries'
import { kstToday } from '@/core/domain/day'
import { listWorkLocations } from '@/modules/directory/reads'
import { adminText } from '@/core/locales/ko'
import { ko } from '../locales/ko'
import { AccessCityCheck, AccessNoticeForm, AccessOff, WorkLocationList } from './access-setting-form'

const t = ko.access

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: adminText.title }

/**
 * 최고 관리자 설정 › "접속 위치"(screens "접속 위치", 03-flows 30 "켜기" · "끄기" · "근무지", 03-decisions 13-257 ②). 설명 문장은 두지 않는다
 * (design-system v3.9) — 상태 한 줄, 꺼져 있으면 공지 세 칸 + "켜기", 켜져 있으면 공지문 보기 · 바꿔 올리기 · "끄기". 아래 근무지 목록과
 * "도시도 판정". 최고 관리자가 아니면 없는 화면이다(404).
 */
export default async function AccessSettingPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  if (!canManageAccessLocation(ctx)) notFound()
  const { locale } = await props.params
  const [s, places] = await Promise.all([getAccessLocationSetting(ctx), listWorkLocations(ctx)])
  const on = s.enabledAt !== null

  return (
    <section className="admin access-setting">
      <PageHead title={adminText.title} />
      <Tabs items={tabsOf(ctx, '/admin/groups')} current="/admin/access-location" locale={locale} />

      <section className="card access-setting__card" aria-labelledby="access-state-title">
        <h2 id="access-state-title" className="access-setting__title">{t.title}</h2>
        <p className="access-setting__state" role="status">
          {on ? (
            <>
              <b className="access-setting__on">{t.stateOn}</b>
              {s.noticeDate && s.noticeMethod && <> · {t.stateNotice(showDate(s.noticeDate), t.method[s.noticeMethod]!)}</>}
            </>
          ) : <span>{t.stateOff}</span>}
        </p>
        {on ? (
          <>
            <p className="access-setting__notice">
              {s.noticeFilename && <a href="/api/ip-guard/access-location/notice" download>{t.noticeView}</a>}
            </p>
            <AccessNoticeForm mode="replace" today={kstToday()} date={s.noticeDate} method={s.noticeMethod} />
            <AccessOff />
          </>
        ) : (
          <AccessNoticeForm mode="enable" today={kstToday()} date={s.noticeDate} method={s.noticeMethod} />
        )}
      </section>

      <section className="card access-setting__card" aria-labelledby="access-places-title">
        <h2 id="access-places-title" className="access-setting__title">{t.places}</h2>
        <WorkLocationList places={places} countries={countryOptions()} />
        <AccessCityCheck on={s.cityCheck} />
      </section>
    </section>
  )
}
