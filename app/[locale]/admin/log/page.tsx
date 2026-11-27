// 최고 관리자 설정 › 권한 변경 기록(screens.md, 07-permissions "ISMS-P 관점"). 최고 관리자만.
// "실제 권한 내보내기" 는 권한 검토 증적이다(2.5.5) — /api/admin/permissions/export.
import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { canManagePermissions } from '@/core/domain/auth/policy'
import { listPermissionChanges } from '@/core/app/access/admin'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { showDate } from '@/core/ui/date'
import { adminText as t } from '@/core/locales/ko'

export default async function AdminLogPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  if (!canManagePermissions(ctx)) notFound()
  const { locale } = await props.params
  const rows = await listPermissionChanges(ctx)

  return (
    <section className="admin">
      <PageHead title={t.title} desc={t.help} />
      <Tabs items={tabsOf(ctx, '/admin/users')} current="/admin/log" locale={locale} />

      <section className="card admin__log">
        <div className="admin__list-head">
          <h2>{t.logTitle} <span className="count">{rows.length}</span></h2>
          <a className="btn btn--sm" href="/api/admin/permissions/export" download>{t.exportCsv}</a>
        </div>
        <p className="form-help">{t.logHelp} {t.exportHelp}</p>
        {rows.length === 0 ? (
          <p className="empty">{t.logEmpty}</p>
        ) : (
          <div className="table-scroll">
            <table className="admin__table admin__table--log">
              <thead>
                <tr><th>{t.colAt}</th><th>{t.colBy}</th><th>{t.colKind}</th><th>{t.colTarget}</th><th>{t.colReason}</th></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="num nowrap">{showDate(r.at)}</td>
                    <td>{r.by}</td>
                    <td>{r.kind}</td>
                    <td>{r.target}</td>
                    <td>
                      {r.reason}
                      <details className="admin__diff">
                        <summary>{t.showDiff}</summary>
                        <dl>
                          <dt>{t.colBefore}</dt><dd className="mono">{r.before}</dd>
                          <dt>{t.colAfter}</dt><dd className="mono">{r.after}</dd>
                        </dl>
                      </details>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </section>
  )
}
