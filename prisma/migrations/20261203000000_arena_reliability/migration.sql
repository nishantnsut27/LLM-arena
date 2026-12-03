-- Preserve the visibility of links created before explicit sharing.
ALTER TABLE "Thread" ADD COLUMN "isPublic" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Thread" ALTER COLUMN "isPublic" SET DEFAULT false;

ALTER TABLE "Turn" ADD COLUMN "isImported" BOOLEAN NOT NULL DEFAULT false;

CREATE TYPE "ModelResponseStatus" AS ENUM ('pending', 'streaming', 'complete', 'failed');
ALTER TABLE "ModelResponse"
    ADD COLUMN "attemptId" TEXT,
    ADD COLUMN "startedAt" TIMESTAMP(3),
    ADD COLUMN "failureCode" TEXT,
    ALTER COLUMN "status" TYPE "ModelResponseStatus" USING (
        CASE lower("status")
            WHEN 'complete' THEN 'complete'
            ELSE 'failed'
        END
    )::"ModelResponseStatus";

ALTER TABLE "Vote" ADD COLUMN "participantModelIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
UPDATE "Vote" AS vote
SET "participantModelIds" = ARRAY(
    SELECT response."modelId" FROM "ModelResponse" AS response
    WHERE response."turnId" = vote."turnId" AND response."status" = 'complete'
    ORDER BY response."modelId"
);

CREATE TABLE "GuestTrial" (
    "browserHash" TEXT NOT NULL,
    "threadId" TEXT,
    "voteTokenHash" TEXT,
    "voteExpiresAt" TIMESTAMP(3),
    CONSTRAINT "GuestTrial_pkey" PRIMARY KEY ("browserHash")
);

CREATE UNIQUE INDEX "GuestTrial_threadId_key" ON "GuestTrial"("threadId");
ALTER TABLE "GuestTrial" ADD CONSTRAINT "GuestTrial_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "Thread"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "ProviderCooldown" (
    "scope" TEXT NOT NULL,
    "retryAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ProviderCooldown_pkey" PRIMARY KEY ("scope")
);
