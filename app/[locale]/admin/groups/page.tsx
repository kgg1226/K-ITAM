// 관리자 설정 › 권한 그룹(screens.md "관리자 설정", 시안 SuperAdminGroups, 03-flows 22). 최고 관리자만.
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { orNotFound, uuidOr404 } from '@/core/http/page-guard'
import { canManagePermissions } from '@/core/domain/auth/policy'
import { getGroup, listGroups } from '@/core/app/access/admin'
import { adminSettingsHead } from '@/core/app/settings/admin-head'
import { AdminSettingsHead } from '@/core/ui/admin-settings-head'
import { GroupEditor } from '@/core/ui/admin-groups'
import { adminText as t, settingsText } from '@/core/locales/ko'

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: settingsText.adminTitle }

export default async function AdminGroupsPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ group?: string }>
}) {
  const ctx = await requireCtx()
  if (!canManagePermissions(ctx)) notFound()
  const { locale } = await props.params
  const q = await props.searchParams
  const groups = await listGroups(ctx)
  const isNew = q.group === 'new'
  const pickedId = isNew ? null : q.group ? uuidOr404(q.group) : groups[0]?.id ?? null
  const group = pickedId ? await orNotFound(getGroup(ctx, pickedId)) : null
  const base = `/${locale}/admin/groups`

  return (
    <section className="admin">
      <AdminSettingsHead head={await adminSettingsHead(ctx)} current="/admin/groups" locale={locale} />

      <div className="admin__grid">
        <aside className="card admin__list">
          <div className="admin__list-head">
            <h2 title={t.groupsHelp}>{t.groupList}</h2>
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
        </aside>
        {group || isNew || groups.length === 0 ? (
          <GroupEditor key={group?.id ?? 'new'} locale={locale} group={group} />
        ) : null}
      </div>
    </section>
  )
}
