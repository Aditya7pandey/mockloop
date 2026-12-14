-- CreateTable
CREATE TABLE "peer_sessions" (
    "id" UUID NOT NULL,
    "role_id" TEXT NOT NULL,
    "role_title" TEXT NOT NULL,
    "user_a_id" UUID NOT NULL,
    "user_b_id" UUID NOT NULL,
    "level_a" TEXT NOT NULL,
    "level_b" TEXT NOT NULL,
    "first_interviewer_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'preparing',
    "ready_a" BOOLEAN NOT NULL DEFAULT false,
    "ready_b" BOOLEAN NOT NULL DEFAULT false,
    "half_minutes" INTEGER NOT NULL DEFAULT 30,
    "phase_ends_at" TIMESTAMPTZ(6),
    "started_at" TIMESTAMPTZ(6),
    "ended_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "peer_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "peer_questions" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "candidate_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "key_points" TEXT NOT NULL DEFAULT '',
    "asked_at" TIMESTAMPTZ(6),
    "score" INTEGER,
    "note" TEXT NOT NULL DEFAULT '',
    "marked_at" TIMESTAMPTZ(6),

    CONSTRAINT "peer_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "peer_reports" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "reporter_id" UUID NOT NULL,
    "reported_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "peer_reports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "peer_sessions_user_a_id_created_at_idx" ON "peer_sessions"("user_a_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "peer_sessions_user_b_id_created_at_idx" ON "peer_sessions"("user_b_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "peer_sessions_status_idx" ON "peer_sessions"("status");

-- CreateIndex
CREATE UNIQUE INDEX "peer_questions_session_id_candidate_id_position_key" ON "peer_questions"("session_id", "candidate_id", "position");

-- CreateIndex
CREATE INDEX "peer_reports_reported_id_idx" ON "peer_reports"("reported_id");

-- CreateIndex
CREATE UNIQUE INDEX "peer_reports_session_id_reporter_id_key" ON "peer_reports"("session_id", "reporter_id");

-- AddForeignKey
ALTER TABLE "peer_sessions" ADD CONSTRAINT "peer_sessions_user_a_id_fkey" FOREIGN KEY ("user_a_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "peer_sessions" ADD CONSTRAINT "peer_sessions_user_b_id_fkey" FOREIGN KEY ("user_b_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "peer_questions" ADD CONSTRAINT "peer_questions_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "peer_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "peer_questions" ADD CONSTRAINT "peer_questions_candidate_id_fkey" FOREIGN KEY ("candidate_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "peer_reports" ADD CONSTRAINT "peer_reports_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "peer_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "peer_reports" ADD CONSTRAINT "peer_reports_reporter_id_fkey" FOREIGN KEY ("reporter_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "peer_reports" ADD CONSTRAINT "peer_reports_reported_id_fkey" FOREIGN KEY ("reported_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
