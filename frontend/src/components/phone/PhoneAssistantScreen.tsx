import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MorphIcon } from 'morphicons/react';
import {
  Send,
  Globe,
  MapPin,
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
  X,
} from 'lucide';
import { AnalysisResponse, AssistantMode, ChatMessageItem } from '../../types';
import { sendAssistantChat } from '../../services/api';
import { useFirebaseAuth } from '../../contexts/FirebaseAuthContext';
import { persistChatTurn } from '../../services/firebase';
import { GemmaBriefView } from '../GemmaBriefView';
import { ChatMarkdown } from '../ChatMarkdown';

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

/**
 * Crisp circular Voice Live waveform + 4-point sparkle icon matching the user's reference.
 */
const VoiceLiveIcon: React.FC<{ size?: number; className?: string }> = ({
  size = 20,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
    className={className}
  >
    {/* Three vertical soundwave bars */}
    <rect x="5" y="10.2" width="2.4" height="7.2" rx="1.2" />
    <rect x="9.6" y="7.8" width="2.4" height="10.8" rx="1.2" />
    <rect x="14.2" y="11.6" width="2.4" height="5.2" rx="1.2" />
    {/* Four-point sparkle star */}
    <path d="M18.2 3.2L19.15 5.65L21.6 6.6L19.15 7.55L18.2 10L17.25 7.55L14.8 6.6L17.25 5.65L18.2 3.2Z" />
  </svg>
);

/**
 * Completely independent Phone-native Assistant experience:
 * - Zero nested double scrollbars (single flex-1 touch scroller)
 * - Unified single intelligent AI engine (Gemini 4 + auto Search/Maps grounding)
 * - Chat & Voice Live merged with a dedicated circular Voice Live icon button
 */
export const PhoneAssistantScreen: React.FC<Props> = React.memo(
  ({ analysis, selectedCoords, mapCenter, activeSpectralIndex, onReanalyzeBrief, briefLoading }) => {
    const { user } = useFirebaseAuth();

    const [subMode, setSubMode] = useState<'chat' | 'brief'>('chat');
    const [voiceOpen, setVoiceOpen] = useState(false);
    const [messages, setMessages] = useState<ChatMessageItem[]>([]);
    const [input, setInput] = useState('');
    const [sending, setSending] = useState(false);
    const [chatError, setChatError] = useState<string | null>(null);
    const sessionIdRef = useRef<string>(`session_${Date.now()}`);
    const threadRef = useRef<HTMLDivElement>(null);

    // Live Voice state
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
    const voiceHasErrorRef = useRef(false);

    micMutedRef.current = micMuted;

    useEffect(() => {
      if (messages.length === 0 && !sending) return;
      const el = threadRef.current;
      if (el) {
        el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      }
    }, [messages, sending]);

    const locationContext = useMemo(() => {
      const target = selectedCoords ?? mapCenter;
      const es = analysis?.earth_science;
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
        soilPh: es?.soilgrids.status === 'live' ? es.soilgrids.ph_h2o : null,
        soilTexture: es?.soilgrids.status === 'live' ? es.soilgrids.texture_class ?? undefined : undefined,
        soilClayPct: es?.soilgrids.status === 'live' ? es.soilgrids.clay_pct : null,
        soilSandPct: es?.soilgrids.status === 'live' ? es.soilgrids.sand_pct : null,
        seismicCount: es?.usgs_seismic.status === 'live' ? es.usgs_seismic.event_count : null,
        maxQuakeMag: es?.usgs_seismic.status === 'live' ? es.usgs_seismic.max_magnitude : null,
        biodiversityOccurrences:
          es?.gbif_biodiversity.status === 'live' ? es.gbif_biodiversity.total_occurrences : null,
        topSpecies:
          es?.gbif_biodiversity.status === 'live'
            ? es.gbif_biodiversity.top_species.slice(0, 4).map((s) => s.scientific_name)
            : undefined,
      };
    }, [analysis, selectedCoords, mapCenter, activeSpectralIndex]);

    const handleSendMessage = useCallback(
      async (promptOverride?: string, modeOverride?: AssistantMode) => {
        const text = (promptOverride ?? input).trim();
        if (!text || sending) return;

        const targetMode: AssistantMode = modeOverride ?? 'standard';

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
            }).catch(() => {});
          }
        } catch (err: any) {
          setChatError(err?.message || "Erreur lors de l'appel à l'assistant Gemini.");
        } finally {
          setSending(false);
        }
      },
      [input, sending, messages, locationContext, user]
    );

    const handleClearChat = useCallback(() => {
      setMessages([]);
      setChatError(null);
      sessionIdRef.current = `session_${Date.now()}`;
    }, []);

    const stopVoiceSession = useCallback((preserveError = false) => {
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
        const currentWs = wsRef.current;
        wsRef.current = null;
        try {
          if (currentWs.readyState === WebSocket.OPEN) {
            currentWs.send(JSON.stringify({ type: 'stop' }));
          }
          currentWs.close();
        } catch {
          // ignore
        }
      }
      setModelSpeaking(false);
      setVoiceStatus(preserveError || voiceHasErrorRef.current ? 'error' : 'idle');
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
      voiceHasErrorRef.current = false;
      setVoiceError(null);
      setVoiceStatus('connecting');

      if (!navigator.mediaDevices?.getUserMedia) {
        voiceHasErrorRef.current = true;
        setVoiceError("L'accès au microphone n'est pas supporté sur ce navigateur.");
        setVoiceStatus('error');
        return;
      }

      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        const captureCtx = new AudioCtx({ sampleRate: 16000 });
        const playbackCtx = new AudioCtx({ sampleRate: 24000 });
        if (captureCtx.state === 'suspended') void captureCtx.resume();
        if (playbackCtx.state === 'suspended') void playbackCtx.resume();
        captureCtxRef.current = captureCtx;
        playbackCtxRef.current = playbackCtx;
        nextStartTimeRef.current = playbackCtx.currentTime;

        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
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
            const activeCapture = captureCtxRef.current ?? new AudioCtx({ sampleRate: 16000 });
            captureCtxRef.current = activeCapture;
            if (activeCapture.state === 'suspended') void activeCapture.resume();
            const source = activeCapture.createMediaStreamSource(stream);
            const processor = activeCapture.createScriptProcessor(4096, 1, 1);
            processorRef.current = processor;

            processor.onaudioprocess = (ev) => {
              if (micMutedRef.current || ws.readyState !== WebSocket.OPEN) return;
              const channelData = ev.inputBuffer.getChannelData(0);
              const base64Pcm = float32ToPcm16Base64(channelData, activeCapture.sampleRate);
              ws.send(JSON.stringify({ type: 'audio', data: base64Pcm }));
            };

            source.connect(processor);
            processor.connect(activeCapture.destination);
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
                return [...prev.slice(0, -1), { ...last, text: `${last.text}${payload.text}` }];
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
            voiceHasErrorRef.current = true;
            setVoiceError(payload.message || 'Erreur vocale Gemini Live.');
            stopVoiceSession(true);
          } else if (payload.type === 'closed') {
            stopVoiceSession(voiceHasErrorRef.current);
          }
        };

        ws.onerror = () => {
          voiceHasErrorRef.current = true;
          setVoiceError('Connexion WebSocket /live interrompue.');
          stopVoiceSession(true);
        };

        ws.onclose = () => {
          if (wsRef.current === ws) stopVoiceSession(voiceHasErrorRef.current);
        };
      } catch (err: any) {
        voiceHasErrorRef.current = true;
        setVoiceError(err?.message || "Impossible d'accéder au microphone.");
        stopVoiceSession(true);
      }
    }, [voiceStatus, locationContext, scheduleAudioPlayback, stopVoiceSession]);

    const quickPrompts = useMemo(() => {
      const place = locationContext.placeName || 'cette zone';
      return [
        {
          label: 'Actualité sécheresse',
          prompt: `Quelles sont les dernières actualités hydrologiques et niveaux de sécheresse autour de ${place} ?`,
        },
        {
          label: 'Barrages & cours d’eau',
          prompt: `Quels sont les principaux barrages, lacs, rivières ou stations hydrauliques à proximité de ${place} ?`,
        },
        {
          label: 'Plan irrigation 7 jours',
          prompt: `Propose un plan concret de gestion et d'irrigation sur 7 jours adapté au bilan hydrique actuel de ${place}.`,
        },
      ];
    }, [locationContext.placeName]);

    return (
      <section
        aria-label="Assistant IA Mobile"
        className="h-full flex flex-col min-h-0 overflow-hidden bg-[#050811]"
      >
        {/* Compact 2-Tab Segmented Control (Chat + Voice Live merged | Brief) */}
        <div className="px-phi-3 pt-phi-2 pb-phi-2 border-b border-white/[0.07] shrink-0 space-y-phi-2">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-white/[0.04] border border-white/[0.07]">
            <button
              type="button"
              onClick={() => setSubMode('chat')}
              aria-pressed={subMode === 'chat'}
              className={`h-9 rounded-lg text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 phi-transition ${
                subMode === 'chat'
                  ? 'bg-sky-400/20 text-sky-200 ring-1 ring-sky-400/40'
                  : 'text-slate-400'
              }`}
            >
              <MorphIcon icon={MessageSquare} size={14} reducedMotion="user" />
              <span>Chat</span>
            </button>
            <button
              type="button"
              onClick={() => setSubMode('brief')}
              aria-pressed={subMode === 'brief'}
              className={`h-9 rounded-lg text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 phi-transition ${
                subMode === 'brief'
                  ? 'bg-cyan-400/20 text-cyan-200 ring-1 ring-cyan-400/40'
                  : 'text-slate-400'
              }`}
            >
              <MorphIcon icon={Sparkles} size={14} reducedMotion="user" />
              <span>Brief</span>
            </button>
          </div>

          {/* Unified Engine Status + Clear Conversation (replaces the 4 separate mode buttons) */}
          {subMode === 'chat' && messages.length > 0 && (
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-sky-300/90">
                <MorphIcon icon={Sparkles} size={12} reducedMotion="user" />
                <span>Assistant unifié · Analyse, Search & Maps</span>
              </span>
              <button
                type="button"
                onClick={handleClearChat}
                aria-label="Effacer la conversation"
                className="h-7 px-2 rounded-lg bg-white/[0.05] text-[11px] text-slate-300 active:text-rose-300 inline-flex items-center gap-1 shrink-0"
              >
                <MorphIcon icon={Trash2} size={12} reducedMotion="user" />
                <span>Nouveau</span>
              </button>
            </div>
          )}
        </div>

        {/* BODY — ONE SINGLE CLEAN SCROLLER (ZERO NESTED SCROLLBARS) */}
        {subMode === 'brief' ? (
          <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden mobile-scroller p-phi-3">
            <GemmaBriefView
              data={analysis}
              onReanalyze={onReanalyzeBrief}
              isLoading={briefLoading}
            />
          </div>
        ) : (
          <>
            <div
              ref={threadRef}
              className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden mobile-scroller px-phi-3 py-phi-3 space-y-3"
              aria-live="polite"
            >
              {messages.length === 0 && !voiceOpen ? (
                <div className="space-y-3">
                  <div className="rounded-2xl bg-white/[0.03] border border-white/[0.07] p-phi-3 space-y-1">
                    <p className="text-[13px] font-bold text-white">Copilote Hydrologique Gemini</p>
                    <p className="text-[12px] text-slate-400 leading-relaxed">
                      Posez vos questions par écrit ou lancez la voix en direct
                      {locationContext.placeName ? ` pour ${locationContext.placeName}` : ''}.
                    </p>
                  </div>
                  <div className="space-y-2">
                    {quickPrompts.map((qp) => (
                      <button
                        key={qp.label}
                        type="button"
                        onClick={() => handleSendMessage(qp.prompt)}
                        className="w-full text-left px-3.5 py-3 rounded-2xl bg-white/[0.04] active:bg-sky-400/15 border border-white/[0.08] text-[12px] text-slate-200 phi-transition"
                      >
                        <span className="font-semibold text-sky-300 block">{qp.label}</span>
                        <span className="text-slate-400 line-clamp-1 mt-0.5">{qp.prompt}</span>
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
                      className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed break-words ${
                        msg.role === 'user'
                          ? 'bg-sky-400/20 border border-sky-400/35 text-sky-50 whitespace-pre-wrap'
                          : 'bg-white/[0.05] border border-white/[0.08] text-slate-100'
                      }`}
                    >
                      {msg.role === 'model' ? <ChatMarkdown content={msg.text} /> : msg.text}
                    </div>

                    {msg.sources && msg.sources.length > 0 && (
                      <div className="max-w-[92%] w-full space-y-1.5">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 px-1">
                          Sources vérifiées ({msg.sources.length})
                        </span>
                        {msg.sources.map((src) => (
                          <a
                            key={src.uri}
                            href={src.uri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3 py-2 rounded-xl bg-white/[0.04] border border-white/10 flex items-start gap-2"
                          >
                            <MorphIcon
                              icon={src.type === 'maps' ? MapPin : Globe}
                              size={13}
                              className={
                                src.type === 'maps'
                                  ? 'text-emerald-400 shrink-0 mt-0.5'
                                  : 'text-sky-400 shrink-0 mt-0.5'
                              }
                              reducedMotion="user"
                            />
                            <div className="min-w-0 flex-1">
                              <span className="text-[12px] font-medium text-sky-200 line-clamp-1">
                                {src.title}
                              </span>
                              {src.snippet && (
                                <span className="block text-[11px] text-slate-400 line-clamp-2 mt-0.5">
                                  {src.snippet}
                                </span>
                              )}
                            </div>
                            <MorphIcon
                              icon={ExternalLink}
                              size={12}
                              className="text-slate-500 shrink-0 mt-0.5"
                              reducedMotion="user"
                            />
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}

              {/* Inline Voice Live Panel when launched from the circular Voice Live icon */}
              {voiceOpen && (
                <div
                  data-voice-live-panel="open"
                  className="rounded-2xl bg-[#0a1222] border border-emerald-400/30 p-phi-3 space-y-3 phi-enter-up"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                          voiceStatus === 'live'
                            ? 'bg-emerald-400 text-slate-950 animate-pulse'
                            : 'bg-white text-slate-950'
                        }`}
                      >
                        {voiceStatus === 'live' ? (
                          <MorphIcon
                            icon={modelSpeaking ? Volume2 : Radio}
                            size={17}
                            reducedMotion="user"
                          />
                        ) : (
                          <VoiceLiveIcon size={18} />
                        )}
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-[12.5px] font-bold text-white truncate">
                          Voix Live Gemini
                        </h3>
                        <p className="text-[11px] text-slate-400 truncate">
                          {voiceStatus === 'live'
                            ? modelSpeaking
                              ? 'Assistant en train de parler...'
                              : micMuted
                              ? 'Microphone coupé'
                              : 'Écoute active · Parlez naturellement'
                            : voiceStatus === 'connecting'
                            ? 'Connexion audio en cours...'
                            : 'Audio bidirectionnel temps réel'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        stopVoiceSession();
                        setVoiceOpen(false);
                      }}
                      aria-label="Fermer la session vocale"
                      className="w-8 h-8 rounded-xl bg-white/[0.06] text-slate-300 flex items-center justify-center shrink-0"
                    >
                      <MorphIcon icon={X} size={15} reducedMotion="user" />
                    </button>
                  </div>

                  {voiceError && (
                    <p
                      role="alert"
                      className="text-[12px] text-rose-200 bg-rose-500/15 border border-rose-500/35 rounded-xl px-3 py-2"
                    >
                      {voiceError}
                    </p>
                  )}

                  {voiceTranscripts.length > 0 && (
                    <div className="rounded-xl bg-[#050811]/80 border border-white/[0.07] p-2.5 max-h-40 overflow-y-auto mobile-scroller space-y-2">
                      {voiceTranscripts.map((item) => (
                        <div
                          key={item.id}
                          className={`text-[12px] leading-relaxed ${
                            item.speaker === 'user' ? 'text-sky-200' : 'text-emerald-200'
                          }`}
                        >
                          <span className="font-semibold uppercase text-[9.5px] tracking-wider opacity-75 mr-1.5">
                            {item.speaker === 'user' ? 'Vous' : 'AQUA-PULSE'}
                          </span>
                          <span>{item.text}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    {voiceStatus === 'idle' || voiceStatus === 'error' ? (
                      <button
                        type="button"
                        onClick={() => void startVoiceSession()}
                        className="flex-1 h-10 rounded-xl bg-white text-slate-950 font-semibold text-xs inline-flex items-center justify-center gap-2"
                      >
                        <VoiceLiveIcon size={16} />
                        <span>Relancer la voix en direct</span>
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => setMicMuted((m) => !m)}
                          aria-label={micMuted ? 'Activer le microphone' : 'Couper le microphone'}
                          className={`flex-1 h-10 rounded-xl font-semibold text-xs inline-flex items-center justify-center gap-1.5 border ${
                            micMuted
                              ? 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                              : 'bg-white/[0.06] text-white border-white/10'
                          }`}
                        >
                          <MorphIcon icon={micMuted ? MicOff : Mic} size={14} reducedMotion="user" />
                          <span>{micMuted ? 'Micro coupé' : 'Micro actif'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            stopVoiceSession();
                            setVoiceOpen(false);
                          }}
                          aria-label="Terminer la session vocale"
                          className="h-10 px-3.5 rounded-xl bg-rose-500/20 text-rose-200 border border-rose-400/40 font-semibold text-xs inline-flex items-center justify-center gap-1.5"
                        >
                          <MorphIcon icon={PhoneOff} size={14} reducedMotion="user" />
                          <span>Raccrocher</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}

              {sending && (
                <div className="flex items-center gap-2 text-xs text-sky-300 px-1 py-1">
                  <MorphIcon icon={Loader2} size={14} className="animate-spin" reducedMotion="user" />
                  <span>Génération en cours...</span>
                </div>
              )}

              {chatError && (
                <div
                  role="alert"
                  className="text-[12px] text-rose-200 bg-rose-500/15 border border-rose-500/35 rounded-2xl px-3.5 py-2.5 leading-relaxed"
                >
                  {chatError}
                </div>
              )}
            </div>

            {/* Pinned Native Mobile Chat Composer with Merged Circular Voice Live Icon */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSendMessage();
              }}
              className="shrink-0 px-phi-3 py-phi-2 bg-[#070b15] border-t border-white/[0.08] flex items-center gap-2"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Poser une question hydrologique..."
                aria-label="Message pour l'assistant Gemini"
                disabled={sending}
                className="flex-1 h-11 px-3.5 rounded-full bg-white/[0.05] border border-white/10 focus:border-sky-400/50 focus:outline-none text-[13px] text-white placeholder-slate-400 min-w-0"
              />

              {input.trim() ? (
                <button
                  type="submit"
                  disabled={sending}
                  aria-label="Envoyer le message"
                  className="h-11 w-11 rounded-full bg-sky-400 active:bg-sky-300 text-slate-950 flex items-center justify-center shrink-0 phi-transition disabled:opacity-40"
                >
                  <MorphIcon icon={Send} size={17} strokeWidth={2.2} reducedMotion="user" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    if (voiceStatus === 'live' || voiceStatus === 'connecting') {
                      stopVoiceSession();
                      setVoiceOpen(false);
                    } else {
                      setVoiceOpen(true);
                      void startVoiceSession();
                    }
                  }}
                  aria-label="Lancer la conversation Voix Live"
                  title="Voix Live"
                  className={`h-11 w-11 rounded-full flex items-center justify-center shrink-0 shadow-md phi-transition ${
                    voiceStatus === 'live' || voiceStatus === 'connecting'
                      ? 'bg-emerald-400 text-slate-950 ring-2 ring-emerald-400/40 animate-pulse'
                      : 'bg-white text-slate-950 active:scale-95'
                  }`}
                >
                  <VoiceLiveIcon size={22} />
                </button>
              )}
            </form>
          </>
        )}
      </section>
    );
  }
);
