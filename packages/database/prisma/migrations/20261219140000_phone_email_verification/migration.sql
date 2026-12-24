-- Email becomes optional. Phone is required at registration (the column stays nullable for accounts that predate the rule).
ALTER TABLE "User" ALTER COLUMN "email" DROP NOT NULL;
ALTER TABLE "User" ADD COLUMN "phoneVerifiedAt" TIMESTAMP(3);

CREATE TYPE "VerificationPurpose" AS ENUM ('VERIFY_PHONE', 'VERIFY_EMAIL', 'RESET_PASSWORD');
CREATE TYPE "VerificationChannel" AS ENUM ('SMS', 'EMAIL');

CREATE TABLE "VerificationCode" (
    "id" UUID NOT NULL,
    "userId" UUID,
    "purpose" "VerificationPurpose" NOT NULL,
    "channel" "VerificationChannel" NOT NULL,
    "destination" VARCHAR(255) NOT NULL,
    "codeHash" VARCHAR(64) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VerificationCode_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "VerificationCode_destination_purpose_idx" ON "VerificationCode"("destination", "purpose");
CREATE INDEX "VerificationCode_userId_purpose_idx" ON "VerificationCode"("userId", "purpose");

ALTER TABLE "VerificationCode" ADD CONSTRAINT "VerificationCode_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
