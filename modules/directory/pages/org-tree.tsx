import { requireCtx } from '@/core/auth/require-ctx'
import { Panels } from '@/core/ui/panels'
import { canDeleteOrg, canManageDirectory } from '@/core/domain/auth/policy'
import { listOrgTree } from '../service'
import { ko } from '../locales/ko'
import { OrgEditor } from './org-editor'

export default async function OrgTreePage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const tree = await listOrgTree(ctx)
  return (
    <section className="org">
      <header className="org__head">
        <h1>{ko.orgTitle}</h1>
        <p>{ko.orgHelp}</p>
      </header>
      {/* 위 층 모듈의 요약(예: 월 비용)은 조각으로 받는다 — 이 화면(층 0)은 그 모듈을 모른다 */}
      <Panels ctx={ctx} place="org.summary" locale={locale} />
      <OrgEditor tree={tree} canManage={canManageDirectory(ctx)} canDelete={canDeleteOrg(ctx)} />
    </section>
  )
}
