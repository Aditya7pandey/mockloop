// Prisma CLI configuration (generate, migrate, studio).
// DATABASE_URL comes from the environment or packages/db/.env; without either it falls back to the
// local Postgres from docker-compose.yml.
import fs from 'node:fs';
import { defineConfig } from 'prisma/config';

if (fs.existsSync(new URL('./.env', import.meta.url))) process.loadEnvFile(new URL('./.env', import.meta.url));

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: {
    url: process.env.DATABASE_URL || 'postgres://mockloop:mockloop@localhost:5433/mockloop',
  },
});
