import { defineConfig } from 'vitest/config';

// API tests run against a real PostgreSQL database (never your dev database).
// Override with TEST_DB_HOST / TEST_DB_PORT / TEST_DB_USER / TEST_DB_PASSWORD / TEST_DB_NAME.
export default defineConfig({
  test: {
    include: ['server/tests/**/*.test.js'],
    globalSetup: ['server/tests/globalSetup.js'],
    testTimeout: 30000,
    hookTimeout: 60000,
    fileParallelism: false,
    env: {
      NODE_ENV: 'test',
      DB_HOST: process.env.TEST_DB_HOST || 'localhost',
      DB_PORT: process.env.TEST_DB_PORT || '5544',
      DB_USER: process.env.TEST_DB_USER || 'postgres',
      DB_PASSWORD: process.env.TEST_DB_PASSWORD || 'studyos_test',
      DB_NAME: process.env.TEST_DB_NAME || 'studyos_test',
      JWT_SECRET: 'test_secret_test_secret_test_secret_0123456789',
      AI_DISABLED: process.env.TEST_AI === '1' ? '0' : '1',
      START_WORKERS: '0',
      UPLOADS_DIR: 'uploads/.test',
    },
  },
});
