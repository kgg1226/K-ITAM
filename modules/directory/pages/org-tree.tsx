import { requireCtx } from '@/core/auth/require-ctx'
import { canManageDirectory } from '@/core/domain/auth/policy'
import { listOrgTree } from '../service'
import { ko } from '../locales/ko'
import { OrgEditor } from './org-editor'

export default async function OrgTreePage() {
  const ctx = await requireCtx()
  const tree = await listOrgTree(ctx)
  return (
    <section className="org">
      <header className="org__head">
        <h1>{ko.orgTitle}</h1>
        <p>{ko.orgHelp}</p>
      </header>
      <OrgEditor tree={tree} canManage={canManageDirectory(ctx)} />
    </section>
  )
}
