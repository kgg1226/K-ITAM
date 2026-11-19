import { requireCtx } from '@/core/auth/require-ctx'
import { canManageDirectory, canMarkPersonLeft } from '@/core/domain/auth/policy'
import { listJobRoles, listOrgTree, listPeople } from '../service'
import type { OrgNodeDto, PersonStatus } from '../dto'
import { ko } from '../locales/ko'
import { PeopleEditor } from './people-editor'

const STATUSES: PersonStatus[] = ['ACTIVE', 'ON_LEAVE', 'LEFT']

function flat(nodes: OrgNodeDto[], depth = 0): { id: string; name: string; depth: number }[] {
  return nodes.flatMap((n) => [{ id: n.id, name: n.name, depth }, ...flat(n.children, depth + 1)])
}

export default async function PeopleListPage(props: {
  searchParams: Promise<{ status?: string }>
}) {
  const ctx = await requireCtx()
  const q = await props.searchParams
  const status = STATUSES.includes(q.status as PersonStatus) ? (q.status as PersonStatus) : undefined

  const [people, orgTree, roles] = await Promise.all([
    listPeople(ctx, { status }),
    listOrgTree(ctx),
    listJobRoles(ctx),
  ])

  return (
    <section className="people">
      <header className="people__head">
        <h1>{ko.peopleTitle}</h1>
        <p>{ko.peopleHelp}</p>
      </header>

      <form className="people__filter" method="get">
        <div>
          <label htmlFor="status">{ko.colStatus}</label>
          <select id="status" name="status" defaultValue={status ?? ''}>
            <option value="">{ko.filterAll}</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>{ko.statusLabel[s]}</option>
            ))}
          </select>
        </div>
        <button type="submit" className="btn">조회</button>
      </form>

      <PeopleEditor
        people={people}
        orgs={flat(orgTree)}
        roles={roles.map((r) => ({ id: r.id, name: r.name }))}
        canManage={canManageDirectory(ctx)}
        canMarkLeft={canMarkPersonLeft(ctx)}
      />
    </section>
  )
}
