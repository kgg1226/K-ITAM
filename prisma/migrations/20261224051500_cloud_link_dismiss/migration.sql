-- 기존 클라우드 자산 연결 후보(03-flows 31, 03-decisions 13-313 · 리뷰 R-265).
-- cloud_link_dismiss: 결과 화면 확인 창에서 "다른 자원" 을 누른 (자원 ID, 자산) 짝. 그 자산을 그 자원의 후보로 다시 보이지 않는다.

CREATE TABLE "cloud_link_dismiss" (
    "resource_id" TEXT NOT NULL,
    "asset_id" UUID NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cloud_link_dismiss_pkey" PRIMARY KEY ("resource_id","asset_id")
);

ALTER TABLE "cloud_link_dismiss" ADD CONSTRAINT "cloud_link_dismiss_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;
