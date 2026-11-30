import { requireCtx } from '@/core/auth/require-ctx'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { canManageDirectory, canMarkPersonLeft, canSeeField } from '@/core/domain/auth/policy'
import { listJobRoles, listOrgTree, listPeople } from '../service'
import type { OrgNodeDto, PersonStatus } from '../dto'
import { ko } from '../locales/ko'
import { PeopleEditor } from './people-editor'
import { assetHolderRef, fields } from '../visibility'

const STATUSES: PersonStatus[] = ['ACTIVE', 'ON_LEAVE', 'LEFT']

function flat(nodes: OrgNodeDto[], depth = 0): { id: string; name: string; depth: number }[] {
  return nodes.flatMap((n) => [{ id: n.id, name: n.name, depth }, ...flat(n.children, depth + 1)])
}

export default async function PeopleListPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ status?: string; orgId?: string; jobRoleId?: string }>
}) {
  const ctx = await requireCtx()
  const [{ locale }, q] = await Promise.all([props.params, props.searchParams])
  const status = STATUSES.includes(q.status as PersonStatus) ? (q.status as PersonStatus) : undefined
  // "퇴사 제외"(재직 + 휴직) — 소속 인원 숫자에서 오는 목록(03-decisions 13-53)
  const current = q.status === 'CURRENT'
  const showJob = canSeeField(ctx, fields.job)

  const [orgTree, roles] = await Promise.all([listOrgTree(ctx), listJobRoles(ctx)])
  const orgs = flat(orgTree)
  // 조직 · 직무 필터(step-U U-12k) — 목록에 있는 값만 받는다. 조직은 하위 조직까지(13-44), 직무는 직무가 보일 때만
  const orgTreeId = orgs.some((o) => o.id === q.orgId) ? q.orgId : undefined
  const jobRoleId = showJob && roles.some((r) => r.id === q.jobRoleId) ? q.jobRoleId : undefined
  const people = await listPeople(ctx, { status, current, orgTreeId, jobRoleId })

  return (
    <section className="people">
      {/* 묶음 메뉴의 탭 줄 — 목록은 core 가 번호대로 모은다(rulebook 04-ui "묶음 메뉴", 리뷰 R-50) */}
      <Tabs items={tabsOf(ctx, '/people')} current="/people" locale={locale} />
      <PageHead title={ko.peopleTitle} desc={ko.peopleHelp} />

      <form className="people__filter" method="get">
        <div>
          <label htmlFor="status">{ko.colStatus}</label>
          <select id="status" name="status" defaultValue={current ? 'CURRENT' : (status ?? '')}>
            <option value="">{ko.filterAll}</option>
            <option value="CURRENT">{ko.personStatusCurrent}</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>{ko.personStatus[s]}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="orgId">{ko.colOrg}</label>
          <select id="orgId" name="orgId" defaultValue={orgTreeId ?? ''}>
            <option value="">{ko.filterAll}</option>
            {orgs.map((o) => (
              <option key={o.id} value={o.id}>{' '.repeat(o.depth * 2)}{o.name}</option>
            ))}
          </select>
        </div>
        {showJob && (
          <div>
            <label htmlFor="jobRoleId">{ko.colRole}</label>
            <select id="jobRoleId" name="jobRoleId" defaultValue={jobRoleId ?? ''}>
              <option value="">{ko.filterAll}</option>
              {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </div>
        )}
        <button type="submit" className="btn">조회</button>
      </form>

      <PeopleEditor
        locale={locale}
        people={people}
        orgs={orgs}
        roles={roles.map((r) => ({ id: r.id, name: r.name }))}
        canManage={canManageDirectory(ctx)}
        canMarkLeft={canMarkPersonLeft(ctx)}
        // 숨긴 열은 머리째 그리지 않는다 — 값은 service 가 이미 뺐다(07-permissions, 단계 U-4)
        showEmail={canSeeField(ctx, fields.email)}
        showJob={showJob}
        showAssets={canSeeField(ctx, assetHolderRef)}
      />
    </section>
  )
}
