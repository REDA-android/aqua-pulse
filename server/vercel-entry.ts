import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApiApp } from './app.ts';
import { normalizeVercelApiRequestUrl } from './vercelRouting.ts';

const app = createApiApp();

export default function vercelHandler(req: IncomingMessage, res: ServerResponse): void {
  req.url = normalizeVercelApiRequestUrl(req.url);
  app(req as any, res as any);
}
