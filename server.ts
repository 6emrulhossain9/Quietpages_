import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { WebSocketServer, type WebSocket } from 'ws';
import { GoogleGenAI, Modality, type LiveServerMessage } from '@google/genai';
import { createApiApp, sanitizeServerVoiceTranscript } from './server/apiApp.ts';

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
  const voiceWss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (request, socket, head) => {
    const reqUrl = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    if (reqUrl.pathname === '/ws/voice-transcribe') {
      voiceWss.handleUpgrade(request, socket, head, (ws) => {
        voiceWss.emit('connection', ws, request);
      });
    }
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

    const closeAll = () => {
      if (isClosed) return;
      isClosed = true;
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
        if (msg.type === 'audio' && typeof msg.data === 'string' && msg.data.length > 0) {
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
