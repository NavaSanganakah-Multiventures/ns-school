import { buildApp } from '@/core/app';

/**
 * Hono lives inside the same Worker as Next.js.
 * One deploy, one origin: no CORS, no second service.
 */
const app = buildApp();

export const dynamic = 'force-dynamic';

const handler = (req: Request) => app.fetch(req);

export {
  handler as GET,
  handler as POST,
  handler as PATCH,
  handler as PUT,
  handler as DELETE,
  handler as OPTIONS,
};
