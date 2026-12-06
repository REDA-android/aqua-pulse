import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI, Modality } from '@google/genai';
import type { LiveServerMessage, Session } from '@google/genai';

const LIVE_MODEL = 'gemini-3.8-live';
const LIVE_TRANSLATE_MODEL = 'gemini-3.5-live-translate-preview';

interface ClientStartPayload {
  type: 'start';
  targetLanguageCode?: string;
  echoTargetLanguage?: boolean;
  context?: {
    placeName?: string;
    latitude?: number;
    longitude?: number;
    riskScore?: number;
    riskLabel?: string;
  };
}

interface ClientAudioPayload {
  type: 'audio';
  data: string;
}

interface ClientTextPayload {
  type: 'text';
  text: string;
}

interface ClientStopPayload {
  type: 'stop';
}

type ClientLiveMessage =
  | ClientStartPayload
  | ClientAudioPayload
  | ClientTextPayload
  | ClientStopPayload;

function safeSend(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function buildVoiceSystemInstruction(ctx?: ClientStartPayload['context']): string {
  const base =
    "Tu es l'assistant vocal temps réel de TERRA-PULSE, expert en observation satellitaire de la Terre, sciences de l'environnement, végétation, sols, climat et hydrologie. Réponds en français de manière naturelle, concise et précise, adaptée à une conversation vocale.";
  if (ctx && typeof ctx.latitude === 'number' && typeof ctx.longitude === 'number') {
    const label = ctx.placeName || `${ctx.latitude.toFixed(3)}, ${ctx.longitude.toFixed(3)}`;
    const risk =
      typeof ctx.riskScore === 'number'
        ? ` Score de stress hydrique actuel : ${ctx.riskScore}/100 (${ctx.riskLabel || ''}).`
        : '';
    return `${base} L'utilisateur observe actuellement : ${label} (${ctx.latitude.toFixed(3)}, ${ctx.longitude.toFixed(3)}).${risk}`;
  }
  return base;
}

function getApiKey(): string {
  return (
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.API_KEY ||
    ''
  ).trim();
}

function handleClientBridge(ws: WebSocket, mode: 'voice' | 'translate'): void {
  let liveSession: Session | null = null;
  let isClosing = false;

  const closeGeminiSession = () => {
    if (liveSession) {
      try {
        liveSession.close();
      } catch {
        // ignore close errors
      }
      liveSession = null;
    }
  };

  ws.on('message', async (rawData) => {
    let msg: ClientLiveMessage;
    try {
      msg = JSON.parse(rawData.toString()) as ClientLiveMessage;
    } catch {
      safeSend(ws, { type: 'error', message: 'Trame WebSocket JSON invalide.' });
      return;
    }

    if (msg.type === 'start') {
      closeGeminiSession();
      const apiKey = getApiKey();
      if (!apiKey) {
        safeSend(ws, {
          type: 'error',
          message: 'Clé serveur GEMINI_API_KEY absente dans Settings > Secrets pour Gemini Live.',
        });
        return;
      }

      const targetLang =
        typeof msg.targetLanguageCode === 'string' && /^[a-zA-Z]{2,5}(-[a-zA-Z]{2,4})?$/.test(msg.targetLanguageCode.trim())
          ? msg.targetLanguageCode.trim()
          : 'en';

      try {
        const ai = new GoogleGenAI({
          apiKey,
          apiVersion: 'v1beta',
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });

        const modelName = mode === 'translate' ? LIVE_TRANSLATE_MODEL : LIVE_MODEL;

        const config: Record<string, unknown> =
          mode === 'translate'
            ? {
                // Dedicated interpreter pipeline: strictly NO systemInstruction or tools
                responseModalities: [Modality.AUDIO],
                inputAudioTranscription: {},
                outputAudioTranscription: {},
                translationConfig: {
                  targetLanguageCode: targetLang,
                  echoTargetLanguage: Boolean(msg.echoTargetLanguage),
                },
              }
            : {
                responseModalities: [Modality.AUDIO],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: {
                      voiceName: 'Zephyr',
                    },
                  },
                },
                systemInstruction: buildVoiceSystemInstruction(msg.context),
                inputAudioTranscription: {},
                outputAudioTranscription: {},
              };

        const session = await ai.live.connect({
          model: modelName,
          config: config as any,
          callbacks: {
            onmessage: (serverMsg: LiveServerMessage) => {
              const content = serverMsg.serverContent;
              if (!content) return;

              if (content.interrupted) {
                safeSend(ws, { type: 'interrupted' });
              }

              if (content.inputTranscription?.text) {
                safeSend(ws, {
                  type: 'transcript',
                  speaker: 'user',
                  text: content.inputTranscription.text,
                });
              }

              if (content.outputTranscription?.text) {
                safeSend(ws, {
                  type: 'transcript',
                  speaker: 'model',
                  text: content.outputTranscription.text,
                });
              }

              const parts = content.modelTurn?.parts || [];
              for (const part of parts) {
                if (part.inlineData?.data) {
                  safeSend(ws, {
                    type: 'audio',
                    data: part.inlineData.data,
                    mimeType: part.inlineData.mimeType || 'audio/pcm;rate=24000',
                  });
                }
              }

              if (content.turnComplete) {
                safeSend(ws, { type: 'turnComplete' });
              }
            },
            onerror: (event: { message?: string }) => {
              safeSend(ws, {
                type: 'error',
                message: event?.message || 'Erreur de connexion Gemini Live.',
              });
            },
            onclose: (event?: { code?: number; reason?: string }) => {
              liveSession = null;
              if (!isClosing) {
                const reason = (event?.reason || '').trim();
                const lowerReason = reason.toLowerCase();
                if (
                  lowerReason.includes('api key') ||
                  lowerReason.includes('unauthenticated') ||
                  lowerReason.includes('permission') ||
                  event?.code === 1008
                ) {
                  safeSend(ws, {
                    type: 'error',
                    message:
                      'Connexion Gemini Live refusée : vérifiez GEMINI_API_KEY dans Settings > Secrets.',
                  });
                } else if (event?.code && event.code !== 1000 && reason) {
                  safeSend(ws, {
                    type: 'error',
                    message: `Gemini Live fermé (${event.code}) : ${reason}`,
                  });
                }
                safeSend(ws, { type: 'closed' });
              }
            },
          },
        });

        if (isClosing || ws.readyState !== WebSocket.OPEN) {
          try {
            session.close();
          } catch {
            // ignore
          }
          return;
        }

        liveSession = session;
        safeSend(ws, { type: 'ready', model: modelName, mode });
      } catch (err) {
        const rawMsg = err instanceof Error ? err.message : String(err);
        const lower = rawMsg.toLowerCase();
        const friendly =
          lower.includes('api key') ||
          lower.includes('401') ||
          lower.includes('unauthenticated') ||
          lower.includes('permission')
            ? 'Clé GEMINI_API_KEY invalide ou non autorisée pour Gemini Live. Vérifiez Settings > Secrets.'
            : `Impossible de démarrer Gemini Live : ${rawMsg}`;
        safeSend(ws, { type: 'error', message: friendly });
      }
      return;
    }

    if (msg.type === 'audio' && liveSession && typeof msg.data === 'string' && msg.data.length > 0) {
      try {
        liveSession.sendRealtimeInput({
          audio: {
            data: msg.data,
            mimeType: 'audio/pcm;rate=16000',
          },
        });
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        safeSend(ws, { type: 'error', message: `Envoi audio échoué : ${errMsg}` });
      }
      return;
    }

    if (
      mode === 'voice' &&
      msg.type === 'text' &&
      liveSession &&
      typeof msg.text === 'string' &&
      msg.text.trim()
    ) {
      try {
        liveSession.sendClientContent({
          turns: [{ role: 'user', parts: [{ text: msg.text.trim().slice(0, 2000) }] }],
          turnComplete: true,
        });
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        safeSend(ws, { type: 'error', message: `Envoi texte échoué : ${errMsg}` });
      }
      return;
    }

    if (msg.type === 'stop') {
      closeGeminiSession();
      safeSend(ws, { type: 'closed' });
    }
  });

  ws.on('close', () => {
    isClosing = true;
    closeGeminiSession();
  });

  ws.on('error', () => {
    isClosing = true;
    closeGeminiSession();
  });
}

export function attachLiveVoiceBridge(server: HttpServer): void {
  const voiceWss = new WebSocketServer({ noServer: true });
  const translateWss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const pathname = (request.url || '').split('?')[0];
    if (pathname === '/live') {
      voiceWss.handleUpgrade(request, socket, head, (ws) => {
        voiceWss.emit('connection', ws, request);
      });
      return;
    }
    if (pathname === '/live-translate') {
      translateWss.handleUpgrade(request, socket, head, (ws) => {
        translateWss.emit('connection', ws, request);
      });
    }
  });

  voiceWss.on('connection', (ws: WebSocket) => handleClientBridge(ws, 'voice'));
  translateWss.on('connection', (ws: WebSocket) => handleClientBridge(ws, 'translate'));
}
