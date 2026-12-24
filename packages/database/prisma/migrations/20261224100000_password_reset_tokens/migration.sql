-- Two-step password reset: a checked code issues a single-use TOKEN row that authorises one password change.
-- AlterEnum
ALTER TYPE "VerificationChannel" ADD VALUE 'TOKEN';
