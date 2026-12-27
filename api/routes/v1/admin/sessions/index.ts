import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  ADMIN_CLIENT_ADDRESS_HEADER,
  ADMIN_PORTAL_SECRET_HEADER,
  type AdminSignInRequest,
} from '@measagent/shared/admin';
import { resolveAdminSignInKey } from '../../../../lib/auth/admin-sign-in-key.js';
import { signInAdmin } from '../../../../handlers/admin/sign-in-admin.js';
import { ADMIN_SIGN_IN_RATE_LIMIT } from '../../../../shared/constants.js';
import schemas from './schemas.js';

export default async function adminSessionRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.post<{ Body: AdminSignInRequest }>(
    '/',
    {
      schema: schemas.signInAdmin,
      config: {
        rateLimit: {
          ...ADMIN_SIGN_IN_RATE_LIMIT,
          keyGenerator: (request: FastifyRequest) =>
            resolveAdminSignInKey({
              requestAddress: request.ip,
              configuredSecret: fastify.config.MA_ADMIN_PORTAL_SECRET,
              presentedSecret: readSingleHeader(request, ADMIN_PORTAL_SECRET_HEADER),
              forwardedAddress: readSingleHeader(request, ADMIN_CLIENT_ADDRESS_HEADER),
            }),
        },
      },
    },
    signInAdmin
  );
}

function readSingleHeader(request: FastifyRequest, name: string): string | undefined {
  const value = request.headers[name];
  return typeof value === 'string' ? value : undefined;
}
