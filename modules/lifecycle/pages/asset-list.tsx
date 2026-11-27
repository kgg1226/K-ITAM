import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { AutoFilter } from '@/core/ui/auto-filter'
import { StatusFilter } from '@/core/ui/status-filter'
import { showDate } from '@/core/ui/date'
import { canRegisterAsset, canSeeField } from '@/core/domain/auth/policy'
import { listLeafClasses } from '@/modules/classification/reads'
import { listAssignablePeople, listOrgOptions } from '@/modules/directory/reads'
import { countAssetsByStatus, listAssets, type AssetFilter, type DateWindow } from '../service'
import type { OpStatus } from '../dto'
import { dayClass, dayText } from '../rules'
import { managerText } from '@/core/locales/ko'
import { ko } from '../locales/ko'
import { fields } from '../visibility'

const OPS: OpStatus[] = ['IN_USE', 'WIPE_REQUIRED', 'IN_STOCK', 'REPAIR', 'DISPOSED']
const WINDOWS: DateWindow[] = ['month', 'past']
/** 필터 버튼의 값과 순서(03-decisions 13-2) — 전체(값 없음) · 사용 중 · 재고 · 초기화 필요 · 수리 중 · 분실 · 폐기 */
const BUTTONS = ['IN_USE', 'IN_STOCK', 'WIPE_REQUIRED', 'REPAIR', 'LOST', 'DISPOSED'] as const
type Button = (typeof BUTTONS)[number]

type Query = {
  classId?: string
  /** 필터 버튼(13-2). 대시보드 · 오늘 할 일 카드가 예전에 쓰던 `opStatus` 도 같은 뜻으로 받는다 */
  status?: string
  opStatus?: string
  holderId?: string
  orgId?: string
  warranty?: string
  eol?: string
  auditUnchecked?: string
  managerLeft?: string
  q?: string
}

/** 질의 값을 목록 안의 값으로만 좁힌다. 그대로 넘기면 Prisma 까지 내려가 500 이 된다. */
function pick<T extends string>(value: string | undefined, allowed: readonly T[]): T | undefined {
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : undefined
}

export default async function AssetListPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<Query>
}) {
  const ctx = await requireCtx()
  const tabs = tabsOf(ctx, '/assets')
  const { locale } = await props.params
  const q = await props.searchParams

  // 사용자가 이 사람에게 숨김이면 사용자 · 조직 필터를 그리지 않는다. 주소로 넣어도 service 가 무시한다(05-questions U4-5).
  const seeHolder = canSeeField(ctx, fields.holder)
  // 등록 · "관리 책임자 재지정 필요" 거르기는 `asset` 수정 권한에게만(05-questions X-2)
  const canRegister = canRegisterAsset(ctx)

  // 고를 수 있는 값을 먼저 읽는다. 자산 질의는 이 목록에 있는 id 만 받는다.
  const [classes, people, orgs] = await Promise.all([
    listLeafClasses(ctx),
    seeHolder ? listAssignablePeople(ctx) : Promise.resolve([]),
    seeHolder ? listOrgOptions(ctx) : Promise.resolve([]),
  ])

  // 버튼 밖의 조건 — 목록과 건수가 같은 것을 쓴다(04-ui "필터 버튼": 같은 조건 · 같은 권한)
  const status: Button | undefined = pick(q.status, BUTTONS) ?? pick(q.opStatus, OPS)
  const filter: AssetFilter = {
    classId: pick(q.classId, classes.map((c) => c.id)),
    holderId: pick(q.holderId, people.map((p) => p.id)),
    orgId: pick(q.orgId, orgs.map((o) => o.id)),
    warranty: pick(q.warranty, WINDOWS),
    eol: pick(q.eol, WINDOWS),
    auditUnchecked: q.auditUnchecked === '1' || undefined,
    // 관리 책임자 재지정 필요 — 맡은 사람이 퇴사한 자산만(02-data-model `asset.managerId`). 고칠 수 있는 사람에게만 보인다
    managerLeft: canRegister && q.managerLeft === '1' ? true : undefined,
    q: q.q?.trim() || undefined,
  }
  const [rows, counts] = await Promise.all([
    listAssets(ctx, {
      ...filter,
      ...(status === 'LOST' ? { lost: true } : status ? { opStatus: status } : {}),
    }),
    countAssetsByStatus(ctx, filter),
  ])
  const keep = {
    classId: q.classId, holderId: q.holderId, orgId: q.orgId, warranty: q.warranty, eol: q.eol,
    auditUnchecked: q.auditUnchecked, managerLeft: q.managerLeft, q: q.q,
  }
  const buttonLabel = (b: Button) => (b === 'LOST' ? ko.incidentStatus.LOST! : ko.opStatus[b]!)

  return (
    <section className="assets">
      <Tabs items={tabs} current="/assets" locale={locale} />
      <PageHead
        title={ko.listTitle}
        desc={ko.listHelp}
        primary={canRegister ? <Link className="btn btn--primary" href={`/${locale}/assets/new`}>{ko.addAsset}</Link> : undefined}
      />

      {/*
        필터 버튼(03-decisions 13-2) — "전체" 는 폐기를 포함한다. 0건인 버튼은 맨 끝 ⋯ 안으로 접고, 고른 버튼은 0건이어도 줄에 남긴다.
        한 번에 하나만 고른다(13-7 전까지)
      */}
      <StatusFilter
        path={`/${locale}/assets`} param="status" current={status ?? null} keep={keep} label={ko.colOpStatus} collapseEmpty
        items={[
          { value: null, label: ko.filterAll, count: counts.total },
          ...BUTTONS.map((b) => ({ value: b, label: buttonLabel(b), count: counts[b] })),
        ]}
      />

      {/* 고르면 곧바로 거른다 — "조회" 버튼 없음(03-decisions S-1). 운영 상태 · 사고 상태는 위 필터 버튼이 맡는다 */}
      <AutoFilter className="assets__filter" label={ko.listTitle}>
        {/* 고른 필터 버튼을 들고 간다 — 고르기 칸을 바꿔도 버튼이 풀리지 않게 */}
        {status && <input type="hidden" name="status" value={status} />}
        <div>
          <label htmlFor="classId">{ko.colClass}</label>
          <select id="classId" name="classId" defaultValue={q.classId ?? ''}>
            <option value="">{ko.filterAll}</option>
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.code})</option>)}
          </select>
        </div>
        {seeHolder && (
          <>
            <div>
              <label htmlFor="holderId">{ko.filterHolder}</label>
              <select id="holderId" name="holderId" defaultValue={q.holderId ?? ''}>
                <option value="">{ko.filterAll}</option>
                {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="orgId">{ko.filterOrg}</label>
              <select id="orgId" name="orgId" defaultValue={q.orgId ?? ''}>
                <option value="">{ko.filterAll}</option>
                {orgs.map((o) => <option key={o.id} value={o.id}>{o.path}</option>)}
              </select>
            </div>
          </>
        )}
        <div>
          <label htmlFor="warranty">{ko.filterWarranty}</label>
          <select id="warranty" name="warranty" defaultValue={q.warranty ?? ''}>
            <option value="">{ko.filterAll}</option>
            <option value="month">{ko.windowMonth}</option>
            <option value="past">{ko.windowPast}</option>
          </select>
        </div>
        <div>
          <label htmlFor="eol">{ko.filterEol}</label>
          <select id="eol" name="eol" defaultValue={q.eol ?? ''}>
            <option value="">{ko.filterAll}</option>
            <option value="month">{ko.windowMonth}</option>
            <option value="past">{ko.windowPast}</option>
          </select>
        </div>
        <div className="assets__check">
          <input id="auditUnchecked" name="auditUnchecked" type="checkbox" value="1"
            defaultChecked={q.auditUnchecked === '1'} />
          <label htmlFor="auditUnchecked">{ko.filterAudit}</label>
        </div>
        {canRegister && (
          <div className="assets__check">
            <input id="managerLeft" name="managerLeft" type="checkbox" value="1" defaultChecked={q.managerLeft === '1'} />
            <label htmlFor="managerLeft">{managerText.left}</label>
          </div>
        )}
        <div>
          <label htmlFor="q">{ko.searchAsset}</label>
          <input id="q" name="q" type="search" defaultValue={q.q ?? ''} />
        </div>
      </AutoFilter>

      {rows.length === 0 ? (
        <p className="assets__empty">{ko.listEmpty}</p>
      ) : (
        <div className="assets__scroll">
          <table className="assets__table">
            <thead>
              <tr>
                <th>{ko.colNo}</th><th>{ko.colName}</th><th>{ko.colClass}</th>
                <th>{ko.colHolder}</th><th>{ko.colOpStatus}</th><th>{ko.colTags}</th>
                <th>{ko.colWarranty}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="assets__no">
                    <Link href={`/${locale}/assets/${r.id}`}>{r.assetNo}</Link>
                  </td>
                  <td>{r.name}</td>
                  <td>{r.classPath}</td>
                  {/* 숨김이면 칸이 오지 않는다 — 본인 자산만 이름이 있다 */}
                  <td>{r.holderName ?? ''}</td>
                  <td>
                    <span className={`chip chip--${r.opStatus.toLowerCase()}`}>
                      {ko.opStatus[r.opStatus]}
                    </span>
                  </td>
                  <td>
                    {r.incidentStatus !== 'NONE' && (
                      <span className={`chip chip--${r.incidentStatus.toLowerCase()}`}>
                        {ko.incidentStatus[r.incidentStatus]}
                      </span>
                    )}
                    {r.auditUnchecked && <span className="tag">{ko.auditTag}</span>}
                  </td>
                  <td className="assets__num">
                    {r.warrantyUntil ? (
                      <>
                        {showDate(r.warrantyUntil)}
                        <small className={`dday ${dayClass(r.warrantyDays)}`}>
                          {dayText(r.warrantyDays, ko.warrantyEnded)}
                        </small>
                      </>
                    ) : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
