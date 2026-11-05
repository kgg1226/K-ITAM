-- 환율 자동 적용 여부. 끄면 사람이 적은 환율을 쓰고 재생성이 덮지 않는다.
-- 기본값을 false 로 둔다 — 원화 계약에 자동 적용이 켜지면 아래 CHECK 가 막기 때문에,
-- 켜는 쪽을 service 가 명시적으로 정한다 (외화면 기본 켜짐).
ALTER TABLE "contract" ADD COLUMN "fx_auto" boolean NOT NULL DEFAULT false;

-- 원화 계약에 자동 적용을 켜 두는 것은 뜻이 없다. 화면에 체크가 남아 혼란을 만들지 않게 막는다.
ALTER TABLE "contract"
  ADD CONSTRAINT "contract_krw_no_fx_auto"
  CHECK ("currency" <> 'KRW' OR "fx_auto" = false);

-- 기존 CHECK 는 한쪽만 봤다 — 원화에 환율을 적는 것은 막지만
-- **외화에 환율을 비우는 것은 통과**시켰다. 그 길로 들어온 계약은 환율 없이 저장되어
-- 월 환산이 외화 숫자를 그대로 원화로 적는다 (4-C 리뷰 치명 1).
ALTER TABLE "contract" DROP CONSTRAINT "contract_krw_no_fx";
ALTER TABLE "contract"
  ADD CONSTRAINT "contract_fx_pairs_currency"
  CHECK (("currency" = 'KRW') = ("fx_rate" IS NULL));
