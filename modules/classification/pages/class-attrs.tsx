// 분류 화면의 "속성" 카드(screens "분류", 예전 속성 정의 화면 — 03-decisions 13-464 · 리뷰 R-431) — 분류를 고르면 이름 · 코드 아래에 자산 등록 화면의 입력 칸 목록이 온다.
import Link from 'next/link'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canDeleteClassification, canManageClassification } from '@/core/domain/auth/policy'
import { NotFound } from '@/core/domain/errors'
import { assetListHref, attrDefsHref } from '@/core/ui/links'
import { NewPanel } from '@/core/ui/new-panel'
import type { AttrDefDto, AttrEditDto } from '../dto'
import { ko } from '../locales/ko'
import { getAttrEditPanel, getAttrTemplatePanel, listAttrDefs } from '../service'
import { AttrEdit } from './attr-edit'
import { AttrEditor } from './attr-editor'
import { AttrRowActions } from './attr-row-actions'
import { AttrTemplatePanel } from './attr-templates'

/**
 * 추가 칸(`?attr=new`)과 수정 칸(`?attr=<정의 id>`)은 **같은 자리 — 목록 바로 위** — 에 하나만 열린다(13-119 · 13-95). 표에 없는 id(지워짐 ·
 * 다른 분류)는 "없습니다" 로. 상위 분류에서 온 줄도 고칠 수 있다 — 수정 칸 맨 위 "정의된 곳" 이 그 정의가 놓인 분류와 적용 범위를 적는다.
 * 삭제는 줄 끝 ⋯ 안이고 이 분류에 놓인 정의만 — 상위 분류의 줄은 그 분류에서 지운다.
 * 키(CSV 가져오기 · 내보내기의 열 이름)는 라벨의 `title` 과 수정 칸에 있다. 버튼은 `classification` 수정 권한이 있을 때만 그린다.
 */
export async function ClassAttrs({ ctx, locale, classId, attr }: {
  ctx: Ctx
  locale: string
  classId: string
  attr: string | undefined
}) {
  const canManage = canManageClassification(ctx)
  const canDelete = canDeleteClassification(ctx)
  const [defs, panel] = await Promise.all([
    listAttrDefs(ctx, classId), canManage ? getAttrTemplatePanel(ctx, classId) : null,
  ])
  const adding = canManage && attr === 'new'
  const editing = canManage && Boolean(attr) && !adding
  const edit = editing ? await editPanelOf(ctx, defs, attr!) : null
  const base = attrDefsHref(locale, { classId })

  return (
    <section className="side-card side-card--plain attr-def" id="attrs" aria-labelledby="class-attrs-title">
      <div className="side-card__head attr-def__head">
        <h2 id="class-attrs-title" title={ko.classAttrsHelp}>{ko.classAttrsTitle}{' '}<span className="side-card__sub">{ko.classAttrsSub(defs.length)}</span></h2>
        {panel && (
          <div className="attr-def__tools">
            <AttrTemplatePanel panel={panel} />
            <Link className="btn btn--sm" href={attrDefsHref(locale, { classId, attr: 'new' })} scroll={false}>{ko.attrAdd}</Link>
          </div>
        )}
      </div>

      {adding && (
        <NewPanel id="attr-new" title={ko.attrAdd} closeHref={base} closeLabel={ko.attrAddClose}>
          <AttrEditor mode="add" classId={classId} />
        </NewPanel>
      )}
      {edit && (
        <AttrEdit
          key={`${edit.def.id}:${edit.def.version}`} data={edit} closeHref={base}
          emptyHref={assetListHref(locale, { attrEmpty: edit.def.id })}
        />
      )}
      {editing && !edit && <p className="attr-def__error" role="alert">{ko.attrEditGone}</p>}

      {defs.length === 0 ? (
        <p className="attr-def__empty">{canManage ? ko.attrEmpty : ko.attrEmptyReadOnly}</p>
      ) : (
        <div className="attr-def__scroll">
          <table className="attr-def__table">
            <thead>
              <tr>
                <th>{ko.colLabel}</th>
                <th>{ko.colAttrType}</th>
                <th>{ko.colRequired}</th>
                {canManage && <th className="attr-def__actions"><span className="sr-only">{ko.actions}</span></th>}
              </tr>
            </thead>
            <tbody>
              {defs.map((d) => (
                <tr key={d.id} aria-current={edit?.def.id === d.id ? 'true' : undefined}>
                  <td title={ko.attrKeyTitle(d.label, d.key)}>
                    <div className="attr-def__label">
                      <span>{d.label}</span>{d.inherited && <>{' '}<span className="tag tag--quiet" title={ko.attrInheritedTitle}>{ko.inherited}</span></>}
                    </div>
                  </td>
                  <td title={typeTitle(d)}>{ko.attrTplType[d.type] ?? d.type}</td>
                  <td>{d.required ? ko.required : ''}</td>
                  {canManage && (
                    <td className="attr-def__actions">
                      <AttrRowActions
                        def={d} editHref={attrDefsHref(locale, { classId, attr: d.id })} closeHref={base}
                        canDelete={canDelete && !d.inherited} editing={edit?.def.id === d.id}
                      />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

/** 선택 목록의 선택지 — 타입 칸은 "선택 목록" 만 적고, 전체는 title 과 수정 칸에 있다 */
function typeTitle(d: AttrDefDto): string | undefined {
  return d.type === 'select' && d.options ? ko.attrTplSelect(d.options.join(' · ')) : undefined
}

/** 수정 칸의 값 — 이 분류의 목록에 있는 줄만. 읽는 사이에 지워졌으면 null */
async function editPanelOf(ctx: Ctx, defs: AttrDefDto[], id: string): Promise<AttrEditDto | null> {
  if (!defs.some((d) => d.id === id)) return null
  try {
    return await getAttrEditPanel(ctx, id)
  } catch (e) {
    if (!(e instanceof NotFound)) throw e
    return null
  }
}
