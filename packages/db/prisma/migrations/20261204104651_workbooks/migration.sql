-- CreateTable
CREATE TABLE "workbooks" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workbooks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "saved_questions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "question_key" TEXT NOT NULL,
    "session_id" UUID,
    "round_id" TEXT NOT NULL,
    "question_index" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT,
    "text" TEXT NOT NULL,
    "role_title" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'new',
    "review_count" INTEGER NOT NULL DEFAULT 0,
    "last_reviewed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "saved_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workbook_entries" (
    "workbook_id" UUID NOT NULL,
    "question_id" UUID NOT NULL,
    "added_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workbook_entries_pkey" PRIMARY KEY ("workbook_id","question_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "workbooks_user_id_name_key" ON "workbooks"("user_id", "name");

-- CreateIndex
CREATE INDEX "saved_questions_session_id_idx" ON "saved_questions"("session_id");

-- CreateIndex
CREATE UNIQUE INDEX "saved_questions_user_id_question_key_key" ON "saved_questions"("user_id", "question_key");

-- CreateIndex
CREATE INDEX "workbook_entries_question_id_idx" ON "workbook_entries"("question_id");

-- AddForeignKey
ALTER TABLE "workbooks" ADD CONSTRAINT "workbooks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_questions" ADD CONSTRAINT "saved_questions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_questions" ADD CONSTRAINT "saved_questions_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "interviews"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workbook_entries" ADD CONSTRAINT "workbook_entries_workbook_id_fkey" FOREIGN KEY ("workbook_id") REFERENCES "workbooks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workbook_entries" ADD CONSTRAINT "workbook_entries_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "saved_questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
