import { requireCtx } from '@/core/auth/require-ctx'
import { canManageDirectory } from '@/core/domain/auth/policy'
import { listJobRoles } from '../service'
import { ko } from '../locales/ko'
import { RoleEditor } from './role-editor'

export default async function RoleListPage() {
  const ctx = await requireCtx()
  const roles = await listJobRoles(ctx)
  return (
    <section className="role">
      <header className="role__head">
        <h1>{ko.roleTitle}</h1>
        <p>{ko.roleHelp}</p>
      </header>
      <RoleEditor roles={roles} canManage={canManageDirectory(ctx)} />
    </section>
  )
}
