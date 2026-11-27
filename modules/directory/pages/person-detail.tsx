import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { orNotFound, uuidOr404 } from '@/core/http/page-guard'
import { GradeTag } from '@/core/ui/grade-tag'
import { PageHead } from '@/core/ui/page-head'
import { Panels } from '@/core/ui/panels'
import { getPersonDetail } from '../service'
import { ko } from '../locales/ko'

/**
 * 임직원 상세(screens.md "임직원 상세", 시안 `EmployeeDetail.png`, 단계 U-8). `directory`(층 0)의 화면이다 — 보유 자산 · 라이선스는
 * 위 층의 조각(`person.detail`)으로 받는다(04-architecture). **누구나 연다** — 조각마다 정보 공개 범위로 판정해 보이지 않으면
 * 그 조각이 그려지지 않는다(05-questions U8-4 (가)). 이메일 · 직무 · 보안 등급도 정보 공개 범위를 따른다.
 */
export default async function PersonDetailPage(props: { params: Promise<{ locale: string; id: string }> }) {
  const ctx = await requireCtx()
  const id = uuidOr404((await props.params).id)
  const locale = (await props.params).locale
  const p = await orNotFound(getPersonDetail(ctx, id))

  return (
    <section className="person">
      <nav className="person__crumb" aria-label={ko.personBack}>
        <Link href={`/${locale}/people`}>{ko.personBack}</Link>
      </nav>
      {/* 머리 왼쪽의 이름 첫 글자(시안 EmployeeDetail) — 머리 조각 밖에 두고 나란히 놓는다 */}
      <div className="person__head">
        <span className="person__avatar" aria-hidden>{p.name.slice(0, 1)}</span>
        <PageHead
          title={
            <>
              {p.name}
              <span className={p.status === 'ACTIVE' ? 'tag tag--ok' : 'tag'}>{ko.personStatus[p.status]}</span>
              {p.disposed && <span className="tag">{ko.disposed}</span>}
            </>
          }
          desc={
            <span className="person__meta">
              <span>{p.orgName ?? ko.personNoOrg}</span>
              {p.job !== undefined && (
                p.job ? (
                  <span>
                    {p.job.name} <GradeTag grade={p.job.grade} />
                  </span>
                ) : <span>{ko.personNoJob}</span>
              )}
              {p.email !== undefined && <span className="person__email">{p.email}</span>}
            </span>
          }
        />
      </div>

      <div className="person__panels">
        <Panels ctx={ctx} place="person.detail" locale={locale} subjectId={p.id} />
      </div>
    </section>
  )
}
