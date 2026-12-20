-- 원격 접속 기록의 출처(03-decisions 13-281 · 리뷰 R-235). 예전 기록은 모두 VPN 접속 기록이라 기본값 VPN 으로 채운다.
CREATE TYPE "RemoteAccessSource" AS ENUM ('VPN', 'SECURE_ACCESS');

ALTER TABLE "access_location" ADD COLUMN "source" "RemoteAccessSource" NOT NULL DEFAULT 'VPN';
