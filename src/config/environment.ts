export const ENV = {
  // No trailing slash: URLs are built as `${IMMICH_URL}/api/...`
  IMMICH_URL: (process.env.IMMICH_URL || 'http://immich_server:2283').replace(/\/+$/, ''),
  EXTERNAL_IMMICH_URL: (process.env.EXTERNAL_IMMICH_URL || process.env.IMMICH_URL || '').replace(/\/+$/, ''),
  IMMICH_API_KEY: process.env.IMMICH_API_KEY as string,
  DATABASE_URL: process.env.DATABASE_URL as string,
  DB_USERNAME: process.env.DB_USERNAME as string,
  DB_PASSWORD: process.env.DB_PASSWORD as string,
  DB_HOST: process.env.DB_HOST as string,
  DB_PORT: process.env.DB_PORT as string,
  DB_DATABASE_NAME: process.env.DB_DATABASE_NAME as string,
  DB_SCHEMA: (process.env.DB_SCHEMA as string) || 'public',
  JWT_SECRET: process.env.JWT_SECRET as string,
  SECURE_COOKIE: process.env.SECURE_COOKIE === 'true',
  VERSION: process.env.VERSION,
  AI_API_KEY: process.env.AI_API_KEY as string,
  AI_BASE_URL: (process.env.AI_BASE_URL || 'https://api.openai.com/v1') as string,
  AI_MODEL: process.env.AI_MODEL as string,
  POWER_TOOLS_ENDPOINT_URL: process.env.POWER_TOOLS_ENDPOINT_URL as string,
  // App SQLite database path (defaults to ./data/app.db)
  APP_DB_PATH: process.env.APP_DB_PATH as string | undefined,
  MISSING_ORIGINALS_ENABLED: process.env.MISSING_ORIGINALS_ENABLED === 'true',
  MISSING_ORIGINALS_DB_PREFIX: process.env.MISSING_ORIGINALS_DB_PREFIX as string | undefined,
  MISSING_ORIGINALS_SCAN_ROOT: (process.env.MISSING_ORIGINALS_SCAN_ROOT || '/mnt/immich-upload') as string,
  MISSING_ORIGINALS_MAX_MISSING_PERCENT: (process.env.MISSING_ORIGINALS_MAX_MISSING_PERCENT || '20') as string,
  MISSING_ORIGINALS_CONCURRENCY: (process.env.MISSING_ORIGINALS_CONCURRENCY || '64') as string,
  // OAuth configuration
  OAUTH_ENABLED: process.env.OAUTH_ENABLED === 'true',
  OAUTH_BUTTON_TEXT: (process.env.OAUTH_BUTTON_TEXT || 'Login with OAuth') as string,
};


