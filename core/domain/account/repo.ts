// 계정 저장소 인터페이스. 구현은 core/infra 에 둔다.
export type AccountRepo = {
  /** 강제 변경 표시를 내린다. */
  clearMustChangePassword(userId: string): Promise<void>
}
