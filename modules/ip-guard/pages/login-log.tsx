import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { canExport } from '@/core/domain/auth/policy'
import { exactIpv4 } from '@/core/domain/ip/cidr'
import { common } from '@/core/locales/ko'
import { pickMany } from '@/core/domain/multi-filter'
import type { QueryValue } from '@/core/domain/multi-filter'
import { orNotFound } from '@/core/http/page-guard'
import { showDate } from '@/core/ui/date'
import { exportLoginsHref } from '@/core/ui/export-pick'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { StatusFilter } from '@/core/ui/status-filter'
import { SummaryBand, SummaryItem } from '@/core/ui/summary-band'
import { FilterBar } from '@/core/ui/filter-bar'
import { ListEmpty } from '@/core/ui/list-empty'
import { countLoginFilters, countLoginWeek, getLogReview, listLoginLogs, LOG_LIMIT, LOGIN_FILTERS } from '../service'
import { myAccount } from '@/core/app/account/names'
import { kstToday } from '@/core/domain/day'
import { LogReviewLine } from './log-review'
import type { LoginFilterDto, LoginTagDto } from '../dto'
import { ko } from '../locales/ko'

/** 결과 꼬리표의 색 — 성공은 칠하지 않는다(04-ui "상태 표시": 급한 것만 색), 실패는 주황, 거부는 빨강 */
const TAG_TONE: Record<LoginTagDto, 'plain' | 'warn' | 'danger'> = {
  SUCCESS: 'plain', WRONG_PASSWORD: 'warn', UNKNOWN_ID: 'warn', IP_NOT_ALLOWED: 'danger', ACCOUNT_LOCKED: 'danger', BLOCKED: 'danger',
  COMPANY_EMAIL_UNVERIFIED: 'danger', COMPANY_SUPERADMIN: 'danger',
  COMPANY_NOT_LISTED: 'danger', COMPANY_ON_LEAVE: 'danger', COMPANY_LEFT: 'danger', COMPANY_LOGIN_REQUIRED: 'danger',
  DEVICE_NOT_REGISTERED: 'warn', SIGNED_IN_ELSEWHERE: 'plain', DEVICE_REVOKED: 'plain', ENDED_LOCKED: 'plain',
}

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: ko.logTitle }

/**
 * 로그인 이력(screens "로그인 이력", 정본 `mockup/u12/Ex11-LoginLog.png`, 03-decisions 13-39 · 13-41 · 13-42). 로그인 이력 조회 권한으로 연다 —
 * 비용처럼 조회도 제한한다(07-permissions). 탭이 없다. 자동 차단 목록은 관리자 설정 › 접속 보안 탭에 있다(05-questions X-8 (ㄱ)).
 *
 * - 요약 카드 넷 — 최근 7일 안의 시도 수(13-41). 누르면 그 결과 버튼으로 거른다(표를 7일로 좁히지 않는다).
 * - 결과 버튼 다섯 — 공통 필터 버튼(여럿 고르면 OR, 13-42). "없는 아이디" 는 꼬리표만, 비밀번호 틀림에 든다.
 * - 계정 칸 — 등록된 계정은 "이름 · 이메일", 아니면 service 가 가린 값(원문은 화면으로 오지 않는다).
 * - 머리 "내보내기" — 내보내기 화면으로, 로그인 이력 · 최근 7일을 골라 둔 채(13-39). `export` 수정이 있을 때만(로그인 이력 조회는 이 화면이 이미 요구한다).
 * - IP 필터 `?ip=`(03-decisions 13-163 · 리뷰 R-69) — IPv4 한 주소와 정확히 같은 줄만. 올바른 주소가 아니면 무시하고 전체를 그린다(오류
 *   아님). 결과 버튼 · 요약 띠와 함께 걸리고, 결과 버튼 줄 오른쪽에 "IP <주소> · 필터 해제"(해제는 `ip` 만 뺀 주소). 접속 보안의 차단 줄
 *   "로그인 이력 보기" 가 이 주소로 온다. 표의 IP 칸에는 링크를 걸지 않는다.
 */
export default async function LoginLogPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ result?: QueryValue; ip?: QueryValue }>
}) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const q = await props.searchParams
  const results = pickMany(q.result, LOGIN_FILTERS)
  // 한 값만 받는다 — 여럿이거나 IPv4 한 주소가 아니면 걸지 않는다(리뷰 R-69)
  const ip = typeof q.ip === 'string' ? exactIpv4(q.ip) : null
  const [logs, week, counts] = await Promise.all([
    orNotFound(listLoginLogs(ctx, { results, ip })),
    orNotFound(countLoginWeek(ctx, { ip })),
    orNotFound(countLoginFilters(ctx, { ip })),
  ])
  // 점검 한 줄(03-flows 25, 리뷰 R-177) — 같은 로그인 이력 조회 권한. 점검자는 저장하는 본인(자동)
  const [review, me] = await Promise.all([getLogReview(ctx), myAccount(ctx.userId)])
  const base = `/${locale}/settings/login-log`
  const href = (picked: readonly string[], withIp: boolean) => {
    const sp = new URLSearchParams()
    for (const r of picked) sp.append('result', r)
    if (withIp && ip) sp.set('ip', ip)
    const s = sp.toString()
    return s ? `${base}?${s}` : base
  }
  // 요약 띠는 그 버튼 하나만 고른 목록 — IP 필터는 들고 간다
  const only = (f: LoginFilterDto) => href([f], true)
  const tone = (f: LoginFilterDto) =>
    (f === 'IP_NOT_ALLOWED' || f === 'ACCOUNT_LOCKED') && week[f] > 0 ? 'danger' as const : null

  return (
    <section className="login-log">
      {/* 묶음 메뉴의 탭 줄 — 목록은 core 가 번호대로 모은다(rulebook 04-ui "묶음 메뉴", 리뷰 R-50) */}
      <Tabs items={tabsOf(ctx, '/settings/login-log')} current="/settings/login-log" locale={locale} />
      <PageHead
        title={ko.logTitle} desc={ko.logHelp}
        primary={canExport(ctx)
          ? <a className="btn" href={exportLoginsHref(locale, { from: week.from, to: week.to })}>{ko.logExportLink}</a>
          : undefined}
      />

      {/*
        요약 띠 — 최근 7일(13-41). 누르면 그 버튼 하나만 고른 목록. 필터 버튼(남은 기록 전부)과 기준이 달라 띠로 남는다(13-117)
      */}
      {/* 요약 띠 위 한 줄 — 지난달분 점검(screens "로그인 이력" 점검 한 줄, 13-241). 설치한 뒤 첫 점검 대상 달 전에는 없다(리뷰 R-346) */}
      {review && <LogReviewLine data={review} today={kstToday()} me={me?.name || '—'} />}

      <SummaryBand label={ko.logCardsLabel}>
        {LOGIN_FILTERS.map((f) => (
          <SummaryItem
            key={f} label={ko.logCardName[f]} value={week[f]} tone={tone(f)}
            href={only(f)} current={results.length === 1 && results[0] === f}
          />
        ))}
      </SummaryBand>

      {/*
        결과 버튼 다섯(13-42) — 공통 필터 버튼. 한 줄이 결과 하나라 OR 로 잠근다. 건수는 남은 기록 전부(IP 필터가 걸리면 그 IP 안).
        고르기 칸이 없어 필터 줄은 버튼만(13-118). IP 필터가 걸려 있으면 버튼 줄 오른쪽에 꼬리표 — 해제 링크의 이름에 주소를 잇는다
        (Modern Web Guidance `accessibility` — 빈 화면의 "필터 해제" 와 가는 곳이 달라 이름을 가른다)
      */}
      <FilterBar label={ko.logFilterLabel} buttons={(
        <>
          <StatusFilter
            path={base} param="result" selected={results} label={ko.logFilterLabel} keep={ip ? { ip } : {}}
            items={[
              { value: null, label: ko.filterAll, count: counts.all },
              ...LOGIN_FILTERS.map((f) => ({ value: f, label: ko.logFilterName[f], count: counts[f] })),
            ]}
          />
          {ip && (
            <p className="login-log__ip">
              <span id="login-log-ip">{ko.logIpTag(ip)}</span>
              <span aria-hidden="true"> · </span>
              <Link id="login-log-ip-clear" href={href(results, false)} aria-labelledby="login-log-ip-clear login-log-ip">
                {common.filterReset}
              </Link>
            </p>
          )}
        </>
      )} />

      {/* 걸러 0건은 "조건에 맞는 기록이 없습니다" 와 필터 해제, 기록이 하나도 없을 때만 "아직 …"(리뷰 R-66 다) */}
      {logs.length === 0 ? (
        <ListEmpty filtered={(results.length > 0 || ip !== null) && counts.total > 0} empty={ko.logEmpty} resetHref={base} />
      ) : (
        <div className="table-scroll" role="region" aria-label={ko.logTitle} tabIndex={0}>
          <table className="login-log__table">
            <thead>
              <tr>
                <th scope="col">{ko.logColAt}</th>
                <th scope="col">{ko.logColAccount}</th>
                <th scope="col">{ko.logColResult}</th>
                <th scope="col">{ko.logColIp}</th>
                <th scope="col">{ko.logColDevice}</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((r) => (
                <tr key={r.id}>
                  <td className="num">{showDate(r.at)}</td>
                  <td className="login-log__who">
                    {r.account ? (
                      <>
                        <span className="login-log__name">{r.account.name}</span>
                        <span className="login-log__email">{r.account.email}</span>
                      </>
                    ) : (
                      <span className="login-log__masked">{r.maskedId ?? '—'}</span>
                    )}
                  </td>
                  <td>
                    <span className={`login-log__tag login-log__tag--${TAG_TONE[r.tag]}`}>{ko.logTag[r.tag]}</span>
                  </td>
                  <td className="num">{r.ip}</td>
                  <td>
                    {r.device ?? '—'}
                    {r.newDevice && <span className="tag">{ko.logNewDevice}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="login-log__note">
        {ko.logNote}{logs.length >= LOG_LIMIT && <> {ko.logLimitNote(LOG_LIMIT)}</>}
      </p>
    </section>
  )
}
