// 최고 관리자 설정 › 권한 그룹(screens.md "최고 관리자 설정", 시안 SuperAdminGroups, 03-flows 22). 최고 관리자만.
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { orNotFound, uuidOr404 } from '@/core/http/page-guard'
import { canManagePermissions } from '@/core/domain/auth/policy'
import { getGroup, listAccountChoices, listGroups } from '@/core/app/access/admin'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { GroupEditor } from '@/core/ui/admin-groups'
import { adminText as t } from '@/core/locales/ko'

export default async function AdminGroupsPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ group?: string }>
}) {
  const ctx = await requireCtx()
  if (!canManagePermissions(ctx)) notFound()
  const { locale } = await props.params
  const q = await props.searchParams
  const [groups, accounts] = await Promise.all([listGroups(ctx), listAccountChoices(ctx)])
  const isNew = q.group === 'new'
  const pickedId = isNew ? null : q.group ? uuidOr404(q.group) : groups[0]?.id ?? null
  const group = pickedId ? await orNotFound(getGroup(ctx, pickedId)) : null
  const base = `/${locale}/admin/groups`

  return (
    <section className="admin">
      <header className="settings__head">
        <h1>{t.title}</h1>
        <p>{t.help}</p>
      </header>
      <Tabs items={tabsOf(ctx, '/admin/users')} current="/admin/groups" locale={locale} />

      <div className="admin__grid">
        <aside className="card admin__list">
          <div className="admin__list-head">
            <h2>{t.groupList}</h2>
            <Link className="btn btn--sm" href={`${base}?group=new`}>{t.newGroup}</Link>
          </div>
          <ul>
            {groups.map((g) => (
              <li key={g.id}>
                <Link
                  href={`${base}?group=${g.id}`}
                  aria-current={g.id === group?.id ? 'page' : undefined}
                  className={g.id === group?.id ? 'admin__person on' : 'admin__person'}
                >
                  <span>
                    <b>{g.name}</b>
                    <small>{[g.builtIn ? t.builtIn : null, g.readOnly ? t.readOnly : null, t.people(g.members)].filter(Boolean).join(' · ')}</small>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="form-help">{t.groupsHelp}</p>
        </aside>
        {group || isNew || groups.length === 0 ? (
          <GroupEditor key={group?.id ?? 'new'} locale={locale} group={group} accounts={accounts} />
        ) : null}
      </div>
    </section>
  )
}
