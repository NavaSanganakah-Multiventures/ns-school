import type { SessionPayload } from '@/core/auth/session';
import type { Tenant } from '@/core/tenants';

export type AppEnv = {
  Variables: {
    tenant: Tenant;
    session: SessionPayload;
  };
};
