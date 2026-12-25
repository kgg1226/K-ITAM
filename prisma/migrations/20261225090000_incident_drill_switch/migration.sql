-- 사고 대응 모의훈련 — 판정 전 "실제 사고로 변경" 한 시각(03-flows 8, 13-368 ⑤ · 리뷰 R-289)
ALTER TABLE "incident_drill" ADD COLUMN "switched_at" TIMESTAMP(3);
