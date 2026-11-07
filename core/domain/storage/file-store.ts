// 파일 저장 창구. 부르는 쪽은 열쇠(key)만 안다 — 저장소가 DB 인지 S3 인지 모른다.
// 지금은 DB 구현(core/infra/file-store.ts, stored_file)을 쓰고 나중에 S3 구현으로 바꿔 끼운다
// (2026-11-07 결정, 02-data-model "stored_file").
//
// 트랜잭션에 묶지 않는다 — S3 는 DB 트랜잭션에 들어오지 않는다. 쓰는 쪽은 파일을 먼저 두고
// 행을 만든 뒤, 행을 만들지 못하면 파일을 지운다.

export interface FileStore {
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>
  /** 없으면 null. 보관 기간이 지나 지운 원본이 그렇다. */
  get(key: string): Promise<Uint8Array | null>
  delete(key: string): Promise<void>
}
