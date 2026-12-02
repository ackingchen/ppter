import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';
import { gordenSkillPlugin } from './server/gorden-skill-plugin';

function devApiProxyPlugin(): Plugin {
  return {
    name: 'ppter-dev-api-proxy',
    configureServer(server) {
      server.middlewares.use('/api/proxy', async (req, res) => {
        if (req.method === 'OPTIONS') {
          res.statusCode = 204;
          res.end();
          return;
        }

        const rawTarget = req.headers['x-target-url'];
        const targetUrl = Array.isArray(rawTarget) ? rawTarget[0] : rawTarget;
        if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: { message: 'Missing or invalid x-target-url header' } }));
          return;
        }

        try {
          const chunks: Buffer[] = [];
          for await (const chunk of req) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          }
          const bodyBuffer = Buffer.concat(chunks);

          const forwardHeaders: Record<string, string> = {};
          if (req.headers.authorization) {
            forwardHeaders['authorization'] = String(req.headers.authorization);
          }
          if (req.headers['content-type']) {
            forwardHeaders['content-type'] = String(req.headers['content-type']);
          }
          if (req.headers.accept) {
            forwardHeaders['accept'] = String(req.headers.accept);
          }

          const upstream = await fetch(targetUrl, {
            method: req.method || 'POST',
            headers: forwardHeaders,
            body: bodyBuffer.length > 0 && req.method !== 'GET' ? bodyBuffer : undefined,
          });

          res.statusCode = upstream.status;
          const contentType = upstream.headers.get('content-type');
          if (contentType) {
            res.setHeader('Content-Type', contentType);
          }
          res.setHeader('Cache-Control', 'no-cache');

          if (!upstream.body) {
            res.end();
            return;
          }

          const reader = upstream.body.getReader();
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (value) {
                res.write(Buffer.from(value));
              }
            }
          } finally {
            reader.releaseLock();
          }
          res.end();
        } catch (err) {
          const e = err as Error & { cause?: { code?: string; message?: string } };
          const causeCode = e?.cause?.code ? `${e.cause.code}` : '';
          const causeMsg = e?.cause?.message || '';
          const detail = [causeCode, causeMsg].filter(Boolean).join(' - ');
          const friendlyMsg = detail
            ? `上游连接失败 (${detail})，请检查本地网络/代理或单次请求体量`
            : e?.message || 'Proxy upstream request failed';
          res.statusCode = 502;
          res.setHeader('Content-Type', 'application/json');
          res.end(
            JSON.stringify({
              error: { message: friendlyMsg },
            })
          );
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), devApiProxyPlugin(), gordenSkillPlugin()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
});
