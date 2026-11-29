import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MorphIcon } from 'morphicons/react';
import {
  Send,
  Globe,
  MapPin,
  Zap,
  Sparkles,
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  ExternalLink,
  Trash2,
  Loader2,
  Volume2,
  MessageSquare,
} from 'lucide';
import { AnalysisResponse, AssistantMode, ChatMessageItem } from '../types';
import { sendAssistantChat } from '../services/api';
import { useFirebaseAuth } from '../contexts/FirebaseAuthContext';
import { persistChatTurn } from '../services/firebase';
import { GemmaBriefView } from './GemmaBriefView';

interface Props {
  analysis: AnalysisResponse | null;
  selectedCoords: { lat: number; lon: number; name?: string } | null;
  mapCenter: { lat: number; lon: number };
  activeSpectralIndex: string;
  onReanalyzeBrief: () => void;
  briefLoading: boolean;
}

interface VoiceTranscriptItem {
  id: string;
  speaker: 'user' | 'model';
  text: string;
}

function float32ToPcm16Base64(input: Float32Array, inputSampleRate: number): string {
  const targetRate = 16000;
  const ratio = inputSampleRate / targetRate;
  const outLength = Math.max(1, Math.floor(input.length / ratio));
  const pcm16 = new Int16Array(outLength);

  for (let i = 0; i < outLength; i++) {
    const idx = Math.min(input.length - 1, Math.floor(i * ratio));
    const sample = Math.max(-1, Math.min(1, input[idx]));
    pcm16[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }

  const bytes = new Uint8Array(pcm16.buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64Pcm24kToFloat32(base64: string): Float32Array<ArrayBuffer> {
  const binary = atob(base64);
  const byteLen = binary.length;
  const bytes = new Uint8Array(byteLen);
  for (let i = 0; i < byteLen; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const samples = Math.floor(byteLen / 2);
  const floats = new Float32Array(new ArrayBuffer(samples * 4));
  for (let i = 0; i < samples; i++) {
    floats[i] = view.getInt16(i * 2, true) / 32768;
  }
  return floats;
}

const MODE_OPTIONS: Array<{
  id: AssistantMode;
  label: string;
  badge: string;
  icon: any;
  hint: string;
}> = [
  {
    id: 'standard',
    label: 'Gemini 4',
    badge: 'Standard',
    icon: Sparkles,
    hint: 'Analyse hydrologique multi-tours complète',
  },
  {
    id: 'fast',
    label: 'Rapide',
    badge: 'Lite',
    icon: Zap,
    hint: 'Réponse ultra-rapide à faible latence',
  },
  {
    id: 'search',
    label: 'Search',
    badge: 'Web',
    icon: Globe,
    hint: 'Ancrage temps réel avec Google Search',
  },
  {
    id: 'maps',
    label: 'Maps',
    badge: 'Lieux',
    icon: MapPin,
    hint: 'Ancrage géographique Google Maps autour de la zone',
  },
];

export const AssistantView: React.FC<Props> = React.memo(
  ({ analysis, selectedCoords, mapCenter, activeSpectralIndex, onReanalyzeBrief, briefLoading }) => {
    const { user } = useFirebaseAuth();

    const [subMode, setSubMode] = useState<'chat' | 'brief' | 'voice'>('chat');
    const [chatMode, setChatMode] = useState<AssistantMode>('standard');
    const [messages, setMessages] = useState<ChatMessageItem[]>([]);
    const [input, setInput] = useState('');
    const [sending, setSending] = useState(false);
    const [chatError, setChatError] = useState<string | null>(null);
    const sessionIdRef = useRef<string>(`session_${Date.now()}`);
    const threadContainerRef = useRef<HTMLDivElement>(null);

    // Live Voice state (gemini-3.8-live)
    const [voiceStatus, setVoiceStatus] = useState<'idle' | 'connecting' | 'live' | 'error'>('idle');
    const [voiceError, setVoiceError] = useState<string | null>(null);
    const [micMuted, setMicMuted] = useState(false);
    const [modelSpeaking, setModelSpeaking] = useState(false);
    const [voiceTranscripts, setVoiceTranscripts] = useState<VoiceTranscriptItem[]>([]);

    const wsRef = useRef<WebSocket | null>(null);
    const micStreamRef = useRef<MediaStream | null>(null);
    const captureCtxRef = useRef<AudioContext | null>(null);
    const processorRef = useRef<ScriptProcessorNode | null>(null);
    const playbackCtxRef = useRef<AudioContext | null>(null);
    const nextStartTimeRef = useRef<number>(0);
    const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
    const micMutedRef = useRef(false);

    micMutedRef.current = micMuted;

    useEffect(() => {
      if (messages.length === 0 && !sending) return;
      const el = threadContainerRef.current;
      if (el) {
        el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      }
    }, [messages, sending]);

    const locationContext = useMemo(() => {
      const target = selectedCoords ?? mapCenter;
      return {
        placeName: analysis?.location.name || selectedCoords?.name,
        latitude: target.lat,
        longitude: target.lon,
        riskScore: analysis?.risk.score,
        riskLevel: analysis?.risk.level,
        riskLabel: analysis?.risk.label,
        soilWetnessRootPct:
          analysis?.nasa_power.summary.mean_soil_wetness_root != null
            ? analysis.nasa_power.summary.mean_soil_wetness_root * 100
            : null,
        precip30dMm: analysis?.nasa_power.summary.total_precip_30d_mm ?? null,
        waterBalance7dMm: analysis?.weathernext.summary.net_water_balance_7d_mm ?? null,
        spectralIndex: activeSpectralIndex,
      };
    }, [analysis, selectedCoords, mapCenter, activeSpectralIndex]);

    const handleSendMessage = useCallback(
      async (promptOverride?: string, modeOverride?: AssistantMode) => {
        const text = (promptOverride ?? input).trim();
        if (!text || sending) return;

        const targetMode = modeOverride ?? chatMode;
        if (modeOverride) setChatMode(modeOverride);

        const userMsg: ChatMessageItem = {
          id: `u_${Date.now()}`,
          role: 'user',
          text,
          mode: targetMode,
          createdAt: Date.now(),
        };

        const nextHistory = messages.map((m) => ({ role: m.role, text: m.text }));
        setMessages((prev) => [...prev, userMsg]);
        setInput('');
        setSending(true);
        setChatError(null);

        try {
          const res = await sendAssistantChat({
            message: text,
            history: nextHistory,
            mode: targetMode,
            locationContext,
          });

          const modelMsg: ChatMessageItem = {
            id: `m_${Date.now()}`,
            role: 'model',
            text: res.reply,
            mode: res.mode,
            model: res.model,
            sources: res.sources,
            searchQueries: res.searchQueries,
            createdAt: Date.now(),
          };
          setMessages((prev) => [...prev, modelMsg]);

          if (user) {
            const title = (messages[0]?.text || text).slice(0, 80);
            persistChatTurn({
              uid: user.uid,
              sessionId: sessionIdRef.current,
              title,
              mode: res.mode,
              placeName: locationContext.placeName,
              userText: text,
              modelText: res.reply,
            }).catch(() => {
              // Non-blocking persistence error already logged in firebase.ts
            });
          }
        } catch (err: any) {
          setChatError(err?.message || "Erreur lors de l'appel à l'assistant Gemini.");
        } finally {
          setSending(false);
        }
      },
      [input, sending, chatMode, messages, locationContext, user]
    );

    const handleClearChat = useCallback(() => {
      setMessages([]);
      setChatError(null);
      sessionIdRef.current = `session_${Date.now()}`;
    }, []);

    // Stop and clean up Gemini Live voice resources
    const stopVoiceSession = useCallback(() => {
      for (const src of activeSourcesRef.current) {
        try {
          src.stop();
        } catch {
          // ignore
        }
      }
      activeSourcesRef.current = [];
      nextStartTimeRef.current = 0;

      if (processorRef.current) {
        processorRef.current.disconnect();
        processorRef.current = null;
      }
      if (captureCtxRef.current) {
        captureCtxRef.current.close().catch(() => {});
        captureCtxRef.current = null;
      }
      if (playbackCtxRef.current) {
        playbackCtxRef.current.close().catch(() => {});
        playbackCtxRef.current = null;
      }
      if (micStreamRef.current) {
        micStreamRef.current.getTracks().forEach((t) => t.stop());
        micStreamRef.current = null;
      }
      if (wsRef.current) {
        try {
          if (wsRef.current.readyState === WebSocket.OPEN) {
            wsRef.current.send(JSON.stringify({ type: 'stop' }));
          }
          wsRef.current.close();
        } catch {
          // ignore
        }
        wsRef.current = null;
      }
      setModelSpeaking(false);
      setVoiceStatus('idle');
    }, []);

    useEffect(() => {
      return () => {
        stopVoiceSession();
      };
    }, [stopVoiceSession]);

    const scheduleAudioPlayback = useCallback((base64Pcm: string) => {
      if (!playbackCtxRef.current) {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        playbackCtxRef.current = new AudioCtx({ sampleRate: 24000 });
        nextStartTimeRef.current = playbackCtxRef.current.currentTime;
      }
      const ctx = playbackCtxRef.current;
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }

      const floats = base64Pcm24kToFloat32(base64Pcm);
      if (floats.length === 0) return;

      const buffer = ctx.createBuffer(1, floats.length, 24000);
      buffer.copyToChannel(floats, 0);

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);

      const startAt = Math.max(ctx.currentTime + 0.01, nextStartTimeRef.current);
      source.start(startAt);
      nextStartTimeRef.current = startAt + buffer.duration;
      setModelSpeaking(true);

      activeSourcesRef.current.push(source);
      source.onended = () => {
        activeSourcesRef.current = activeSourcesRef.current.filter((s) => s !== source);
        if (activeSourcesRef.current.length === 0) {
          setModelSpeaking(false);
        }
      };
    }, []);

    const startVoiceSession = useCallback(async () => {
      if (voiceStatus === 'connecting' || voiceStatus === 'live') return;
      setVoiceError(null);
      setVoiceStatus('connecting');

      if (!navigator.mediaDevices?.getUserMedia) {
        setVoiceError("L'accès au microphone n'est pas supporté sur ce navigateur.");
        setVoiceStatus('error');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
          },
        });
        micStreamRef.current = stream;

        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(`${protocol}//${window.location.host}/live`);
        wsRef.current = ws;

        ws.onopen = () => {
          ws.send(
            JSON.stringify({
              type: 'start',
              context: {
                placeName: locationContext.placeName,
                latitude: locationContext.latitude,
                longitude: locationContext.longitude,
                riskScore: locationContext.riskScore,
                riskLabel: locationContext.riskLabel,
              },
            })
          );
        };

        ws.onmessage = (event) => {
          let payload: any;
          try {
            payload = JSON.parse(event.data);
          } catch {
            return;
          }

          if (payload.type === 'ready') {
            setVoiceStatus('live');
            const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
            const captureCtx = new AudioCtx();
            captureCtxRef.current = captureCtx;
            const source = captureCtx.createMediaStreamSource(stream);
            const processor = captureCtx.createScriptProcessor(4096, 1, 1);
            processorRef.current = processor;

            processor.onaudioprocess = (ev) => {
              if (micMutedRef.current || ws.readyState !== WebSocket.OPEN) return;
              const channelData = ev.inputBuffer.getChannelData(0);
              const base64Pcm = float32ToPcm16Base64(channelData, captureCtx.sampleRate);
              ws.send(JSON.stringify({ type: 'audio', data: base64Pcm }));
            };

            source.connect(processor);
            processor.connect(captureCtx.destination);
          } else if (payload.type === 'audio' && payload.data) {
            scheduleAudioPlayback(payload.data);
          } else if (payload.type === 'interrupted') {
            for (const src of activeSourcesRef.current) {
              try {
                src.stop();
              } catch {
                // ignore
              }
            }
            activeSourcesRef.current = [];
            if (playbackCtxRef.current) {
              nextStartTimeRef.current = playbackCtxRef.current.currentTime;
            }
            setModelSpeaking(false);
          } else if (payload.type === 'transcript' && payload.text) {
            setVoiceTranscripts((prev) => {
              const last = prev[prev.length - 1];
              if (last && last.speaker === payload.speaker) {
                return [
                  ...prev.slice(0, -1),
                  { ...last, text: `${last.text}${payload.text}` },
                ];
              }
              return [
                ...prev.slice(-18),
                {
                  id: `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                  speaker: payload.speaker === 'user' ? 'user' : 'model',
                  text: payload.text,
                },
              ];
            });
          } else if (payload.type === 'error') {
            setVoiceError(payload.message || 'Erreur vocale Gemini Live.');
            stopVoiceSession();
            setVoiceStatus('error');
          } else if (payload.type === 'closed') {
            stopVoiceSession();
          }
        };

        ws.onerror = () => {
          setVoiceError('Connexion WebSocket /live interrompue.');
          stopVoiceSession();
          setVoiceStatus('error');
        };

        ws.onclose = () => {
          if (wsRef.current === ws) {
            stopVoiceSession();
          }
        };
      } catch (err: any) {
        setVoiceError(err?.message || "Impossible d'accéder au microphone.");
        stopVoiceSession();
        setVoiceStatus('error');
      }
    }, [voiceStatus, locationContext, scheduleAudioPlayback, stopVoiceSession]);

    const quickPrompts = useMemo(() => {
      const place = locationContext.placeName || 'cette zone';
      return [
        {
          label: 'Actualité sécheresse (Search)',
          mode: 'search' as AssistantMode,
          prompt: `Quelles sont les dernières actualités hydrologiques et niveaux de sécheresse autour de ${place} ?`,
        },
        {
          label: 'Barrages & cours d’eau (Maps)',
          mode: 'maps' as AssistantMode,
          prompt: `Quels sont les principaux barrages, lacs, rivières ou stations hydrauliques à proximité de ${place} ?`,
        },
        {
          label: 'Plan irrigation 7 jours',
          mode: 'standard' as AssistantMode,
          prompt: `Propose un plan concret de gestion et d'irrigation sur 7 jours adapté au bilan hydrique actuel de ${place}.`,
        },
      ];
    }, [locationContext.placeName]);

    return (
      <section aria-label="Assistant IA Gemini et Voix Live" className="flex flex-col h-full min-h-0 gap-2.5 sm:gap-3">
        {/* Top Sub-Mode Switcher: Multi-Turn Chat, Brief Gemma 3, Gemini Live Voice */}
        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#050811]/90 border border-white/[0.07] shrink-0">
          <button
            type="button"
            onClick={() => setSubMode('chat')}
            aria-pressed={subMode === 'chat'}
            className={`h-8 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition-all px-1 ${
              subMode === 'chat'
                ? 'bg-sky-400/20 text-sky-200 ring-1 ring-sky-400/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <MorphIcon icon={MessageSquare} size={13} reducedMotion="user" />
            <span className="truncate">Chat</span>
          </button>
          <button
            type="button"
            onClick={() => setSubMode('brief')}
            aria-pressed={subMode === 'brief'}
            className={`h-8 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition-all px-1 ${
              subMode === 'brief'
                ? 'bg-cyan-400/20 text-cyan-200 ring-1 ring-cyan-400/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <MorphIcon icon={Sparkles} size={13} reducedMotion="user" />
            <span className="truncate">Brief Gemma</span>
          </button>
          <button
            type="button"
            onClick={() => setSubMode('voice')}
            aria-pressed={subMode === 'voice'}
            className={`h-8 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition-all px-1 ${
              subMode === 'voice'
                ? 'bg-emerald-400/20 text-emerald-200 ring-1 ring-emerald-400/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <MorphIcon icon={Mic} size={13} reducedMotion="user" />
            <span className="truncate">Voix Live</span>
          </button>
        </div>

        {subMode === 'brief' ? (
          <GemmaBriefView
            data={analysis}
            onReanalyze={onReanalyzeBrief}
            isLoading={briefLoading}
          />
        ) : subMode === 'chat' ? (
          <>
            {/* Grounding & Model Mode Selector */}
            <div className="spatial-card rounded-2xl p-2.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Moteur & Ancrage
                </span>
                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearChat}
                    aria-label="Effacer la conversation"
                    className="text-[10.5px] text-slate-400 hover:text-rose-300 inline-flex items-center gap-1 transition-colors"
                  >
                    <MorphIcon icon={Trash2} size={11} reducedMotion="user" />
                    <span>Nouveau fil</span>
                  </button>
                )}
              </div>
              <div className="grid grid-cols-4 gap-1" role="group" aria-label="Mode de réponse IA">
                {MODE_OPTIONS.map((opt) => {
                  const active = chatMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setChatMode(opt.id)}
                      title={opt.hint}
                      aria-pressed={active}
                      className={`h-11 rounded-xl px-1 flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold border transition-all ${
                        active
                          ? 'bg-sky-400/20 text-white border-sky-400/45 shadow-sm'
                          : 'bg-white/[0.03] text-slate-400 border-white/[0.06] hover:text-slate-200 hover:bg-white/[0.06]'
                      }`}
                    >
                      <MorphIcon
                        icon={opt.icon}
                        size={13}
                        className={active ? 'text-sky-300' : ''}
                        reducedMotion="user"
                      />
                      <span className="truncate">{opt.label}</span>
                    </button>
                  );
                })}
              </div>
              <p className="text-[10.5px] text-slate-400">
                {MODE_OPTIONS.find((m) => m.id === chatMode)?.hint}
                {locationContext.placeName ? ` · Zone : ${locationContext.placeName}` : ''}
              </p>
            </div>

            {/* Scrollable Multi-Turn Conversation Thread */}
            <div
              ref={threadContainerRef}
              className="spatial-card rounded-2xl p-3 flex-1 min-h-[160px] sm:min-h-[240px] max-h-[380px] overflow-y-auto scroller space-y-3"
              aria-live="polite"
            >
              {messages.length === 0 ? (
                <div className="space-y-3 py-2">
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-white">Copilote Hydrologique Gemini</p>
                    <p className="text-[11px] text-slate-400 leading-relaxed">
                      Posez vos questions en continu avec ancrage temps réel Google Search ou Google Maps.
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    {quickPrompts.map((qp) => (
                      <button
                        key={qp.label}
                        type="button"
                        onClick={() => handleSendMessage(qp.prompt, qp.mode)}
                        className="w-full text-left px-3 py-2 rounded-xl bg-white/[0.04] hover:bg-sky-400/15 border border-white/[0.08] hover:border-sky-400/35 text-[11px] text-slate-200 transition-colors"
                      >
                        <span className="font-semibold text-sky-300 block">{qp.label}</span>
                        <span className="text-slate-400 line-clamp-1">{qp.prompt}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex flex-col gap-1.5 ${
                      msg.role === 'user' ? 'items-end' : 'items-start'
                    }`}
                  >
                    <div
                      className={`max-w-[92%] rounded-2xl px-3 py-2.5 text-xs leading-relaxed whitespace-pre-wrap break-words ${
                        msg.role === 'user'
                          ? 'bg-sky-400/20 border border-sky-400/35 text-sky-50'
                          : 'bg-white/[0.05] border border-white/[0.08] text-slate-100'
                      }`}
                    >
                      {msg.text}
                    </div>

                    {/* Grounding Source Links (Web Search / Google Maps) */}
                    {msg.sources && msg.sources.length > 0 && (
                      <div className="max-w-[95%] w-full space-y-1">
                        <span className="text-[9.5px] font-semibold uppercase tracking-wider text-slate-400 px-1">
                          Sources vérifiées ({msg.sources.length})
                        </span>
                        <div className="flex flex-col gap-1">
                          {msg.sources.map((src) => (
                            <a
                              key={src.uri}
                              href={src.uri}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2.5 py-1.5 rounded-xl bg-[#050811]/90 hover:bg-sky-400/15 border border-white/10 hover:border-sky-400/40 flex items-start gap-2 transition-colors"
                            >
                              <MorphIcon
                                icon={src.type === 'maps' ? MapPin : Globe}
                                size={12}
                                className={
                                  src.type === 'maps'
                                    ? 'text-emerald-400 shrink-0 mt-0.5'
                                    : 'text-sky-400 shrink-0 mt-0.5'
                                }
                                reducedMotion="user"
                              />
                              <div className="min-w-0 flex-1">
                                <span className="text-[11px] font-medium text-sky-200 line-clamp-1">
                                  {src.title}
                                </span>
                                {src.snippet && (
                                  <span className="block text-[10px] text-slate-400 line-clamp-2 mt-0.5">
                                    {src.snippet}
                                  </span>
                                )}
                              </div>
                              <MorphIcon
                                icon={ExternalLink}
                                size={11}
                                className="text-slate-500 shrink-0 mt-0.5"
                                reducedMotion="user"
                              />
                            </a>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ))
              )}

              {sending && (
                <div className="flex items-center gap-2 text-xs text-sky-300 px-2 py-1">
                  <MorphIcon icon={Loader2} size={13} className="animate-spin" reducedMotion="user" />
                  <span>Génération en cours...</span>
                </div>
              )}
            </div>

            {chatError && (
              <p role="alert" className="text-[11px] text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2">
                {chatError}
              </p>
            )}

            {/* Chat Input Composer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSendMessage();
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Poser une question hydrologique..."
                aria-label="Message pour l'assistant Gemini"
                disabled={sending}
                className="flex-1 h-10 px-3 rounded-xl bg-[#050811]/90 border border-white/10 focus:border-sky-400/50 focus:outline-none text-xs text-white placeholder-slate-400"
              />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                aria-label="Envoyer le message"
                className="h-10 w-10 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 flex items-center justify-center shrink-0 transition-colors disabled:opacity-40"
              >
                <MorphIcon icon={Send} size={15} strokeWidth={2.2} reducedMotion="user" />
              </button>
            </form>
          </>
        ) : (
          /* REAL-TIME VOICE CONVERSATION PANEL (gemini-3.8-live) */
          <div className="spatial-card rounded-2xl p-4 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div
                  className={`w-10 h-10 rounded-2xl flex items-center justify-center border ${
                    voiceStatus === 'live'
                      ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                      : 'bg-white/[0.05] border-white/10 text-slate-300'
                  }`}
                >
                  <MorphIcon
                    icon={modelSpeaking ? Volume2 : voiceStatus === 'live' ? Radio : Mic}
                    size={18}
                    className={voiceStatus === 'live' ? 'animate-pulse' : ''}
                    reducedMotion="user"
                  />
                </div>
                <div>
                  <h3 className="text-xs font-bold text-white">Conversation Vocale en Direct</h3>
                  <p className="text-[10.5px] text-slate-400">
                    {voiceStatus === 'live'
                      ? modelSpeaking
                        ? 'Assistant en train de parler...'
                        : micMuted
                        ? 'Microphone en sourdine'
                        : 'Écoute active · Parlez naturellement'
                      : voiceStatus === 'connecting'
                      ? 'Connexion au flux audio Gemini Live...'
                      : 'Audio bidirectionnel temps réel (Gemini Live)'}
                  </p>
                </div>
              </div>
            </div>

            {voiceError && (
              <p role="alert" className="text-[11px] text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2">
                {voiceError}
              </p>
            )}

            {/* Primary Voice Controls */}
            <div className="flex items-center gap-2">
              {voiceStatus === 'idle' || voiceStatus === 'error' ? (
                <button
                  type="button"
                  onClick={startVoiceSession}
                  className="flex-1 h-10 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-semibold text-xs inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <MorphIcon icon={Mic} size={15} strokeWidth={2.3} reducedMotion="user" />
                  <span>Démarrer la session vocale</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setMicMuted((m) => !m)}
                    aria-label={micMuted ? 'Activer le microphone' : 'Couper le microphone'}
                    className={`flex-1 h-10 rounded-xl font-semibold text-xs inline-flex items-center justify-center gap-1.5 border transition-colors ${
                      micMuted
                        ? 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                        : 'bg-white/[0.06] text-white border-white/10 hover:bg-white/[0.12]'
                    }`}
                  >
                    <MorphIcon icon={micMuted ? MicOff : Mic} size={14} reducedMotion="user" />
                    <span>{micMuted ? 'Micro coupé' : 'Micro actif'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={stopVoiceSession}
                    aria-label="Terminer la session vocale"
                    className="h-10 px-4 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-400/40 font-semibold text-xs inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <MorphIcon icon={PhoneOff} size={14} reducedMotion="user" />
                    <span>Raccrocher</span>
                  </button>
                </>
              )}
            </div>

            {/* Live Transcript Feed */}
            <div className="rounded-xl bg-[#050811]/90 border border-white/[0.07] p-3 min-h-[160px] max-h-[260px] overflow-y-auto scroller space-y-2">
              {voiceTranscripts.length === 0 ? (
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Démarrez la session pour poser vos questions à voix haute sur le stress hydrique, les précipitations ou la zone sélectionnée. Vous pouvez interrompre l'assistant à tout moment.
                </p>
              ) : (
                voiceTranscripts.map((item) => (
                  <div
                    key={item.id}
                    className={`text-[11.5px] leading-relaxed ${
                      item.speaker === 'user' ? 'text-sky-200' : 'text-emerald-200'
                    }`}
                  >
                    <span className="font-semibold uppercase text-[9.5px] tracking-wider opacity-75 mr-1.5">
                      {item.speaker === 'user' ? 'Vous' : 'AQUA-PULSE'}
                    </span>
                    <span>{item.text}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </section>
    );
  }
);
