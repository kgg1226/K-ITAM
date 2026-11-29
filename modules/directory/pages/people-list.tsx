import { requireCtx } from '@/core/auth/require-ctx'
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
  searchParams: Promise<{ status?: string }>
}) {
  const ctx = await requireCtx()
  const [{ locale }, q] = await Promise.all([props.params, props.searchParams])
  const status = STATUSES.includes(q.status as PersonStatus) ? (q.status as PersonStatus) : undefined

  const [people, orgTree, roles] = await Promise.all([
    listPeople(ctx, { status }),
    listOrgTree(ctx),
    listJobRoles(ctx),
  ])

  return (
    <section className="people">
      <PageHead title={ko.peopleTitle} desc={ko.peopleHelp} />

      <form className="people__filter" method="get">
        <div>
          <label htmlFor="status">{ko.colStatus}</label>
          <select id="status" name="status" defaultValue={status ?? ''}>
            <option value="">{ko.filterAll}</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>{ko.personStatus[s]}</option>
            ))}
          </select>
        </div>
        <button type="submit" className="btn">조회</button>
      </form>

      <PeopleEditor
        locale={locale}
        people={people}
        orgs={flat(orgTree)}
        roles={roles.map((r) => ({ id: r.id, name: r.name }))}
        canManage={canManageDirectory(ctx)}
        canMarkLeft={canMarkPersonLeft(ctx)}
        // 숨긴 열은 머리째 그리지 않는다 — 값은 service 가 이미 뺐다(07-permissions, 단계 U-4)
        showEmail={canSeeField(ctx, fields.email)}
        showJob={canSeeField(ctx, fields.job)}
        showAssets={canSeeField(ctx, assetHolderRef)}
      />
    </section>
  )
}
