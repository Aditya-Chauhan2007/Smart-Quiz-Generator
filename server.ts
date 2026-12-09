import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createDatabase, seedDatabase } from './server/db.ts';
import { createApp } from './server/app.ts';

async function startServer() {
  const db = createDatabase();
  seedDatabase(db);

  const app = createApp(db);
  const PORT = Number(process.env.PORT || 3000);
  const distDir = path.resolve(process.cwd(), 'dist');
  const isProd = process.env.NODE_ENV === 'production' || (fs.existsSync(path.join(distDir, 'index.html')) && process.env.VITE_DEV !== 'true' && process.argv[1]?.endsWith('server.ts') && !process.env.npm_lifecycle_event?.includes('dev'));

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('/{*path}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Smart Quiz Generator listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Smart Quiz Generator:', err);
  process.exit(1);
});
