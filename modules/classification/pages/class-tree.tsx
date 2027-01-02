// 서버 컴포넌트. 데이터를 서버에서 읽어 dto 로만 내려보낸다.
import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { canDeleteClassification, canManageClassification } from '@/core/domain/auth/policy'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { Panels } from '@/core/ui/panels'
import type { ClassNodeDto } from '../dto'
import { getAssetNoPreview, listClassTree } from '../service'
import { ko } from '../locales/ko'
import { ClassAttrs } from './class-attrs'
import { ClassAdd, ClassEdit } from './class-editor'
import { flattenClasses } from './class-rows'
import { classHintKeys } from '../rules'
import { classHref } from '@/core/ui/links'
import { TreeList, type TreeNode } from '@/core/ui/tree-list'
import { isFeatureOn } from '@/core/domain/features'

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: ko.classTitle }

/**
 * 분류 관리(screens.md, 정본 `mockup/u12/Ex08-Classes.png`) — **좌측 분류 트리 + 우측 수정 칸**(03-decisions ⑩ S-4, U-12e).
 * 트리에서 분류를 고르면(`?class=`) 오른쪽에 이름 · 분류 코드 · 상위 분류(옮기기) · 다음 번호 미리보기가 온다.
 * 머리의 주 버튼 "분류 추가" 가 `?new=1` 로 오른쪽에 새 분류 칸을 연다(S-2). 순서 바꾸기 · 삭제는 수정 칸의 ⋯ 안에 둔다.
 *
 * 트리의 숫자는 하위 분류를 포함한 자산 수(폐기 제외), 수정 칸 아래 "이 분류의 자산" 은 `lifecycle` 의 조각이다
 * (`class.detail`, 03-decisions 13-45) — 이 화면(층 0)은 자산 표를 모른다.
 */
export default async function ClassTreePage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ class?: string; new?: string; attr?: string }>
}) {
  const ctx = await requireCtx()
  const [{ locale }, q] = await Promise.all([props.params, props.searchParams])
  const [tree, preview] = await Promise.all([listClassTree(ctx), getAssetNoPreview(ctx)])
  const canManage = canManageClassification(ctx)
  const rows = flattenClasses(tree)
  const adding = canManage && q.new === '1'
  const picked = adding ? null : (rows.find((r) => r.node.id === q.class) ?? null)
  const base = classHref(locale)
  const hints = classHintKeys(canManage, tree.length > 0)

  return (
    <section className="classification">
      {/* 묶음 메뉴의 탭 줄 — 목록은 core 가 번호대로 모은다(rulebook 04-ui "묶음 메뉴", 리뷰 R-50) */}
      <Tabs items={tabsOf(ctx, '/settings/classification')} current="/settings/classification" locale={locale} />
      <PageHead
        title={ko.classTitle} desc={ko.classHelp}
        primary={canManage ? <Link className="btn btn--primary" href={`${base}?new=1`}>{ko.classAdd}</Link> : undefined}
      />

      <div className="split-pane split-pane--tree">
        <nav className="split-pane__main class-tree" aria-labelledby="class-tree-title">
          {tree.length === 0 ? (
            <>
              <h2 id="class-tree-title" className="tree__title">{ko.classTreeTitle}</h2>
              {/* 수정 권한이 없으면 "분류 추가" 를 쓰라는 말 없이 한 줄(13-230) — 판정은 위의 서버 값 `canManage` */}
              <p className="classification__empty">{ko[hints.empty]}</p>
            </>
          ) : (
            <>
              {/* 나무 목록 한 모양(13-192) — 조직도와 같은 조각. 값 칸은 코드 · 자산 */}
              <TreeList
                title={ko.classTreeTitle} titleId="class-tree-title" nameLabel={ko.classColName}
                columns={[{ label: ko.classColCode, width: '52px', mono: true }, { label: ko.classColAssets, width: '52px' }]}
                nodes={toTree(tree, base)} pickedId={picked?.node.id ?? null} baseHref={base}
              />
              <p className="class-tree__note">{ko.classTreeNote}</p>
            </>
          )}
        </nav>

        <aside className="split-pane__side" aria-label={ko.classSideLabel}>
          {adding ? (
            <ClassAdd rows={rows} preview={preview} base={base} />
          ) : picked ? (
            <>
              {/* 다른 분류를 고르면 칸을 새로 그린다 — 앞 분류의 입력이 남지 않게 */}
              <ClassEdit
                key={picked.node.id} row={picked} rows={rows} preview={preview} base={base}
                canManage={canManage} canDelete={canDeleteClassification(ctx)} securityOn={isFeatureOn(ctx.features, 'security-systems')}
              />
              {/* 자산 등록 화면의 입력 칸 — 예전 속성 정의 화면(`/settings/attributes`)을 합쳤다 */}
              <ClassAttrs ctx={ctx} locale={locale} classId={picked.node.id} attr={q.attr} />
              {/* 이 분류의 자산 — 최근 10건 + 자산 목록에서 보기(lifecycle 조각, 03-decisions 13-45) */}
              <Panels ctx={ctx} place="class.detail" locale={locale} subjectId={picked.node.id} />
            </>
          ) : hints.side ? (
            // 수정 권한이 없는 사람은 보기만 말하고, 분류가 없으면 오른쪽 안내를 그리지 않는다(13-230)
            <p className="split-pane__empty">{ko[hints.side]}</p>
          ) : null}
        </aside>
      </div>
    </section>
  )
}

/** 나무 목록의 줄로 — 숫자는 하위 분류를 포함한 자산 수, 폐기 제외(03-decisions 13-45). 0 은 흐리게(13-192) */
function toTree(nodes: ClassNodeDto[], base: string): TreeNode[] {
  return nodes.map((n) => ({
    id: n.id, name: n.name, href: `${base}?class=${n.id}`,
    values: [{ text: n.code }, { text: ko.classAssetCount(n.assetCount), zero: n.assetCount === 0 }],
    children: toTree(n.children, base),
  }))
}
