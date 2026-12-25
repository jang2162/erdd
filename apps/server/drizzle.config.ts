import { defineConfig } from 'drizzle-kit'

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  // core 스키마는 @sillplate/db 의 것이다.
  schemaFilter: ['public'],
  dbCredentials: { url: process.env.DATABASE_URL! },
})
