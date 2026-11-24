import { requireCtx } from '@/core/auth/require-ctx'
import { canDeleteJobRole, canManageJobGrade } from '@/core/domain/auth/policy'
import { GradeTag } from '@/core/ui/grade-tag'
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

      {/* 보안 등급이란 — 기준 문구의 기본값(screens.md, 03-decisions 7-7). 1 · 2 · 3점을 모두 보인다.
          "기준 편집" 은 권한이 생긴 뒤 U-8 에서 만든다. */}
      <section className="role__about" aria-labelledby="role-about">
        <p className="role__about-head">
          <strong id="role-about">{ko.aboutTitle}</strong>
          <span>{ko.aboutHelp}</span>
        </p>
        <div className="role__about-scroll">
          <table className="role__about-table">
            <thead>
              <tr>
                <th aria-label="기준" />
                <th>{ko.aboutHead.c}</th>
                <th>{ko.aboutHead.i}</th>
                <th>{ko.aboutHead.a}</th>
              </tr>
            </thead>
            <tbody>
              {ko.aboutRows.map((r) => (
                <tr key={r.label}>
                  <th scope="row">{r.label}</th>
                  <td>{r.c}</td>
                  <td>{r.i}</td>
                  <td>{r.a}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="role__about-sum">
          <span>{ko.aboutSum}</span>
          {ko.aboutBands.map((b) => (
            <span key={b.grade} className="role__band">
              <GradeTag grade={b.grade} />
              <span className="role__band-range">{b.range}</span>
            </span>
          ))}
        </p>
      </section>

      <RoleEditor roles={roles} canManage={canManageJobGrade(ctx)} canDelete={canDeleteJobRole(ctx)} />
    </section>
  )
}
