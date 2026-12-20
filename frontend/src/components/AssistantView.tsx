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
  Bot,
  Terminal,
  Check,
  AlertTriangle,
  History,
  LogIn,
} from 'lucide';
import {
  AgentUiAction,
  AnalysisResponse,
  AssistantMode,
  ChatMessageItem,
  ChatSessionDoc,
} from '../types';
import { sendAssistantChat, sendOrbisAgentChat } from '../services/api';
import { formatAgentActionLabel, formatAgentToolLabel } from '../utils/agentActions';
import { useFirebaseAuth } from '../contexts/FirebaseAuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { persistChatTurn } from '../services/firebase';
import { GemmaBriefView } from './GemmaBriefView';
import { ChatMarkdown } from './ChatMarkdown';
import { APP_BRAND } from '../config/brand';
import { checkLiveWsCapability, resolveLiveWebSocketUrl } from '../utils/liveWsUrl';

interface Props {
  analysis: AnalysisResponse | null;
  selectedCoords: { lat: number; lon: number; name?: string } | null;
  mapCenter: { lat: number; lon: number };
  activeSpectralIndex: string;
  onReanalyzeBrief: () => void;
  briefLoading: boolean;
  analysisError?: string | null;
  onRetryAnalysis?: () => void;
  agentSessionId?: string;
  onExecuteAgentActions?: (actions: AgentUiAction[]) => void;
  onSelectSavedZone?: (lat: number, lon: number, name?: string) => void;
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
    <rect x="5" y="10.2" width="2.4" height="7.2" rx="1.2" />
    <rect x="9.6" y="7.8" width="2.4" height="10.8" rx="1.2" />
    <rect x="14.2" y="11.6" width="2.4" height="5.2" rx="1.2" />
    <path d="M18.2 3.2L19.15 5.65L21.6 6.6L19.15 7.55L18.2 10L17.25 7.55L14.8 6.6L17.25 5.65L18.2 3.2Z" />
  </svg>
);

export const AssistantView: React.FC<Props> = React.memo(
  ({
    analysis,
    selectedCoords,
    mapCenter,
    activeSpectralIndex,
    onReanalyzeBrief,
    briefLoading,
    analysisError = null,
    onRetryAnalysis,
    agentSessionId = 'default',
    onExecuteAgentActions,
    onSelectSavedZone,
  }) => {
    const {
      user,
      signInWithGoogle,
      chatSessions,
      savedAnalyses,
      loadChatSessionMessages,
      removeChatSession,
    } = useFirebaseAuth();
    const { lang, t } = useLanguage();

    const [subMode, setSubMode] = useState<'chat' | 'agent' | 'brief' | 'history'>('chat');
    const [voiceOpen, setVoiceOpen] = useState(false);
    const [messages, setMessages] = useState<ChatMessageItem[]>([]);
    const [input, setInput] = useState('');
    const [sending, setSending] = useState(false);
    const [chatError, setChatError] = useState<string | null>(null);
    const [loadingSessionId, setLoadingSessionId] = useState<string | null>(null);
    const sessionIdRef = useRef<string>(`session_${Date.now()}`);
    const threadContainerRef = useRef<HTMLDivElement>(null);
    const requestAbortRef = useRef<AbortController | null>(null);

    useEffect(() => {
      return () => {
        requestAbortRef.current?.abort();
      };
    }, []);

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
    const voiceHasErrorRef = useRef(false);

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

        const targetMode: AssistantMode =
          modeOverride ?? (subMode === 'agent' ? 'agent' : 'standard');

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

        requestAbortRef.current?.abort();
        const controller = new AbortController();
        requestAbortRef.current = controller;

        try {
          if (targetMode === 'agent') {
            const agentRes = await sendOrbisAgentChat({
              message: text,
              sessionId: agentSessionId,
              history: nextHistory,
              locationContext: {
                placeName: locationContext.placeName,
                latitude: locationContext.latitude,
                longitude: locationContext.longitude,
                riskScore: locationContext.riskScore,
                riskLevel: locationContext.riskLevel,
                riskLabel: locationContext.riskLabel,
                spectralIndex: locationContext.spectralIndex,
              },
              signal: controller.signal,
            });

            if (controller.signal.aborted) return;

            if (agentRes.actions.length > 0) {
              onExecuteAgentActions?.(agentRes.actions);
            }

            const modelMsg: ChatMessageItem = {
              id: `m_${Date.now()}`,
              role: 'model',
              text: agentRes.reply,
              mode: 'agent',
              model: agentRes.model,
              steps: agentRes.steps,
              actions: agentRes.actions,
              createdAt: Date.now(),
            };
            setMessages((prev) => [...prev, modelMsg]);
            if (user) {
              const title = (messages[0]?.text || text).slice(0, 80);
              persistChatTurn({
                uid: user.uid,
                sessionId: sessionIdRef.current,
                title,
                mode: 'agent',
                placeName: locationContext.placeName,
                userText: text,
                modelText: agentRes.reply,
              }).catch(() => {});
            }
            return;
          }

          const res = await sendAssistantChat({
            message: text,
            history: nextHistory,
            mode: targetMode,
            locationContext,
          });

          if (controller.signal.aborted) return;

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
          if (controller.signal.aborted || err?.name === 'AbortError') return;
          setChatError(err?.message || "Erreur lors de l'appel à l'assistant.");
        } finally {
          if (requestAbortRef.current === controller) {
            requestAbortRef.current = null;
          }
          setSending(false);
        }
      },
      [input, sending, subMode, messages, agentSessionId, locationContext, onExecuteAgentActions, user]
    );

    const handleCancelRequest = useCallback(() => {
      requestAbortRef.current?.abort();
      requestAbortRef.current = null;
      setSending(false);
    }, []);

    const handleClearChat = useCallback(() => {
      requestAbortRef.current?.abort();
      requestAbortRef.current = null;
      setSending(false);
      setMessages([]);
      setChatError(null);
      sessionIdRef.current = `session_${Date.now()}`;
    }, []);

    const handleResumeSession = useCallback(
      async (session: ChatSessionDoc) => {
        if (loadingSessionId) return;
        setLoadingSessionId(session.id);
        setChatError(null);
        try {
          const loaded = await loadChatSessionMessages(session.id);
          sessionIdRef.current = session.id;
          setMessages(loaded);
          setSubMode(session.lastMode === 'agent' ? 'agent' : 'chat');
        } catch (err: any) {
          setChatError(err?.message || 'Chargement de session impossible.');
        } finally {
          setLoadingSessionId(null);
        }
      },
      [loadingSessionId, loadChatSessionMessages]
    );

    const handleDeleteSession = useCallback(
      async (sessionId: string) => {
        try {
          await removeChatSession(sessionId);
          if (sessionIdRef.current === sessionId) {
            setMessages([]);
            sessionIdRef.current = `session_${Date.now()}`;
          }
        } catch (err: any) {
          setChatError(err?.message || 'Suppression de session impossible.');
        }
      },
      [removeChatSession]
    );

    // Stop and clean up Gemini Live voice resources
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

      const wsCap = await checkLiveWsCapability();
      if (!wsCap.supported) {
        voiceHasErrorRef.current = true;
        setVoiceError(wsCap.reason || 'Audio temps réel indisponible sur cet hébergement.');
        setVoiceStatus('error');
        return;
      }

      try {
        // Create and resume AudioContexts during the user click gesture to satisfy browser autoplay policy
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        const captureCtx = new AudioCtx({ sampleRate: 16000 });
        const playbackCtx = new AudioCtx({ sampleRate: 24000 });
        if (captureCtx.state === 'suspended') void captureCtx.resume();
        if (playbackCtx.state === 'suspended') void playbackCtx.resume();
        captureCtxRef.current = captureCtx;
        playbackCtxRef.current = playbackCtx;
        nextStartTimeRef.current = playbackCtx.currentTime;

        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
          },
        });
        micStreamRef.current = stream;

        const ws = new WebSocket(resolveLiveWebSocketUrl('/live'));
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
          if (wsRef.current === ws) {
            stopVoiceSession(voiceHasErrorRef.current);
          }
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
          label: lang === 'en' ? 'Vegetation & geology' : 'Végétation & sols',
          prompt: `Analyse l'état de la végétation, des sols et de l'occupation du terrain autour de ${place}.`,
        },
        {
          label: lang === 'en' ? 'Climate & terrain balance' : 'Bilan terrain & climat',
          prompt: `Résume la situation climatique, les précipitations récentes et le bilan terrain de ${place}.`,
        },
        {
          label: 'Risques & biodiversité',
          prompt: `Quels sont les principaux enjeux environnementaux, risques naturels et espèces observées près de ${place} ?`,
        },
      ];
    }, [locationContext.placeName]);

    const agentQuickPrompts = useMemo(() => {
      const place = locationContext.placeName || 'Marrakech';
      return [
        {
          label: `Explorer ${place} en 3D + NDVI`,
          prompt: `Déplace la carte vers ${place}, passe en vue 3D, applique l'indice NDVI et résume les mesures climat et sol.`,
        },
        {
          label: 'Sismicité & géologie Etna',
          prompt: `Localise le volcan Etna, interroge USGS et SoilGrids puis affiche un indice géologie ou thermique adapté sur la carte.`,
        },
        {
          label: 'Audit complet de la zone active',
          prompt: `Lis l'état actuel de la carte, exécute une analyse climat + sciences de la Terre et ouvre l'onglet Télémétrie.`,
        },
      ];
    }, [locationContext.placeName]);

    return (
      <section aria-label="Assistant IA et Voix Live" className="flex flex-col flex-1 h-full min-h-0 gap-2.5">
        {/* Top Sub-Mode Switcher: Chat | Agent | Brief | Historique */}
        <div
          role="tablist"
          aria-label="Modes de l'Assistant"
          className="orbis-section grid grid-cols-4 gap-1 p-1 !rounded-xl shrink-0"
        >
          <button
            type="button"
            role="tab"
            onClick={() => setSubMode('chat')}
            aria-selected={subMode === 'chat'}
            className={`h-8 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 phi-transition px-1 min-w-0 ${
              subMode === 'chat'
                ? 'bg-white/[0.1] text-sky-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <span className="hidden sm:inline-flex shrink-0">
              <MorphIcon icon={MessageSquare} size={12} reducedMotion="user" />
            </span>
            <span className="truncate">{t('assistant.chat')}</span>
          </button>
          <button
            type="button"
            role="tab"
            onClick={() => setSubMode('agent')}
            aria-selected={subMode === 'agent'}
            data-testid="assistant-agent-tab"
            className={`h-8 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 phi-transition px-1 min-w-0 ${
              subMode === 'agent'
                ? 'bg-white/[0.1] text-violet-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <span className="hidden sm:inline-flex shrink-0">
              <MorphIcon icon={Bot} size={12} reducedMotion="user" />
            </span>
            <span className="truncate">{t('assistant.agent')}</span>
          </button>
          <button
            type="button"
            role="tab"
            onClick={() => setSubMode('brief')}
            aria-selected={subMode === 'brief'}
            aria-label={t('assistant.briefFull')}
            title={t('assistant.briefFull')}
            className={`h-8 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 phi-transition px-1 min-w-0 ${
              subMode === 'brief'
                ? 'bg-white/[0.1] text-emerald-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <span className="hidden sm:inline-flex shrink-0">
              <MorphIcon icon={Sparkles} size={12} reducedMotion="user" />
            </span>
            <span className="sm:hidden truncate">{t('assistant.brief')}</span>
            <span className="hidden sm:inline truncate">{t('assistant.briefFull')}</span>
          </button>
          <button
            type="button"
            role="tab"
            onClick={() => setSubMode('history')}
            aria-selected={subMode === 'history'}
            data-testid="desktop-assistant-history-tab"
            className={`h-8 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 phi-transition px-1 min-w-0 ${
              subMode === 'history'
                ? 'bg-white/[0.1] text-amber-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <span className="hidden sm:inline-flex shrink-0">
              <MorphIcon icon={History} size={12} reducedMotion="user" />
            </span>
            <span className="truncate">{t('assistant.history')}</span>
          </button>
        </div>

        {subMode === 'brief' ? (
          <div className="flex-1 min-h-0 overflow-y-auto scroller pr-0.5">
            <GemmaBriefView
              data={analysis}
              onReanalyze={onReanalyzeBrief}
              isLoading={briefLoading}
              analysisError={analysisError}
              onRetryAnalysis={onRetryAnalysis}
            />
          </div>
        ) : subMode === 'history' ? (
          <div
            data-testid="assistant-history-panel"
            className="flex-1 min-h-0 overflow-y-auto scroller pr-0.5 space-y-3"
          >
            <div className="orbis-section p-3.5 space-y-1">
              <h2 className="text-xs font-bold text-white flex items-center gap-1.5">
                <MorphIcon icon={History} size={13} className="text-amber-300" reducedMotion="user" />
                <span>{t('assistant.historyTitle')}</span>
              </h2>
              <p className="text-[11px] text-slate-400">{t('assistant.historySubtitle')}</p>
            </div>

            {!user ? (
              <div className="orbis-section p-5 text-center space-y-3">
                <p className="text-xs text-slate-300 leading-relaxed">{t('assistant.signInPrompt')}</p>
                <button
                  type="button"
                  onClick={() => void signInWithGoogle()}
                  className="h-9 px-4 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-xs inline-flex items-center justify-center gap-2"
                >
                  <MorphIcon icon={LogIn} size={14} reducedMotion="user" />
                  <span>{t('action.signIn')}</span>
                </button>
              </div>
            ) : (
              <>
                <div className="space-y-1.5">
                  <h3 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400 px-1">
                    {t('assistant.savedChats')} ({chatSessions.length})
                  </h3>
                  {chatSessions.length === 0 ? (
                    <p className="text-xs text-slate-400 orbis-section p-3.5">
                      {t('assistant.noChats')}
                    </p>
                  ) : (
                    <div className="orbis-section divide-y divide-white/[0.07] overflow-hidden">
                      {chatSessions.map((session) => (
                        <div
                          key={session.id}
                          className="px-3 py-2.5 flex items-center gap-2 hover:bg-white/[0.03] transition-colors"
                        >
                          <button
                            type="button"
                            onClick={() => void handleResumeSession(session)}
                            disabled={loadingSessionId === session.id}
                            className="flex-1 min-w-0 text-left space-y-0.5"
                          >
                            <p className="text-xs font-semibold text-white truncate">{session.title}</p>
                            <p className="text-[10.5px] font-mono text-slate-400 truncate">
                              {session.lastMode.toUpperCase()}
                              {session.placeName ? ` · ${session.placeName}` : ''} ·{' '}
                              {new Date(session.updatedAtMs).toLocaleDateString(
                                lang === 'en' ? 'en-US' : 'fr-FR'
                              )}
                            </p>
                          </button>
                          {loadingSessionId === session.id ? (
                            <MorphIcon
                              icon={Loader2}
                              size={14}
                              className="animate-spin text-sky-400 shrink-0"
                              reducedMotion="user"
                            />
                          ) : (
                            <button
                              type="button"
                              onClick={() => void handleDeleteSession(session.id)}
                              aria-label={`Supprimer ${session.title}`}
                              className="w-8 h-8 rounded-lg text-slate-400 hover:bg-rose-500/15 hover:text-rose-300 flex items-center justify-center shrink-0 transition-colors"
                            >
                              <MorphIcon icon={Trash2} size={13} reducedMotion="user" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-1.5 pt-1">
                  <h3 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400 px-1">
                    {t('assistant.savedZones')} ({savedAnalyses.length})
                  </h3>
                  {savedAnalyses.length === 0 ? (
                    <p className="text-xs text-slate-400 orbis-section p-3.5">
                      {t('assistant.noZones')}
                    </p>
                  ) : (
                    <div className="orbis-section divide-y divide-white/[0.07] overflow-hidden">
                      {savedAnalyses.map((zone) => (
                        <button
                          key={zone.id}
                          type="button"
                          onClick={() =>
                            onSelectSavedZone?.(zone.latitude, zone.longitude, zone.placeName)
                          }
                          className="w-full px-3 py-2.5 text-left flex items-center justify-between gap-2 hover:bg-white/[0.03] transition-colors"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-white truncate">
                              {zone.placeName}
                            </p>
                            <p className="text-[10.5px] font-mono text-slate-400">
                              {zone.latitude.toFixed(3)}, {zone.longitude.toFixed(3)} ·{' '}
                              {zone.spectralIndex}
                            </p>
                          </div>
                          <span className="text-xs font-mono font-bold text-sky-300 shrink-0 tabular-nums">
                            {zone.riskScore}/100
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        ) : (
          <>
            {/* Inline Bar when conversation is active */}
            {messages.length > 0 && (
              <div className="flex items-center justify-between gap-2 px-1 shrink-0">
                <span className="inline-flex items-center gap-1.5 text-[10.5px] font-medium text-sky-300/90 truncate">
                  <MorphIcon icon={Sparkles} size={11} reducedMotion="user" />
                  <span className="truncate">
                    Copilote terrain · Recherche &amp; Cartographie
                    {locationContext.placeName ? ` · ${locationContext.placeName}` : ''}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={handleClearChat}
                  aria-label="Effacer la conversation"
                  className="text-[10.5px] text-slate-400 hover:text-rose-300 inline-flex items-center gap-1 transition-colors shrink-0"
                >
                  <MorphIcon icon={Trash2} size={11} reducedMotion="user" />
                  <span>Nouveau fil</span>
                </button>
              </div>
            )}

            {/* Scrollable Multi-Turn Conversation Thread — stretches to fill Dock height */}
            <div
              ref={threadContainerRef}
              className="orbis-section p-3.5 flex-1 min-h-0 overflow-y-auto scroller flex flex-col gap-3"
              aria-live="polite"
            >
              {messages.length === 0 && !voiceOpen ? (
                <div className="my-auto space-y-4 py-2">
                  <div className="space-y-1">
                    <p className="text-[13.5px] font-bold text-white">
                      {subMode === 'agent' ? `Agent ${APP_BRAND.name}` : `Copilote ${APP_BRAND.name}`}
                    </p>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      {subMode === 'agent'
                        ? `Pilotez la carte, appliquez des indices spectraux et lancez des diagnostics terrain en temps réel${
                            locationContext.placeName ? ` autour de ${locationContext.placeName}` : ''
                          }.`
                        : `Interrogez les données satellitaires, climatiques et terrain par écrit ou en voix directe${
                            locationContext.placeName ? ` pour ${locationContext.placeName}` : ''
                          }.`}
                    </p>
                  </div>
                  <div className="border-y border-white/[0.08] divide-y divide-white/[0.07]">
                    {(subMode === 'agent' ? agentQuickPrompts : quickPrompts).map((qp) => (
                      <button
                        key={qp.label}
                        type="button"
                        onClick={() =>
                          handleSendMessage(
                            qp.prompt,
                            subMode === 'agent' ? 'agent' : undefined
                          )
                        }
                        className="w-full text-left px-1 py-2.5 text-xs text-slate-200 hover:bg-white/[0.03] transition-colors"
                      >
                        <span
                          className={`font-semibold block ${
                            subMode === 'agent' ? 'text-violet-300' : 'text-sky-300'
                          }`}
                        >
                          {qp.label}
                        </span>
                        <span className="text-[11px] text-slate-400 line-clamp-1 mt-0.5">
                          {qp.prompt}
                        </span>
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
                    {msg.steps && msg.steps.length > 0 && (
                      <div className="max-w-[95%] w-full rounded-xl bg-white/[0.03] border border-white/[0.07] px-2.5 py-1.5 space-y-1">
                        {msg.steps.map((step) => (
                          <div
                            key={step.id}
                            className="flex items-center gap-1.5 text-[10.5px] text-slate-300"
                          >
                            <MorphIcon
                              icon={step.status === 'error' ? AlertTriangle : Terminal}
                              size={11}
                              className={
                                step.status === 'error'
                                  ? 'text-rose-400 shrink-0'
                                  : 'text-violet-300 shrink-0'
                              }
                              reducedMotion="user"
                            />
                            <span className="font-semibold text-white shrink-0">
                              {formatAgentToolLabel(step)}
                            </span>
                            <span className="text-slate-400 truncate flex-1">{step.summary}</span>
                            <span className="font-mono text-[9.5px] text-slate-500 shrink-0 tabular-nums">
                              {step.durationMs}ms
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    <div
                      className={`max-w-[92%] rounded-2xl px-3 py-2.5 text-xs leading-relaxed break-words ${
                        msg.role === 'user'
                          ? 'bg-sky-400/18 border border-sky-400/30 text-sky-50 whitespace-pre-wrap'
                          : 'bg-white/[0.04] border border-white/[0.07] text-slate-100'
                      }`}
                    >
                      {msg.role === 'model' ? <ChatMarkdown content={msg.text} /> : msg.text}
                    </div>

                    {msg.actions && msg.actions.length > 0 && (
                      <div className="max-w-[95%] flex flex-wrap gap-x-3 gap-y-1 px-1">
                        {msg.actions.map((act) => (
                          <span
                            key={act.id}
                            className="inline-flex items-center gap-1 text-[10.5px] font-medium text-emerald-300"
                          >
                            <MorphIcon icon={Check} size={10} reducedMotion="user" />
                            <span>{formatAgentActionLabel(act)}</span>
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Grounding Source Links (Web Search / Google Maps) */}
                    {msg.sources && msg.sources.length > 0 && (
                      <div className="max-w-[95%] w-full space-y-1 pt-0.5">
                        <span className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-slate-400 px-0.5">
                          Sources vérifiées ({msg.sources.length})
                        </span>
                        <div className="border-y border-white/[0.08] divide-y divide-white/[0.06]">
                          {msg.sources.map((src) => (
                            <a
                              key={src.uri}
                              href={src.uri}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="py-1.5 px-1 hover:bg-white/[0.03] flex items-start gap-2 transition-colors"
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

              {/* Inline Voice Live Panel when launched from the circular Voice Live icon */}
              {voiceOpen && (
                <div
                  data-voice-live-panel="open"
                  className="orbis-section border-emerald-400/25 p-3 space-y-3 phi-enter-up"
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
                            size={16}
                            reducedMotion="user"
                          />
                        ) : (
                          <VoiceLiveIcon size={18} />
                        )}
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-xs font-bold text-white truncate">Voix Live</h3>
                        <p className="text-[10.5px] text-slate-400 truncate">
                          {voiceStatus === 'live'
                            ? modelSpeaking
                              ? 'Assistant en train de parler...'
                              : micMuted
                              ? 'Microphone en sourdine'
                              : 'Écoute active · Parlez naturellement'
                            : voiceStatus === 'connecting'
                            ? 'Connexion au flux audio en direct...'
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
                      className="w-7 h-7 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 flex items-center justify-center shrink-0 transition-colors"
                    >
                      <MorphIcon icon={X} size={14} reducedMotion="user" />
                    </button>
                  </div>

                  {voiceError && (
                    <p
                      role="alert"
                      className="text-[11px] text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2"
                    >
                      {voiceError}
                    </p>
                  )}

                  {voiceTranscripts.length > 0 && (
                    <div className="rounded-xl bg-[#050811]/90 border border-white/[0.07] p-2.5 max-h-36 overflow-y-auto scroller space-y-2">
                      {voiceTranscripts.map((item) => (
                        <div
                          key={item.id}
                          className={`text-[11.5px] leading-relaxed ${
                            item.speaker === 'user' ? 'text-sky-200' : 'text-emerald-200'
                          }`}
                        >
                          <span className="font-semibold uppercase text-[9.5px] tracking-wider opacity-75 mr-1.5">
                            {item.speaker === 'user' ? 'Vous' : APP_BRAND.name}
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
                        className="flex-1 h-9 rounded-xl bg-white hover:bg-slate-100 text-slate-950 font-semibold text-xs inline-flex items-center justify-center gap-2 transition-colors"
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
                          className={`flex-1 h-9 rounded-xl font-semibold text-xs inline-flex items-center justify-center gap-1.5 border transition-colors ${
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
                          onClick={() => {
                            stopVoiceSession();
                            setVoiceOpen(false);
                          }}
                          aria-label="Terminer la session vocale"
                          className="h-9 px-3.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-400/40 font-semibold text-xs inline-flex items-center justify-center gap-1.5 transition-colors"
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
                <div className="flex items-center justify-between gap-2 text-xs text-sky-300 px-2 py-1">
                  <span className="inline-flex items-center gap-2">
                    <MorphIcon icon={Loader2} size={13} className="animate-spin" reducedMotion="user" />
                    <span>{subMode === 'agent' ? 'Analyse en cours...' : 'Génération en cours...'}</span>
                  </span>
                  <button
                    type="button"
                    onClick={handleCancelRequest}
                    className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/[0.06] hover:bg-white/[0.14] px-2.5 py-0.5 text-[11px] font-medium text-slate-200 transition-colors"
                  >
                    <MorphIcon icon={X} size={11} reducedMotion="user" />
                    <span>Annuler</span>
                  </button>
                </div>
              )}
            </div>

            {chatError && (
              <p role="alert" className="text-[11px] text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2">
                {chatError}
              </p>
            )}

            {/* Chat Input Composer pinned cleanly at bottom */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSendMessage();
              }}
              className="flex items-center gap-2 shrink-0"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  subMode === 'agent'
                    ? t('assistant.placeholderAgent')
                    : t('assistant.placeholderChat')
                }
                aria-label="Message pour l'assistant"
                disabled={sending}
                className="flex-1 h-10 px-3.5 rounded-full bg-[#050811]/90 border border-white/12 focus:border-sky-400/50 focus:outline-none text-xs text-white placeholder-slate-400"
              />
              {input.trim() ? (
                <button
                  type="submit"
                  disabled={sending}
                  aria-label="Envoyer le message"
                  className="h-10 w-10 rounded-full bg-sky-400 hover:bg-sky-300 text-slate-950 flex items-center justify-center shrink-0 transition-colors disabled:opacity-40"
                >
                  <MorphIcon icon={Send} size={15} strokeWidth={2.2} reducedMotion="user" />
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
                  className={`h-10 w-10 rounded-full flex items-center justify-center shrink-0 shadow-md phi-transition ${
                    voiceStatus === 'live' || voiceStatus === 'connecting'
                      ? 'bg-emerald-400 text-slate-950 ring-2 ring-emerald-400/40 animate-pulse'
                      : 'bg-white hover:bg-slate-100 text-slate-950 active:scale-95'
                  }`}
                >
                  <VoiceLiveIcon size={21} />
                </button>
              )}
            </form>
          </>
        )}
      </section>
    );
  }
);
