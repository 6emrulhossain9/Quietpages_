import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { WebSocketServer, type WebSocket } from 'ws';
import { GoogleGenAI, Modality, type LiveServerMessage } from '@google/genai';
import { createApiApp, sanitizeServerVoiceTranscript } from './server/apiApp.ts';
import { isSameOriginRequest } from './server/securityUtils.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = createApiApp();
  const PORT = Number(process.env.PORT) || 3000;

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);

  // Real-time streaming speech-to-text bridge via Gemini Live API (local/node runtime;
  // Vercel serverless automatically falls back to POST /api/journal/transcribe).
  const MAX_WS_PAYLOAD_BYTES = 256 * 1024;
  const MAX_AUDIO_CHUNK_CHARS = 160_000;
  const MAX_CONNECTIONS_PER_IP = 3;
  const MAX_SESSION_DURATION_MS = 5 * 60_000;
  const activeWsByIp = new Map<string, number>();

  const voiceWss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_WS_PAYLOAD_BYTES,
  });

  const getUpgradeIp = (request: http.IncomingMessage): string => {
    const fwd = request.headers['x-forwarded-for'];
    if (typeof fwd === 'string' && fwd.trim()) {
      return fwd.split(',')[0].trim();
    }
    return request.socket?.remoteAddress || 'unknown';
  };

  httpServer.on('upgrade', (request, socket, head) => {
    const reqUrl = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    if (reqUrl.pathname !== '/ws/voice-transcribe') {
      return;
    }

    const origin = typeof request.headers.origin === 'string' ? request.headers.origin : undefined;
    const forwardedHost =
      typeof request.headers['x-forwarded-host'] === 'string'
        ? request.headers['x-forwarded-host']
        : undefined;
    if (origin && !isSameOriginRequest(origin, forwardedHost || request.headers.host)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    const clientIp = getUpgradeIp(request);
    const currentCount = activeWsByIp.get(clientIp) || 0;
    if (currentCount >= MAX_CONNECTIONS_PER_IP) {
      socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n');
      socket.destroy();
      return;
    }

    voiceWss.handleUpgrade(request, socket, head, (ws) => {
      activeWsByIp.set(clientIp, currentCount + 1);
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        const next = (activeWsByIp.get(clientIp) || 1) - 1;
        if (next <= 0) activeWsByIp.delete(clientIp);
        else activeWsByIp.set(clientIp, next);
      };
      ws.once('close', release);
      ws.once('error', release);
      voiceWss.emit('connection', ws, request);
    });
  });

  voiceWss.on('connection', (clientWs: WebSocket) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      if (clientWs.readyState === clientWs.OPEN) {
        clientWs.send(JSON.stringify({ type: 'unavailable', reason: 'no-api-key' }));
        clientWs.close();
      }
      return;
    }

    const ai = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    let liveSession: Awaited<ReturnType<typeof ai.live.connect>> | null = null;
    let isClosed = false;
    const pendingAudioQueue: string[] = [];

    let sessionTimeout: ReturnType<typeof setTimeout> | null = null;
    const closeAll = () => {
      if (isClosed) return;
      isClosed = true;
      if (sessionTimeout) {
        clearTimeout(sessionTimeout);
        sessionTimeout = null;
      }
      pendingAudioQueue.length = 0;
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // ignore close errors
        }
        liveSession = null;
      }
    };

    sessionTimeout = setTimeout(() => {
      safeSend({ type: 'unavailable', reason: 'session-timeout' });
      closeAll();
      if (clientWs.readyState === clientWs.OPEN) {
        clientWs.close();
      }
    }, MAX_SESSION_DURATION_MS);

    const safeSend = (payload: Record<string, unknown>) => {
      if (!isClosed && clientWs.readyState === clientWs.OPEN) {
        try {
          clientWs.send(JSON.stringify(payload));
        } catch {
          // ignore send errors on closing socket
        }
      }
    };

    const sessionPromise = ai.live
      .connect({
        model: 'gemini-3.5-transcribe-live',
        config: {
          responseModalities: [Modality.TEXT],
          inputAudioTranscription: {
            languageCodes: [],
          },
        },
        callbacks: {
          onopen: () => {
            safeSend({ type: 'ready' });
          },
          onmessage: (message: LiveServerMessage) => {
            if (isClosed) return;
            const content = message.serverContent as
              | (NonNullable<LiveServerMessage['serverContent']> & {
                  interimInputTranscription?: { text?: string };
                })
              | undefined;

            const interimRaw = content?.interimInputTranscription?.text;
            if (interimRaw) {
              const cleanInterim = sanitizeServerVoiceTranscript(interimRaw, false);
              if (cleanInterim) {
                safeSend({ type: 'interim', text: cleanInterim });
              }
            }

            const finalRaw = content?.inputTranscription?.text;
            if (finalRaw) {
              const cleanFinal = sanitizeServerVoiceTranscript(finalRaw, false);
              if (cleanFinal) {
                safeSend({ type: 'final', text: cleanFinal });
              }
            }
          },
          onerror: () => {
            safeSend({ type: 'unavailable', reason: 'live-session-error' });
            closeAll();
          },
          onclose: () => {
            if (!isClosed) closeAll();
          },
        },
      })
      .then((session) => {
        if (isClosed) {
          try {
            session.close();
          } catch {
            // ignore
          }
          return null;
        }
        liveSession = session;
        while (pendingAudioQueue.length > 0 && !isClosed) {
          const chunk = pendingAudioQueue.shift();
          if (chunk) {
            try {
              session.sendRealtimeInput({
                audio: { data: chunk, mimeType: 'audio/pcm;rate=16000' },
              });
            } catch {
              break;
            }
          }
        }
        return session;
      })
      .catch(() => {
        safeSend({ type: 'unavailable', reason: 'live-connect-failed' });
        closeAll();
        return null;
      });

    clientWs.on('message', (raw) => {
      if (isClosed) return;
      try {
        const msg = JSON.parse(raw.toString()) as { type?: string; data?: string };
        if (
          msg.type === 'audio' &&
          typeof msg.data === 'string' &&
          msg.data.length > 0 &&
          msg.data.length <= MAX_AUDIO_CHUNK_CHARS
        ) {
          if (liveSession) {
            liveSession.sendRealtimeInput({
              audio: { data: msg.data, mimeType: 'audio/pcm;rate=16000' },
            });
          } else if (pendingAudioQueue.length < 24) {
            pendingAudioQueue.push(msg.data);
          }
        } else if (msg.type === 'stop') {
          void sessionPromise.finally(() => {
            setTimeout(() => {
              closeAll();
              if (clientWs.readyState === clientWs.OPEN) {
                clientWs.close();
              }
            }, 120);
          });
        }
      } catch {
        // ignore malformed message frames
      }
    });

    clientWs.on('close', closeAll);
    clientWs.on('error', closeAll);
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Daybook server running on http://localhost:${PORT}`);
  });
}

startServer();
