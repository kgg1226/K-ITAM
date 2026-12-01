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
import { ClassAdd, ClassEdit } from './class-editor'
import { flattenClasses } from './class-rows'
import { classHref } from '@/core/ui/links'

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
  searchParams: Promise<{ class?: string; new?: string }>
}) {
  const ctx = await requireCtx()
  const [{ locale }, q] = await Promise.all([props.params, props.searchParams])
  const [tree, preview] = await Promise.all([listClassTree(ctx), getAssetNoPreview(ctx)])
  const canManage = canManageClassification(ctx)
  const rows = flattenClasses(tree)
  const adding = canManage && q.new === '1'
  const picked = adding ? null : (rows.find((r) => r.node.id === q.class) ?? null)
  const base = classHref(locale)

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
          <h2 id="class-tree-title" className="class-tree__title">{ko.classTreeTitle}</h2>
          {tree.length === 0 ? (
            <p className="classification__empty">{ko.classEmpty}</p>
          ) : (
            <>
              <TreeList nodes={tree} pickedId={picked?.node.id ?? null} base={base} />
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
                canManage={canManage} canDelete={canDeleteClassification(ctx)}
              />
              {/* 이 분류의 자산 — 최근 10건 + 자산 목록에서 보기(lifecycle 조각, 03-decisions 13-45) */}
              <Panels ctx={ctx} place="class.detail" locale={locale} subjectId={picked.node.id} />
            </>
          ) : (
            <p className="split-pane__empty">{ko.classPickHint}</p>
          )}
        </aside>
      </div>
    </section>
  )
}

/** 대 > 중 > 소 를 겹친 목록으로 — 화면 읽기 프로그램이 단계를 목록의 깊이로 읽는다. 고른 분류를 다시 누르면 닫는다. */
function TreeList({ nodes, pickedId, base }: { nodes: ClassNodeDto[]; pickedId: string | null; base: string }) {
  return (
    <ul className="class-tree__list">
      {nodes.map((n) => (
        <li key={n.id}>
          <Link
            className="class-tree__item" href={n.id === pickedId ? base : `${base}?class=${n.id}`} scroll={false}
            aria-current={n.id === pickedId ? 'true' : undefined}
          >
            <span>{n.name}</span>{' '}
            <span className="class-tree__code">{n.code}</span>{' '}
            {/* 하위 분류를 포함한 자산 수, 폐기 제외(03-decisions 13-45) */}
            <span className="class-tree__count">{ko.classAssetCount(n.assetCount)}</span>
          </Link>
          {n.children.length > 0 && <TreeList nodes={n.children} pickedId={pickedId} base={base} />}
        </li>
      ))}
    </ul>
  )
}
