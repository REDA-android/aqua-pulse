import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response } from 'express';

import { createApiApp } from './server/app.ts';
import { warmCatalogCache } from './server/services/catalogService.ts';
import { attachLiveVoiceBridge } from './server/services/liveVoiceBridge.ts';
import { warmPlanetaryMosaics } from './server/services/planetaryTiles.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

async function startStandaloneServer() {
  const app = createApiApp();

  // Frontend serving: Vite middleware in dev, static build in standalone production
  const frontendDist = path.resolve(__dirname, 'frontend/dist');
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      configFile: path.resolve(__dirname, 'vite.config.ts'),
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(frontendDist)) {
    app.use(express.static(frontendDist));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(frontendDist, 'index.html'));
    });
  }

  const server = http.createServer(app);
  attachLiveVoiceBridge(server);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`TERRA-PULSE server listening on http://0.0.0.0:${PORT}`);
    warmCatalogCache();
    warmPlanetaryMosaics();
  });
}

await startStandaloneServer();
