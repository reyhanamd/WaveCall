import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer } from 'ws';
import { EphemeralRoomRegistry } from './src/server/signaling';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const server = http.createServer(app);
  const registry = new EphemeralRoomRegistry();

  // Ephemeral WebRTC signaling over WebSocket (in-memory only, zero persistence)
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    const heartbeat = setInterval(() => {
      if (ws.readyState === ws.OPEN) {
        ws.ping();
      }
    }, 25_000);

    ws.on('message', (data) => {
      registry.handleMessage(ws, data.toString());
    });

    ws.on('close', () => {
      clearInterval(heartbeat);
      registry.removeSocket(ws);
    });

    ws.on('error', () => {
      clearInterval(heartbeat);
      registry.removeSocket(ws);
    });
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, ephemeral: true });
  });

  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT ?? 3000);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`WaveCall server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
