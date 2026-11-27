// 서버 컴포넌트. 데이터를 서버에서 읽어 dto 로만 내려보낸다.
import { requireCtx } from '@/core/auth/require-ctx'
import { canDeleteClassification, canManageClassification } from '@/core/domain/auth/policy'
import { PageHead } from '@/core/ui/page-head'
import { listClassTree } from '../service'
import { ko } from '../locales/ko'
import { ClassEditor } from './class-editor'

export default async function ClassTreePage() {
  const ctx = await requireCtx()
  const tree = await listClassTree(ctx)
  const canManage = canManageClassification(ctx)

  return (
    <section className="classification">
      <PageHead title={ko.classTitle} desc={ko.classHelp} />
      <ClassEditor tree={tree} canManage={canManage} canDelete={canDeleteClassification(ctx)} />
    </section>
  )
}
