import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { PageHead } from '@/core/ui/page-head'
import { Panels } from '@/core/ui/panels'
import { GradeTag } from '@/core/ui/grade-tag'
import { canDeleteOrg, canManageDirectory, canSeeField } from '@/core/domain/auth/policy'
import { listOrgTree, listPeople } from '../service'
import type { OrgNodeDto, PersonDto } from '../dto'
import { ko } from '../locales/ko'
import { assetHolderRef, fields } from '../visibility'
import { OrgAdd, OrgDetail } from './org-editor'
import { flattenOrgs } from './org-rows'

/**
 * 조직 관리(screens.md, 정본 `mockup/u12/Ex07-Org.png`) — **좌측 조직도 + 우측 상세**(03-decisions ⑩ S-4, U-12e).
 * 조직도에서 조직을 고르면(`?org=`) 오른쪽에 이름 · 경로 · 구성원 수, 그 조직의 소프트웨어 월 환산(`cost` 조각 `org.summary` —
 * 이 화면은 층 0 이라 자리만 둔다), 구성원 표가 온다. 머리의 주 버튼 "조직 추가" 가 `?new=1` 로 새 조직 칸을 연다(S-2).
 * 수정(이름 · 상위 조직)은 상세의 "수정", 순서 바꾸기 · 삭제는 ⋯ 안에.
 *
 * 조직장(05-questions U12-15) · 숫자의 범위(U12-16 — 지금은 직속, 퇴사자 포함) · 구성원의 계정 수(U12-17)는 답을 받은 뒤에 더한다.
 */
export default async function OrgTreePage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ org?: string; new?: string }>
}) {
  const ctx = await requireCtx()
  const [{ locale }, q] = await Promise.all([props.params, props.searchParams])
  const tree = await listOrgTree(ctx)
  const canManage = canManageDirectory(ctx)
  const rows = flattenOrgs(tree)
  const adding = canManage && q.new === '1'
  const picked = adding ? null : (rows.find((r) => r.node.id === q.org) ?? null)
  const members = picked ? await listPeople(ctx, { orgId: picked.node.id }) : []
  const base = `/${locale}/settings/org`

  return (
    <section className="org">
      <PageHead
        title={ko.orgTitle} desc={ko.orgHelp}
        primary={canManage ? <Link className="btn btn--primary" href={`${base}?new=1`}>{ko.orgAdd}</Link> : undefined}
      />

      <div className="split-pane split-pane--tree">
        <nav className="split-pane__main class-tree" aria-labelledby="org-tree-title">
          <h2 id="org-tree-title" className="class-tree__title">{ko.orgTreeTitle}</h2>
          {tree.length === 0 ? (
            <p className="org__empty">{ko.orgEmpty}</p>
          ) : (
            <>
              <TreeList nodes={tree} pickedId={picked?.node.id ?? null} base={base} />
              <p className="class-tree__note">{ko.orgTreeNote}</p>
            </>
          )}
        </nav>

        <section className="split-pane__side" aria-label={ko.orgSideLabel}>
          {adding ? (
            <OrgAdd rows={rows} base={base} />
          ) : picked ? (
            <>
              {/* 다른 조직을 고르면 칸을 새로 그린다 — 앞 조직의 입력이 남지 않게 */}
              <OrgDetail key={picked.node.id} row={picked} rows={rows} base={base}
                canManage={canManage} canDelete={canDeleteOrg(ctx)} memberCount={members.length} />
              {/* 위 층 모듈의 요약(소프트웨어 월 환산)은 조각으로 받는다 — 이 화면(층 0)은 그 모듈을 모른다 */}
              <Panels ctx={ctx} place="org.summary" locale={locale} subjectId={picked.node.id} />
              <Members
                people={members} locale={locale}
                showEmail={canSeeField(ctx, fields.email)} showJob={canSeeField(ctx, fields.job)}
                showAssets={canSeeField(ctx, assetHolderRef)}
              />
            </>
          ) : (
            <p className="split-pane__empty">{ko.orgPickHint}</p>
          )}
        </section>
      </div>
    </section>
  )
}

/** 조직도 — 겹친 목록. 숫자는 바로 속한 임직원 수(`peopleCount`, 05-questions U12-16 의 답 전까지 지금 그대로). */
function TreeList({ nodes, pickedId, base }: { nodes: OrgNodeDto[]; pickedId: string | null; base: string }) {
  return (
    <ul className="class-tree__list">
      {nodes.map((n) => (
        <li key={n.id}>
          <Link
            className="class-tree__item" href={n.id === pickedId ? base : `${base}?org=${n.id}`} scroll={false}
            aria-current={n.id === pickedId ? 'true' : undefined}
          >
            <span>{n.name}</span>{' '}
            <span className="class-tree__count">{ko.orgMemberCount(n.peopleCount)}</span>
          </Link>
          {n.children.length > 0 && <TreeList nodes={n.children} pickedId={pickedId} base={base} />}
        </li>
      ))}
    </ul>
  )
}

/**
 * 구성원 표 — 이 조직에 바로 속한 사람. 직무 · 보안 등급 · 이메일 · 자산 수는 임직원 목록과 같은 공개 범위를 따른다(숨김이면 열째 뺀다,
 * 07-permissions). 등급만 보이고 점수는 보이지 않는다(screens "직무 및 보안 등급"). 재직이 아닌 사람은 이름 옆에 상태를 적는다.
 */
function Members({ people, locale, showEmail, showJob, showAssets }: {
  people: PersonDto[]; locale: string; showEmail: boolean; showJob: boolean; showAssets: boolean
}) {
  return (
    <section className="card org-members" aria-labelledby="org-members-title">
      <h2 id="org-members-title">{ko.orgMembers}</h2>
      {people.length === 0 ? (
        <p className="org-members__empty">{ko.orgMembersEmpty}</p>
      ) : (
        <div className="org-members__scroll" role="region" aria-labelledby="org-members-title" tabIndex={0}>
          <table className="org-members__table">
            <thead>
              <tr>
                <th scope="col">{ko.colName}</th>
                {showJob && <th scope="col">{ko.colRole}</th>}
                {showJob && <th scope="col">{ko.colGrade}</th>}
                {showEmail && <th scope="col">{ko.colEmail}</th>}
                {showAssets && <th scope="col" className="num">{ko.colAssets}</th>}
              </tr>
            </thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.id}>
                  <th scope="row">
                    <Link href={`/${locale}/people/${p.id}`}>{p.name}</Link>
                    {p.status !== 'ACTIVE' && <span className="tag org-members__status">{ko.personStatus[p.status]}</span>}
                  </th>
                  {showJob && <td>{p.jobRoleName ?? '—'}</td>}
                  {showJob && <td>{p.jobGrade ? <GradeTag grade={p.jobGrade} /> : '—'}</td>}
                  {showEmail && <td className="org-members__email">{p.email ?? '—'}</td>}
                  {showAssets && <td className="num">{p.assetCount ?? '—'}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="org-members__note">{ko.orgMembersNote}</p>
    </section>
  )
}
