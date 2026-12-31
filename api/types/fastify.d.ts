import type { FastifyInstance } from 'fastify';
import type { Db } from 'mongodb';

/**
 * Every decorator this service adds is declared here. Add to this file rather
 * than reaching for `as any` at the call site — an undeclared decorator loses
 * type checking for the whole handler it is used in.
 */
declare module 'fastify' {
  interface FastifyInstance {
    /** The connected database, decorated in `plugins/mongodb.ts`. */
    db: Db;
    config: {
      MA_HOST: string;
      MA_PORT: string;
      MA_DB_CONNECTION_STRING: string;
      MA_DB_NAME: string;
      MA_WEB_ORIGIN: string;
      NODE_ENV: string;
      LOG_LEVEL: string;
      BEDROCK_API_KEY: string;
      BEDROCK_REGION: string;
      BEDROCK_BASE_URL: string;
      OPENROUTER_API_KEY: string;
      MA_CHAT_DAILY_TURN_LIMIT: number;
      HF_TOKEN: string;
      MA_SESSION_SECRET: string;
      MA_GOOGLE_CLIENT_ID: string;
      MA_ADMIN_USERNAME: string;
      MA_ADMIN_PASSWORD_HASH: string;
      MA_ADMIN_PORTAL_SECRET: string;
      MA_JOB_INTERVAL_SECONDS: number;
      MA_MEMORY_QUIET_SECONDS: number;
      MA_REMINDER_AFTER_SECONDS: number;
      MA_RESEND_API_KEY: string;
      MA_RESEND_BASE_URL: string;
      MA_EMAIL_FROM: string;
      MA_WEB_BASE_URL: string;
      MA_API_PUBLIC_URL: string;
    };
  }

  interface FastifyRequest {
    /**
     * The account behind a session token that is valid and not revoked, or
     * null. Set once per request in `plugins/session.ts`; read it through
     * `readSessionOwnerId` or `readCaller`, never directly.
     */
    sessionOwnerId: string | null;
  }
}

export type { FastifyInstance };
