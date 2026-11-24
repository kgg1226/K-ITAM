// 최고 관리자 설정 › 사용자별 권한(screens.md "최고 관리자 설정", 시안 SuperAdminUsers, 03-flows 22). 최고 관리자만.
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { orNotFound } from '@/core/http/page-guard'
import { canManagePermissions } from '@/core/domain/auth/policy'
import { getUserPermissions, listGrantCandidates, listPermissionHolders } from '@/core/app/access/admin'
import { managedByOf, tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { GrantAccount, UserPermEditor } from '@/core/ui/admin-users'
import { adminText as t } from '@/core/locales/ko'

export default async function AdminUsersPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ user?: string }>
}) {
  const ctx = await requireCtx()
  // 화면이 있다는 것도 드러내지 않는다 — 판정은 policy 한 곳에 둔다
  if (!canManagePermissions(ctx)) notFound()
  const { locale } = await props.params
  const q = await props.searchParams
  const [holders, candidates] = await Promise.all([listPermissionHolders(ctx), listGrantCandidates(ctx)])
  const userId = typeof q.user === 'string' && q.user ? q.user : holders[0]?.userId
  // 관리 책임자 칸은 사람으로 찾는다 — 계정에 이어진 임직원의 것(단계 U-5)
  const dto = userId ? await orNotFound(getUserPermissions(ctx, userId)) : null
  const managed = dto?.personId ? await managedByOf(ctx, [dto.personId]) : new Map()
  const base = `/${locale}/admin/users`

  return (
    <section className="admin">
      <header className="settings__head">
        <h1>{t.title}</h1>
        <p>{t.help}</p>
      </header>
      <Tabs items={tabsOf(ctx, '/admin/users')} current="/admin/users" locale={locale} />

      <div className="admin__grid">
        <aside className="card admin__list">
          <div className="admin__list-head">
            <h2>{t.holders}</h2>
            <GrantAccount locale={locale} candidates={candidates} />
          </div>
          <ul>
            {holders.map((h) => (
              <li key={h.userId}>
                <Link
                  href={`${base}?user=${encodeURIComponent(h.userId)}`}
                  aria-current={h.userId === userId ? 'page' : undefined}
                  className={h.userId === userId ? 'admin__person on' : 'admin__person'}
                >
                  <span>
                    <b>{h.name}</b>
                    <small>{h.org ?? '—'}{!h.superadmin && h.tags.length === 0 ? ` · ${t.noGroup}` : ''}</small>
                  </span>
                  <span className="admin__tags">
                    {h.superadmin && <span className="tag tag--warn">{t.superadmin}</span>}
                    {h.tags.map((g) => <span key={g} className="tag tag--quiet">{g}</span>)}
                    {h.locked && <span className="tag tag--quiet">{t.locked}</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="form-help">{t.holdersHelp}</p>
        </aside>
        {dto ? <UserPermEditor key={dto.userId} dto={dto} managed={(dto.personId && managed.get(dto.personId)) || []} /> : <p className="empty">{t.pick}</p>}
      </div>
    </section>
  )
}
