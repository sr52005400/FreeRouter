import { defineConfig } from 'drizzle-kit';
import * as dotenv from 'dotenv';

dotenv.config();

const databaseUrl = process.env.DATABASE_URL;
const sslMode =
  process.env.PGSSLMODE ?? (process.env.NODE_ENV === 'production' ? 'verify-full' : 'disable');

if (!databaseUrl) {
  throw new Error('DATABASE_URL must be set in the environment.');
}
if (sslMode !== 'verify-full' && sslMode !== 'disable') {
  throw new Error('PGSSLMODE must be "verify-full" or "disable".');
}
if (process.env.NODE_ENV === 'production' && sslMode !== 'verify-full') {
  throw new Error('PGSSLMODE must be "verify-full" in production.');
}

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  schemaFilter: ['public'],
  dbCredentials: {
    url: databaseUrl,
    ssl: sslMode === 'verify-full',
  },
  verbose: true,
});
