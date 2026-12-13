import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { Panels } from '@/core/ui/panels'
import { GradeTag } from '@/core/ui/grade-tag'
import { PersonSub } from '@/core/ui/person-sub'
import { canDeleteOrg, canManageDirectory, canSeeField } from '@/core/domain/auth/policy'
import { countOrgAssets, listOrgMembers, listOrgTree } from '../service'
import type { OrgMemberDto, OrgNodeDto } from '../dto'
import { ko } from '../locales/ko'
import { accountHolderRef, assetHolderRef, fields } from '../visibility'
import { OrgAdd, OrgDetail } from './org-editor'
import { flattenOrgs } from './org-rows'
import { countSiblingDupes, orgSplit, sharePct } from '../rules'
import { assetListHref, orgHref, peopleHref, personHref } from '@/core/ui/links'
import { TreeList, type TreeNode } from '@/core/ui/tree-list'

/**
 * 조직 관리(screens.md, 정본 `mockup/u12/Ex07-Org.png`) — **좌측 조직도 + 우측 상세**(03-decisions ⑩ S-4, U-12e).
 * 조직도에서 조직을 고르면(`?org=`) 오른쪽에 이름 · 경로 · 구성원 수, 그 조직의 소프트웨어 월 환산(`cost` 조각 `org.summary` —
 * 이 화면은 층 0 이라 자리만 둔다), 구성원 표가 온다. 머리의 주 버튼 "조직 추가" 가 `?new=1` 로 새 조직 칸을 연다(S-2).
 * 수정(이름 · 상위 조직 · 조직장)은 상세의 "수정", 순서 바꾸기 · 삭제는 ⋯ 안에.
 *
 * 숫자(03-decisions 13-44) — 조직도와 상세 카드의 인원 · 보유 자산은 **하위 조직 포함 · 퇴사자 제외**, 구성원 표는 바로 속한 사람만.
 * 조직장(13-43)은 이름 · 링크만 보인다. 구성원의 계정 수(13-18)는 `software.holder` 사본으로 판정한다.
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
  // 같은 이름이 둘 이상인 조직만 경로 글(13-178) · 같은 상위 아래 이미 겹친 조직의 수(0이면 줄이 없다)
  const labels = new Map(rows.map((r) => [r.node.id, r.label]))
  const dupes = countSiblingDupes(rows.map((r) => r.node))
  const adding = canManage && q.new === '1'
  // 조직이 하나뿐이면 왼쪽 조직도를 빼고 그 조직을 전체 너비로 보인다(시안 README 조직도)
  const solo = rows.length === 1 && !adding
  const picked = adding ? null : solo ? rows[0] : (rows.find((r) => r.node.id === q.org) ?? null)
  // 회사 전체 = 최상위 조직들의 합(하위 포함 · 퇴사자 제외, 13-44) — 상세 카드의 "회사의 n%" 분모
  const allPeople = tree.reduce((sum, n) => sum + n.peopleCount, 0)
  const [members, assetCount, rootAssets] = picked
    ? await Promise.all([
        listOrgMembers(ctx, picked.node.id), countOrgAssets(ctx, picked.node.id),
        Promise.all(tree.map((n) => countOrgAssets(ctx, n.id))),
      ])
    : [[], null, []]
  const allAssets = assetCount === null ? null : rootAssets.reduce<number>((sum, v) => sum + (v ?? 0), 0)
  const maxPeople = Math.max(0, ...rows.map((r) => r.node.peopleCount))
  const base = orgHref(locale)

  return (
    <section className="org">
      {/* 묶음 메뉴의 탭 줄 — 목록은 core 가 번호대로 모은다(rulebook 04-ui "묶음 메뉴", 리뷰 R-50) */}
      <Tabs items={tabsOf(ctx, '/settings/org')} current="/settings/org" locale={locale} />
      <PageHead
        title={ko.orgTitle} desc={ko.orgHelp}
        primary={canManage ? <Link className="btn btn--primary" href={`${base}?new=1`}>{ko.orgAdd}</Link> : undefined}
      />

      <div className={`split-pane split-pane--tree split-pane--org${solo ? ' split-pane--solo' : ''}`}>
        {!solo && <nav className="split-pane__main class-tree" aria-labelledby="org-tree-title">
          {dupes > 0 && <p className="org__dupes">{ko.orgDupeNotice(dupes)}</p>}
          {tree.length === 0 ? (
            <>
              <h2 id="org-tree-title" className="tree__title">{ko.orgTreeTitle}</h2>
              <p className="org__empty">{ko.orgEmpty}</p>
            </>
          ) : (
            <>
              {/* 나무 목록 한 모양(13-192) — 분류 목록과 같은 조각. 값 칸은 인원 */}
              <TreeList
                title={ko.orgTreeTitle} titleId="org-tree-title" nameLabel={ko.orgColName}
                columns={[{ label: ko.orgColPeople, width: '56px' }]}
                // 인원 막대 — 가장 많은 조직을 끝까지(시안 OrgInfo). 글자 값과 같은 수라 읽기 도구에는 숨긴다
                barWidth="minmax(0, 0.9fr)" note={maxPeople > 0 ? ko.orgBarNote : undefined}
                nodes={toTree(tree, labels, base, maxPeople)} pickedId={picked?.node.id ?? null} baseHref={base}
              />
              <p className="class-tree__note">{ko.orgTreeNote}</p>
            </>
          )}
        </nav>}

        <section className="split-pane__side" aria-label={ko.orgSideLabel}>
          {adding ? (
            <OrgAdd rows={rows} base={base} />
          ) : picked ? (
            <>
              {/* 다른 조직을 고르면 칸을 새로 그린다 — 앞 조직의 입력이 남지 않게 */}
              <OrgDetail key={picked.node.id} row={picked} rows={rows} base={base}
                canManage={canManage} canDelete={canDeleteOrg(ctx)}
                headHref={picked.node.headId ? personHref(locale, picked.node.headId) : null}
                // 조직장 후보 — 바로 속한 재직자(03-flows 6). 휴직한 지금 조직장도 남겨 둔다(그대로 저장할 수 있게)
                headOptions={members
                  .filter((m) => m.status === 'ACTIVE' || m.isHead)
                  .map((m) => ({ id: m.id, name: m.name }))}
                assetCount={assetCount}
                // 하위 조직까지 거른 자산 목록(03-decisions 13-44) — 숫자와 건수가 같다
                assetsHref={assetListHref(locale, { orgId: picked.node.id })}
                // 하위 조직까지 · 퇴사 제외로 거른 임직원 목록(13-44 · 13-53) — 구성원 숫자와 건수가 같다
                membersHref={peopleHref(locale, { orgId: picked.node.id, status: 'CURRENT' })}
                allPeople={allPeople} allAssets={allAssets}
                direct={members.filter((m) => m.status !== 'LEFT').length}
                // 위 층 모듈의 요약(소프트웨어 월간 비용)은 조각으로 받아 셋째 카드 자리에 둔다 — 이 화면(층 0)은 그 모듈을 모른다
                cost={<Panels ctx={ctx} place="org.summary" locale={locale} subjectId={picked.node.id} />}
                split={<OrgSplit node={picked.node} />} />
              <Members
                people={members} locale={locale}
                showEmail={canSeeField(ctx, fields.email)} showJob={canSeeField(ctx, fields.job)}
                showAssets={canSeeField(ctx, assetHolderRef)} showAccounts={canSeeField(ctx, accountHolderRef)}
              />
            </>
          ) : (
            // 수정 권한이 없으면 고친다는 말 없이 보기만 안내한다(R-135, 13-230 과 같은 원칙) — 판정은 위의 서버 값 `canManage`
            <p className="split-pane__empty">{canManage ? ko.orgPickHint : ko.orgPickHintView}</p>
          )}
        </section>
      </div>
    </section>
  )
}

/** 조직도의 줄로 — 숫자는 하위 조직을 포함한 인원, 퇴사자 제외(`peopleCount`, 03-decisions 13-44). 같은 이름이면 경로 글(13-178) */
function toTree(nodes: OrgNodeDto[], labels: Map<string, string>, base: string, max: number): TreeNode[] {
  return nodes.map((n) => ({
    id: n.id, name: labels.get(n.id) ?? n.name, href: `${base}?org=${n.id}`,
    values: [{ text: ko.orgMemberCount(n.peopleCount), zero: n.peopleCount === 0 }],
    bar: max > 0 ? n.peopleCount / max : 0,
    children: toTree(n.children, labels, base, max),
  }))
}

/** 소속 막대 범주색 — 인원 순 앞 여섯(design-system "차트"), 그 외 · 직속은 회색 */
const SPLIT_TONE = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)', 'var(--c5)', 'var(--c6)']

/**
 * "구성원 n명의 소속"(시안 OrgInfo) — 바로 아래 하위 조직마다 하위 포함 인원과 이 조직에 바로 속한 사람. 하위 조직이 없으면 막대 대신
 * "하위 조직이 없습니다", 인원이 0 이면 "아직 기록이 없습니다"(시안 README 조직도 · 공통 2). 막대는 같은 값을 `aria-label` 로 준다.
 */
function OrgSplit({ node }: { node: OrgNodeDto }) {
  const total = node.peopleCount
  const parts = orgSplit(node)
  const name = (p: (typeof parts)[number]) =>
    p.kind === 'org' ? (p.name ?? '') : p.kind === 'other' ? ko.orgSplitOther(p.folded ?? 0) : ko.orgSplitDirect
  let rank = 0
  const tones = parts.map((p) => (p.kind === 'org' ? SPLIT_TONE[rank++] : 'var(--cg)'))
  const pct = (n: number) => `${sharePct(n, total) ?? 0}%`
  return (
    <div className="org-split">
      <h3 id="org-split-title" className="org-split__title">{ko.orgSplitTitle(total)}</h3>
      {node.children.length === 0 ? (
        <p className="org-split__empty">{ko.orgSplitNoChild}</p>
      ) : total === 0 ? (
        <p className="org-split__empty">{ko.orgFigEmpty}</p>
      ) : (
        <>
          <div className="org-split__bar" role="img"
            aria-label={ko.orgSplitLabel(parts.map((p) => `${name(p)} ${ko.orgMemberCount(p.n)} ${pct(p.n)}`).join(', '))}>
            {parts.map((p, i) => p.n > 0 && <span key={p.id ?? p.kind} style={{ flexGrow: p.n, background: tones[i] }} />)}
          </div>
          <ul className="org-split__legend">
            {parts.map((p, i) => (
              <li key={p.id ?? p.kind}>
                <i style={{ background: tones[i] }} aria-hidden />
                <span className="org-split__name" title={name(p)}>{name(p)}</span> <b>{ko.orgMemberCount(p.n)}</b> <small>{pct(p.n)}</small>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

/**
 * 구성원 표 — 이 조직에 바로 속한 사람. 직무 · 보안 등급 · 이메일 · 자산 수 · 계정 수는 임직원 목록과 같은 공개 범위를 따른다(숨김이면
 * 열째 뺀다, 07-permissions). 계정 수는 `software.holder` 를 따른다(03-decisions 13-18). 등급만 보이고 점수는 보이지 않는다
 * (screens "직무 및 보안 등급"). 조직장이면 이름 옆에 꼬리표, 재직이 아닌 사람은 상태를 적는다.
 */
function Members({ people, locale, showEmail, showJob, showAssets, showAccounts }: {
  people: OrgMemberDto[]; locale: string; showEmail: boolean; showJob: boolean; showAssets: boolean; showAccounts: boolean
}) {
  // 바로 속한 사람이 없으면 표 카드 대신 한 줄(13-63 원칙 ③, 리뷰 R-47) — 머리 카드의 "구성원 n명"(하위 포함)은 그대로다
  if (people.length === 0) return <p className="org-members__none">{ko.orgMembersEmpty}</p>
  return (
    <section className="card org-members" aria-labelledby="org-members-title">
      <h2 id="org-members-title">{ko.orgMembers}</h2>
      {(
        <div className="org-members__scroll" role="region" aria-labelledby="org-members-title" tabIndex={0}>
          <table className="org-members__table">
            <thead>
              <tr>
                <th scope="col">{ko.colName}</th>
                {showJob && <th scope="col">{ko.colRole}</th>}
                {showJob && <th scope="col">{ko.colGrade}</th>}
                {showEmail && <th scope="col">{ko.colEmail}</th>}
                {showAssets && <th scope="col" className="num">{ko.colAssets}</th>}
                {showAccounts && <th scope="col" className="num">{ko.orgMemberAccounts}</th>}
              </tr>
            </thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.id}>
                  <th scope="row">
                    <Link href={personHref(locale, p.id)}>{p.name}</Link>
                    {/* 같은 이름일 때만 "조직 · 직책"(리뷰 R-57) — 서버가 판정해 실었다 */}
                    {p.sub && <PersonSub {...p.sub} locale={locale} />}
                    {p.isHead && <span className="tag tag--info org-members__status">{ko.orgHead}</span>}
                    {p.status !== 'ACTIVE' && <span className="tag org-members__status">{ko.personStatus[p.status]}</span>}
                  </th>
                  {showJob && <td>{p.jobRoleName ?? '—'}</td>}
                  {showJob && <td>{p.jobGrade ? <GradeTag grade={p.jobGrade} /> : '—'}</td>}
                  {showEmail && <td className="org-members__email">{p.email ?? '—'}</td>}
                  {showAssets && <td className="num">{p.assetCount ?? '—'}</td>}
                  {showAccounts && <td className="num">{p.accountCount ?? '—'}</td>}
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
