-- Moves the database from the hand-written migration runner to Prisma Migrate.

-- Emails are lowercased by the app, so a plain unique index replaces the lower(email) expression
-- index (Prisma cannot describe expression indexes). The old index already ruled out
-- case-only duplicates, so lowercasing existing rows cannot collide.
UPDATE "users" SET "email" = lower("email") WHERE "email" <> lower("email");
DROP INDEX "users_email_key";
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- Bookkeeping table of the old runner; Prisma keeps its own in _prisma_migrations.
DROP TABLE IF EXISTS "schema_migrations";
