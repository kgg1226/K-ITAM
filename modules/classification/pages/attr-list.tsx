// 분류를 고르는 것은 폼 이동으로 처리한다. 고르기만 하는 화면에 자바스크립트를 들이지 않는다.
import { requireCtx } from '@/core/auth/require-ctx'
import { canDeleteClassification, canManageClassification } from '@/core/domain/auth/policy'
import { NotFound } from '@/core/domain/errors'
import { dismissedGuidesOf } from '@/core/app/settings/prefs'
import { ScreenGuide } from '@/core/ui/screen-guide'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import Link from 'next/link'
import { PageHead } from '@/core/ui/page-head'
import { FilterBar } from '@/core/ui/filter-bar'
import { NewPanel } from '@/core/ui/new-panel'
import { assetListHref, attrDefsHref } from '@/core/ui/links'
import { getAttrEditPanel, getAttrTemplatePanel, listAttrDefs, listClassTree } from '../service'
import type { AttrDefDto, AttrEditDto, AttrTemplatePanelDto, ClassNodeDto } from '../dto'
import { ko } from '../locales/ko'
import { AttrEditor } from './attr-editor'
import { AttrEdit } from './attr-edit'
import { AttrRowActions } from './attr-row-actions'
import { AttrTemplatePanel } from './attr-templates'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function flatten(nodes: ClassNodeDto[], depth = 0): { node: ClassNodeDto; depth: number }[] {
  return nodes.flatMap((n) => [{ node: n, depth }, ...flatten(n.children, depth + 1)])
}

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: ko.attrTitle }

/**
 * 속성 정의(screens "속성 정의"). 분류를 고르면 표가 나오고, 줄 끝의 "수정" 이 `?edit=` 로 **오른쪽에 속성 수정 칸**을 연다
 * (리뷰 R-43, 03-decisions 13-60 · 13-69 · 13-95, 기준 그림 U5). 삭제는 줄 끝 ⋯ 안이다 — 빨간 단추로 목록을 덮지 않는다.
 * 물려받은 줄도 고칠 수 있다 — 수정 칸 맨 위 "정의된 곳" 이 그 정의가 놓인 분류와 적용 범위를 적는다.
 */
export default async function AttrListPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ classId?: string; edit?: string; new?: string }>
}) {
  const ctx = await requireCtx()
  const [{ locale }, q] = await Promise.all([props.params, props.searchParams])
  const raw = q.classId
  // 북마크나 뒤로가기로 지워진 분류가 올 수 있다. 화면이 죽지 않게 여기서 떨어뜨린다.
  const classId = raw && UUID.test(raw) ? raw : null

  const [tree, dismissed] = await Promise.all([listClassTree(ctx), dismissedGuidesOf(ctx)])
  const rows = flatten(tree)
  let defs: AttrDefDto[] = []
  let gone = Boolean(raw) && !classId

  if (classId) {
    try {
      defs = await listAttrDefs(ctx, classId)
    } catch (e) {
      if (!(e instanceof NotFound)) throw e
      gone = true
    }
  }

  const canManage = canManageClassification(ctx)
  // 속성 정의 지우기는 `classification` 삭제다(05-questions U3-9)
  const canDelete = canDeleteClassification(ctx)
  const picked = Boolean(classId) && !gone
  // 기본 속성 템플릿 — 수정 권한이 있을 때만 단추와 패널이 있다(03-flows 23 "권한")
  const panel: AttrTemplatePanelDto | null = canManage && picked && classId ? await getAttrTemplatePanel(ctx, classId) : null

  // 속성 수정 칸 — 고칠 수 있는 사람이 이 분류의 표에 있는 줄을 골랐을 때만. 표에 없는 id(지워짐 · 다른 분류)는 "없습니다" 로
  const editId = canManage && picked && q.edit && UUID.test(q.edit) ? q.edit : null
  const editing = Boolean(q.edit) && canManage && picked
  let edit: AttrEditDto | null = null
  if (editId && defs.some((d) => d.id === editId)) {
    try {
      edit = await getAttrEditPanel(ctx, editId)
    } catch (e) {
      if (!(e instanceof NotFound)) throw e
    }
  }
  const base = attrDefsHref(locale, { classId })
  // 속성 추가(13-119) — 분류를 고른 뒤, 머리 주 단추와 추가 칸을 같은 판정(`canManageClassification`)으로 그린다. 권한 없이 `?new=1` 이면 칸을 그리지 않는다
  const canAdd = canManage && picked && Boolean(classId)
  const adding = canAdd && q.new === '1'

  const table = defs.length === 0 ? (
    <div className="attr-def__empty attr-def__empty--box">
      <p>{panel ? ko.attrEmptyTemplate : canAdd ? ko.attrEmpty : ko.attrEmptyReadOnly}</p>
      {panel && <AttrTemplatePanel panel={panel} empty />}
    </div>
  ) : (
    <>
      {panel && <div className="attr-def__tools"><AttrTemplatePanel panel={panel} empty={false} /></div>}
      <div className="attr-def__scroll">
        <table className="attr-def__table">
          <thead>
            <tr>
              <th>{ko.colKey}</th>
              <th>{ko.colLabel}</th>
              <th>{ko.colAttrType}</th>
              <th>{ko.colRequired}</th>
              <th>{ko.colOrder}</th>
              <th>{ko.colSource}</th>
              {canManage && <th className="attr-def__actions"><span className="sr-only">{ko.actions}</span></th>}
            </tr>
          </thead>
          <tbody>
            {defs.map((d) => (
              <tr key={d.id} aria-current={edit?.def.id === d.id ? 'true' : undefined}>
                <td className="attr-def__key">{d.key}</td>
                <td>{d.label}</td>
                {/* 타입은 화면의 말로(06-glossary "화면 표기 단어집" — 텍스트 · 선택 목록 …) */}
                <td>
                  {ko.attrTplType[d.type] ?? d.type}
                  {d.type === 'select' && d.options ? ` (${d.options.join(' · ')})` : ''}
                </td>
                <td>{d.required ? ko.required : ''}</td>
                <td className="attr-def__num">{d.order}</td>
                <td>{d.inherited ? <span className="tag">{ko.inherited}</span> : ''}</td>
                {canManage && (
                  <td className="attr-def__actions">
                    <AttrRowActions
                      def={d} editHref={attrDefsHref(locale, { classId, edit: d.id })} closeHref={base}
                      // 지우기는 이 분류에 놓인 정의만 — 물려받은 줄은 그 분류에서 지운다(지금과 같다)
                      canDelete={canDelete && !d.inherited} editing={edit?.def.id === d.id}
                    />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )

  return (
    <section className={editing ? 'attr-def attr-def--wide' : 'attr-def'}>
      {/* 묶음 메뉴의 탭 줄 — 목록은 core 가 번호대로 모은다(rulebook 04-ui "묶음 메뉴", 리뷰 R-50) */}
      <Tabs items={tabsOf(ctx, '/settings/attributes')} current="/settings/attributes" locale={locale} />
      <PageHead
        title={ko.attrTitle} desc={ko.attrHelp}
        primary={canAdd ? <Link className="btn btn--primary" href={attrDefsHref(locale, { classId, new: '1' })} scroll={false}>{ko.attrAdd}</Link> : undefined}
      >
        {/* 닫아 둔 안내는 머리의 "사용 안내" 단추로 다시 연다. 일반 설정의 "모두 다시 보기" 가 목록을 비운다(rulebook 04-ui).
            안내는 속성을 추가하는 순서라 수정 권한(`canManage`)이 있을 때만 그린다(R-137, 13-230 과 같은 원칙) */}
        {canManage && (
          <ScreenGuide
            guideKey="attributes"
            title={ko.attrGuideTitle}
            steps={[...ko.attrGuideSteps]}
            dismissed={dismissed.includes('attributes')}
          />
        )}
      </PageHead>

      {adding && classId && (
        <NewPanel id="attr-new" title={ko.attrAdd} closeHref={base} closeLabel={ko.attrAddClose}>
          <AttrEditor mode="add" classId={classId} />
        </NewPanel>
      )}

      {/* 필터 줄(13-118) — 분류를 고르면 곧바로 표가 바뀐다("불러오기" 단추 없음, S-1). 분류는 이 화면의 주 고르기라 좁은 화면에서도 접지 않는다 */}
      <FilterBar label={ko.attrTitle} search={(
        <div>
          <label htmlFor="classId">{ko.colClass}</label>
          <select id="classId" name="classId" defaultValue={classId ?? ''}>
            <option value="">{ko.attrPickClass}</option>
            {rows.map(({ node, depth }) => (
              <option key={node.id} value={node.id}>
                {' '.repeat(depth * 2)}{node.name} ({node.code})
              </option>
            ))}
          </select>
        </div>
      )} />

      {gone && <p className="attr-def__error" role="alert">{ko.attrClassGone}</p>}

      {/* 분류를 고르기 전에는 고르기 칸의 빈 선택지가 같은 말을 하므로 문단을 두지 않는다(R-138, 04-ui "적게 적는다") */}
      {!picked ? null : editing ? (
        // 왼쪽 표 · 오른쪽 수정 칸(분류 관리와 같은 배치, 03-decisions S-4). 좁으면 칸이 표 아래로 내려간다
        <div className="split-pane">
          <div className="split-pane__main">
            {table}
          </div>
          <div className="split-pane__side">
            {edit ? (
              <AttrEdit
                key={`${edit.def.id}:${edit.def.version}`} data={edit} closeHref={base}
                emptyHref={assetListHref(locale, { attrEmpty: edit.def.id })}
              />
            ) : (
              <p className="attr-def__error" role="alert">{ko.attrEditGone}</p>
            )}
          </div>
        </div>
      ) : (
        <>
          {table}
        </>
      )}
    </section>
  )
}
