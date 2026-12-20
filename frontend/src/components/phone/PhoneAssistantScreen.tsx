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
  ExternalLink,
  Trash2,
  Loader2,
  MessageSquare,
  RotateCcw,
  Bot,
  Terminal,
  Check,
  AlertTriangle,
  X,
  History,
  LogIn,
} from 'lucide';
import {
  AgentUiAction,
  AnalysisResponse,
  AssistantMode,
  ChatMessageItem,
  ChatSessionDoc,
} from '../../types';
import { sendAssistantChat, sendOrbisAgentChat } from '../../services/api';
import { formatAgentActionLabel, formatAgentToolLabel } from '../../utils/agentActions';
import { useFirebaseAuth } from '../../contexts/FirebaseAuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { persistChatTurn } from '../../services/firebase';
import { GemmaBriefView } from '../GemmaBriefView';
import { ChatMarkdown } from '../ChatMarkdown';
import { normalizeUnavailableLabel } from '../../utils/mobileFormatting';
import { APP_BRAND } from '../../config/brand';
import { checkLiveWsCapability, resolveLiveWebSocketUrl } from '../../utils/liveWsUrl';

interface Props {
  analysis: AnalysisResponse | null;
  selectedCoords: { lat: number; lon: number; name?: string } | null;
  mapCenter: { lat: number; lon: number };
  activeSpectralIndex: string;
  onReanalyzeBrief: () => void;
  briefLoading: boolean;
  analysisError?: string | null;
  onRetryAnalysis?: () => void;
  onVoiceFullscreenChange?: (active: boolean) => void;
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
 * Mobile-only Assistant IA:
 * - Chat tab: compact intro + horizontal suggestion chips + generous conversation height + clear composer
 * - Fullscreen Live Voice mode: clean dedicated voice overlay with live state, audio visualizer,
 *   short readable transcript, and large thumb-friendly Muet & Quitter/Raccrocher controls (hides bottom nav)
 * - Brief tab: structured mobile Brief view with distinct 1, 2, 3 sections & top KPI strip
 */
export const PhoneAssistantScreen: React.FC<Props> = React.memo(
  ({
    analysis,
    selectedCoords,
    mapCenter,
    activeSpectralIndex,
    onReanalyzeBrief,
    briefLoading,
    analysisError = null,
    onRetryAnalysis,
    onVoiceFullscreenChange,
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
    const threadRef = useRef<HTMLDivElement>(null);
    const requestAbortRef = useRef<AbortController | null>(null);

    useEffect(() => {
      return () => {
        requestAbortRef.current?.abort();
      };
    }, []);

    // Live Voice state
    const [voiceStatus, setVoiceStatus] = useState<'idle' | 'connecting' | 'live' | 'error'>('idle');
    const [voiceError, setVoiceError] = useState<string | null>(null);
    const [micMuted, setMicMuted] = useState(false);
    const [modelSpeaking, setModelSpeaking] = useState(false);
    const [audioLevel, setAudioLevel] = useState(0);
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

    // Notify PhoneShell to hide bottom nav ONLY when fullscreen Live Voice is active
    useEffect(() => {
      onVoiceFullscreenChange?.(voiceOpen);
      return () => {
        onVoiceFullscreenChange?.(false);
      };
    }, [voiceOpen, onVoiceFullscreenChange]);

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
        soilTexture:
          es?.soilgrids.status === 'live' ? es.soilgrids.texture_class ?? undefined : undefined,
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
            }).catch(() => {});
          }
        } catch (err: any) {
          if (controller.signal.aborted || err?.name === 'AbortError') return;
          setChatError(normalizeUnavailableLabel(err?.message) || 'Donnée indisponible');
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
      setAudioLevel(0);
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
        setVoiceError('Microphone non disponible sur ce navigateur.');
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
              if (micMutedRef.current || ws.readyState !== WebSocket.OPEN) {
                setAudioLevel(0);
                return;
              }
              const channelData = ev.inputBuffer.getChannelData(0);
              let sumSq = 0;
              for (let i = 0; i < channelData.length; i += 16) {
                sumSq += channelData[i] * channelData[i];
              }
              const rms = Math.sqrt(sumSq / Math.max(1, channelData.length / 16));
              setAudioLevel(Math.min(1, rms * 5.5));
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
                ...prev.slice(-10),
                {
                  id: `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                  speaker: payload.speaker === 'user' ? 'user' : 'model',
                  text: payload.text,
                },
              ];
            });
          } else if (payload.type === 'error') {
            voiceHasErrorRef.current = true;
            setVoiceError('Session vocale temporairement indisponible.');
            stopVoiceSession(true);
          } else if (payload.type === 'closed') {
            stopVoiceSession(voiceHasErrorRef.current);
          }
        };

        ws.onerror = () => {
          voiceHasErrorRef.current = true;
          setVoiceError('Connexion audio interrompue.');
          stopVoiceSession(true);
        };

        ws.onclose = () => {
          if (wsRef.current === ws) stopVoiceSession(voiceHasErrorRef.current);
        };
      } catch {
        voiceHasErrorRef.current = true;
        setVoiceError('Accès au microphone refusé ou indisponible.');
        stopVoiceSession(true);
      }
    }, [voiceStatus, locationContext, scheduleAudioPlayback, stopVoiceSession]);

    const handleOpenVoiceFullscreen = () => {
      setVoiceOpen(true);
      void startVoiceSession();
    };

    const handleExitVoiceFullscreen = () => {
      stopVoiceSession();
      setVoiceOpen(false);
    };

    const quickPrompts = useMemo(() => {
      const place = locationContext.placeName || 'cette zone';
      return [
        {
          label: lang === 'en' ? 'Vegetation & geology' : 'Végétation & sols',
          subtitle: lang === 'en' ? 'Land cover, soil & moisture' : 'Couvert végétal, texture et humidité',
          prompt: `Analyse l'état de la végétation, des sols et de l'occupation du terrain autour de ${place}.`,
        },
        {
          label: lang === 'en' ? 'Climate & terrain balance' : 'Bilan terrain & climat',
          subtitle: lang === 'en' ? '7-day rainfall & geological stability' : 'Pluie récente et équilibre eau-sol',
          prompt: `Résume la situation climatique, les précipitations récentes et le bilan terrain de ${place}.`,
        },
        {
          label: 'Risques & biodiversité',
          subtitle: 'Activité naturelle et espèces locales',
          prompt: `Quels sont les principaux enjeux environnementaux, risques naturels et espèces observées près de ${place} ?`,
        },
      ];
    }, [locationContext.placeName]);

    const agentQuickPrompts = useMemo(() => {
      const place = locationContext.placeName || 'Marrakech';
      return [
        {
          label: `Explorer ${place} (3D + NDVI)`,
          subtitle: 'Carte, 3D, indice végétation & bilan',
          prompt: `Déplace la carte vers ${place}, active le mode 3D, applique NDVI et résume les mesures climat et sol.`,
        },
        {
          label: 'Sismicité & pédologie Etna',
          subtitle: 'USGS, SoilGrids et couche satellite',
          prompt: `Localise le volcan Etna, interroge USGS et SoilGrids et affiche un indice adapté sur la carte.`,
        },
        {
          label: 'Audit complet de la zone',
          subtitle: 'État live + analyse sciences de la Terre',
          prompt: `Lis l'état actuel de la carte et exécute un diagnostic complet climat, sol et biodiversité.`,
        },
      ];
    }, [locationContext.placeName]);

    // Dedicated Fullscreen Mobile Live Voice Mode (hides bottom nav & eliminates form clutter)
    if (voiceOpen) {
      const liveStateLabel =
        voiceStatus === 'connecting'
          ? 'Analyse...'
          : voiceStatus === 'live'
          ? modelSpeaking
            ? 'Réponse...'
            : micMuted
            ? 'Micro coupé'
            : 'Écoute...'
          : voiceStatus === 'error'
          ? 'Micro indisponible'
          : 'Prêt';

      const liveSubLabel =
        voiceStatus === 'connecting'
          ? 'Connexion audio temps réel en cours'
          : voiceStatus === 'live'
          ? modelSpeaking
            ? `L’assistant ${APP_BRAND.name} répond`
            : micMuted
            ? 'Appuyez sur Muet pour réactiver la voix'
            : 'Parlez naturellement sur la zone analysée'
          : voiceError || 'Appuyez sur Relancer pour démarrer la voix en direct';

      const barMultipliers = [0.35, 0.65, 1.0, 0.78, 0.48, 0.88, 0.52];
      const activeEnergy =
        voiceStatus === 'live'
          ? modelSpeaking
            ? 0.72
            : micMuted
            ? 0.08
            : Math.max(0.24, audioLevel)
          : voiceStatus === 'connecting'
          ? 0.42
          : 0.1;

      const recentTranscripts = voiceTranscripts.slice(-4);

      return (
        <section
          aria-label="Mode Live Vocal plein écran"
          data-testid="phone-live-voice-fullscreen"
          className="fixed inset-0 z-[70] bg-gradient-to-b from-[#071124] via-[#050811] to-[#04070e] flex flex-col justify-between px-5 pt-[calc(18px+env(safe-area-inset-top))] pb-[calc(24px+env(safe-area-inset-bottom))] overflow-hidden"
        >
          {/* Minimal Top Context Strip */}
          <div className="flex items-center justify-between gap-2 shrink-0">
            <div className="min-w-0">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-sky-400 block">
                Mode Live Vocal
              </span>
              <p className="text-xs text-slate-300 truncate mt-0.5">
                {locationContext.placeName || APP_BRAND.voiceFallbackLabel}
              </p>
            </div>
            <span
              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border shrink-0 ${
                voiceStatus === 'live'
                  ? modelSpeaking
                    ? 'bg-sky-500/20 text-sky-200 border-sky-400/40'
                    : 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
                  : voiceStatus === 'connecting'
                  ? 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                  : 'bg-white/[0.06] text-slate-300 border-white/15'
              }`}
            >
              {liveStateLabel}
            </span>
          </div>

          {/* Center Audio Visualizer + Live State + Short Readable Transcript */}
          <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-6 py-4">
            <div
              className="w-40 h-40 rounded-full bg-white/[0.04] border border-white/15 shadow-[0_0_60px_rgba(56,189,248,0.16)] flex items-center justify-center"
              aria-hidden="true"
            >
              <div className="flex items-center justify-center gap-1.5 h-16">
                {barMultipliers.map((mult, idx) => {
                  const barPct = Math.max(16, Math.min(100, Math.round(activeEnergy * mult * 100)));
                  return (
                    <span
                      key={idx}
                      style={{ height: `${barPct}%` }}
                      className={`w-2 rounded-full transition-[height,background-color] duration-150 ${
                        voiceStatus === 'live'
                          ? modelSpeaking
                            ? 'bg-sky-400'
                            : micMuted
                            ? 'bg-slate-600'
                            : 'bg-emerald-400'
                          : voiceStatus === 'connecting'
                          ? 'bg-amber-300'
                          : 'bg-slate-600'
                      }`}
                    />
                  );
                })}
              </div>
            </div>

            <div className="text-center space-y-1 max-w-[300px]">
              <h2 className="text-2xl font-bold text-white tracking-tight">{liveStateLabel}</h2>
              <p className="text-xs text-slate-300 leading-relaxed">{liveSubLabel}</p>
            </div>

            {/* Short Readable Transcript Container */}
            <div className="w-full max-w-sm rounded-2xl bg-white/[0.04] border border-white/[0.09] px-4 py-3 min-h-[96px] max-h-[168px] overflow-y-auto mobile-scroller">
              {recentTranscripts.length > 0 ? (
                <div className="space-y-2">
                  {recentTranscripts.map((item) => (
                    <p
                      key={item.id}
                      className={`text-[12.5px] leading-relaxed ${
                        item.speaker === 'user' ? 'text-sky-200' : 'text-emerald-200'
                      }`}
                    >
                      <span className="text-[10px] font-mono uppercase tracking-wider opacity-70 mr-1.5">
                        {item.speaker === 'user' ? 'Vous' : 'IA'}
                      </span>
                      {item.text}
                    </p>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-400 text-center py-4">
                  La transcription en direct s&apos;affichera ici.
                </p>
              )}
            </div>
          </div>

          {/* Large Thumb-Friendly Controls: Muet & Quitter / Raccrocher */}
          <div className="shrink-0 space-y-2.5 max-w-sm w-full mx-auto">
            {voiceStatus === 'error' && (
              <button
                type="button"
                onClick={() => void startVoiceSession()}
                className="w-full min-h-[48px] rounded-2xl bg-sky-500 text-slate-950 font-semibold text-sm inline-flex items-center justify-center gap-2"
              >
                <MorphIcon icon={RotateCcw} size={16} reducedMotion="user" />
                <span>Relancer la connexion vocale</span>
              </button>
            )}

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setMicMuted((m) => !m)}
                disabled={voiceStatus === 'error'}
                aria-pressed={micMuted}
                aria-label={micMuted ? 'Activer le microphone' : 'Couper le microphone'}
                className={`min-h-[56px] rounded-2xl border font-semibold text-sm inline-flex items-center justify-center gap-2 phi-transition disabled:opacity-40 ${
                  micMuted
                    ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                    : 'bg-white/[0.08] border-white/15 text-white active:bg-white/15'
                }`}
              >
                <MorphIcon icon={micMuted ? MicOff : Mic} size={19} reducedMotion="user" />
                <span>{micMuted ? 'Activer' : 'Muet'}</span>
              </button>

              <button
                type="button"
                onClick={handleExitVoiceFullscreen}
                data-testid="phone-voice-hangup-btn"
                aria-label="Quitter et raccrocher le mode Live Vocal"
                className="min-h-[56px] rounded-2xl bg-rose-500 active:bg-rose-400 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 shadow-lg shadow-rose-950/50"
              >
                <MorphIcon icon={PhoneOff} size={19} reducedMotion="user" />
                <span>Raccrocher</span>
              </button>
            </div>
          </div>
        </section>
      );
    }

    return (
      <section
        aria-label="Assistant IA Mobile"
        className="h-full flex flex-col min-h-0 overflow-hidden bg-[#050811]"
      >
        {/* Compact 4-Tab Segmented Control (Chat | Agent | Brief | Historique) + Direct Clear Button */}
        <div className="px-3 pt-2 pb-2 border-b border-white/[0.07] shrink-0 flex items-center gap-1.5">
          <div
            role="tablist"
            aria-label="Modes de l'Assistant Mobile"
            className="orbis-section !rounded-xl flex-1 grid grid-cols-[minmax(0,0.88fr)_minmax(0,0.92fr)_minmax(0,0.88fr)_minmax(0,1.32fr)] gap-0.5 p-1"
          >
            <button
              type="button"
              role="tab"
              onClick={() => setSubMode('chat')}
              aria-selected={subMode === 'chat'}
              className={`min-h-[36px] rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 px-1 min-w-0 whitespace-nowrap phi-transition ${
                subMode === 'chat'
                  ? 'bg-white/[0.1] text-sky-300'
                  : 'text-slate-400 active:text-slate-200'
              }`}
            >
              <span className="hidden sm:inline-flex shrink-0">
                <MorphIcon icon={MessageSquare} size={12} reducedMotion="user" />
              </span>
              <span>{t('assistant.chat')}</span>
            </button>
            <button
              type="button"
              role="tab"
              onClick={() => setSubMode('agent')}
              aria-selected={subMode === 'agent'}
              data-testid="phone-assistant-agent-tab"
              className={`min-h-[36px] rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 px-1 min-w-0 whitespace-nowrap phi-transition ${
                subMode === 'agent'
                  ? 'bg-white/[0.1] text-violet-300'
                  : 'text-slate-400 active:text-slate-200'
              }`}
            >
              <span className="hidden sm:inline-flex shrink-0">
                <MorphIcon icon={Bot} size={12} reducedMotion="user" />
              </span>
              <span>{t('assistant.agent')}</span>
            </button>
            <button
              type="button"
              role="tab"
              onClick={() => setSubMode('brief')}
              aria-selected={subMode === 'brief'}
              className={`min-h-[36px] rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 px-1 min-w-0 whitespace-nowrap phi-transition ${
                subMode === 'brief'
                  ? 'bg-white/[0.1] text-emerald-300'
                  : 'text-slate-400 active:text-slate-200'
              }`}
            >
              <span className="hidden sm:inline-flex shrink-0">
                <MorphIcon icon={Sparkles} size={12} reducedMotion="user" />
              </span>
              <span>{t('assistant.brief')}</span>
            </button>
            <button
              type="button"
              role="tab"
              onClick={() => setSubMode('history')}
              aria-selected={subMode === 'history'}
              data-testid="phone-assistant-history-tab"
              className={`min-h-[36px] rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 px-1 min-w-0 whitespace-nowrap phi-transition ${
                subMode === 'history'
                  ? 'bg-white/[0.1] text-amber-300'
                  : 'text-slate-400 active:text-slate-200'
              }`}
            >
              <span className="hidden sm:inline-flex shrink-0">
                <MorphIcon icon={History} size={12} reducedMotion="user" />
              </span>
              <span>{t('assistant.history')}</span>
            </button>
          </div>

          {(subMode === 'chat' || subMode === 'agent') && (
            <button
              type="button"
              onClick={handleClearChat}
              disabled={messages.length === 0 && !chatError}
              aria-label={t('assistant.clearChat')}
              title={t('assistant.newThread')}
              className="orbis-section !rounded-xl min-w-[40px] min-h-[40px] text-slate-300 active:text-rose-300 flex items-center justify-center shrink-0 disabled:opacity-35"
            >
              <MorphIcon icon={Trash2} size={14} reducedMotion="user" />
            </button>
          )}
        </div>

        {/* BODY — MAXIMUM VERTICAL SPACE FOR MESSAGES, BRIEF, OR FIRESTORE HISTORY */}
        {subMode === 'brief' ? (
          <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden mobile-scroller px-3 py-3">
            <GemmaBriefView
              data={analysis}
              onReanalyze={onReanalyzeBrief}
              isLoading={briefLoading}
              analysisError={analysisError}
              onRetryAnalysis={onRetryAnalysis}
              isPhone
            />
          </div>
        ) : subMode === 'history' ? (
          <div
            data-testid="assistant-history-panel"
            className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden mobile-scroller px-3 py-3 space-y-3"
          >
            <div className="orbis-section p-3.5 space-y-1">
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-200 flex items-center gap-1.5">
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
                  className="min-h-[44px] px-4 rounded-xl bg-sky-400 text-slate-950 font-semibold text-xs inline-flex items-center justify-center gap-2"
                >
                  <MorphIcon icon={LogIn} size={14} reducedMotion="user" />
                  <span>{t('action.signIn')}</span>
                </button>
              </div>
            ) : (
              <>
                <div className="orbis-section overflow-hidden">
                  <div className="px-3.5 py-2.5 border-b border-white/[0.07] flex items-center justify-between">
                    <h3 className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-sky-400">
                      {t('assistant.savedChats')}
                    </h3>
                    <span className="font-mono text-[10.5px] text-slate-400 tabular-nums">
                      {chatSessions.length}
                    </span>
                  </div>
                  {chatSessions.length === 0 ? (
                    <p className="text-xs text-slate-400 px-3.5 py-3">
                      {t('assistant.noChats')}
                    </p>
                  ) : (
                    <div className="divide-y divide-white/[0.07]">
                      {chatSessions.map((session) => (
                        <div
                          key={session.id}
                          className="px-3.5 py-2.5 flex items-center gap-2"
                        >
                          <button
                            type="button"
                            onClick={() => void handleResumeSession(session)}
                            disabled={loadingSessionId === session.id}
                            className="flex-1 min-w-0 text-left space-y-0.5 py-0.5"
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
                              className="min-w-[38px] min-h-[38px] rounded-lg active:bg-rose-500/15 text-slate-400 active:text-rose-300 flex items-center justify-center shrink-0"
                            >
                              <MorphIcon icon={Trash2} size={13} reducedMotion="user" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="orbis-section overflow-hidden">
                  <div className="px-3.5 py-2.5 border-b border-white/[0.07] flex items-center justify-between">
                    <h3 className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-emerald-400">
                      {t('assistant.savedZones')}
                    </h3>
                    <span className="font-mono text-[10.5px] text-slate-400 tabular-nums">
                      {savedAnalyses.length}
                    </span>
                  </div>
                  {savedAnalyses.length === 0 ? (
                    <p className="text-xs text-slate-400 px-3.5 py-3">
                      {t('assistant.noZones')}
                    </p>
                  ) : (
                    <div className="divide-y divide-white/[0.07]">
                      {savedAnalyses.map((zone) => (
                        <button
                          key={zone.id}
                          type="button"
                          onClick={() =>
                            onSelectSavedZone?.(zone.latitude, zone.longitude, zone.placeName)
                          }
                          className="w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2 active:bg-emerald-400/10"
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
            <div
              ref={threadRef}
              className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden mobile-scroller px-3 py-3 space-y-3"
              aria-live="polite"
            >
              {messages.length === 0 ? (
                <div className="min-h-full flex flex-col justify-center gap-5 py-2">
                  {/* Unboxed Scientific Welcome Header */}
                  <div className="text-center space-y-1.5 px-2">
                    <div className="flex items-center justify-center">
                      <MorphIcon
                        icon={subMode === 'agent' ? Bot : Sparkles}
                        size={20}
                        strokeWidth={1.8}
                        className={subMode === 'agent' ? 'text-violet-300' : 'text-sky-300'}
                        reducedMotion="user"
                      />
                    </div>
                    <h2 className="text-[15px] font-bold text-white tracking-tight">
                      {subMode === 'agent' ? `Agent ${APP_BRAND.name}` : `Copilote ${APP_BRAND.name}`}
                    </h2>
                    <p className="text-xs text-slate-400 leading-relaxed max-w-[290px] mx-auto">
                      {subMode === 'agent'
                        ? `Pilotez la carte, les couches Sentinel-2 et les diagnostics terrain${
                            locationContext.placeName ? ` de ${locationContext.placeName}` : ''
                          }.`
                        : `Interrogez les données satellitaires et terrain${
                            locationContext.placeName ? ` de ${locationContext.placeName}` : ''
                          } par écrit ou à la voix.`}
                    </p>
                  </div>

                  {/* Unified Hairline Starter Prompts List */}
                  <div
                    className="orbis-section overflow-hidden divide-y divide-white/[0.07]"
                    data-testid="mobile-chat-suggestions"
                  >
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
                        className="w-full min-h-[52px] text-left px-3.5 py-2.5 active:bg-white/[0.06] phi-transition"
                      >
                        <span
                          className={`text-[12.5px] font-semibold block ${
                            subMode === 'agent' ? 'text-violet-200' : 'text-sky-200'
                          }`}
                        >
                          {qp.label}
                        </span>
                        <span className="text-[11px] text-slate-400 block mt-0.5">
                          {qp.subtitle}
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
                      <div className="max-w-[92%] w-full rounded-xl bg-white/[0.03] border border-white/[0.07] px-2.5 py-1.5 space-y-1">
                        {msg.steps.map((step) => (
                          <div
                            key={step.id}
                            className="flex items-center gap-1.5 text-[11px] text-slate-300"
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
                          </div>
                        ))}
                      </div>
                    )}

                    <div
                      className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed break-words ${
                        msg.role === 'user'
                          ? 'bg-sky-500/14 border border-sky-400/30 text-sky-50 whitespace-pre-wrap'
                          : 'orbis-section text-slate-100'
                      }`}
                    >
                      {msg.role === 'model' ? <ChatMarkdown content={msg.text} /> : msg.text}
                    </div>

                    {msg.actions && msg.actions.length > 0 && (
                      <div className="max-w-[92%] flex flex-wrap gap-x-3 gap-y-1 px-0.5">
                        {msg.actions.map((act) => (
                          <span
                            key={act.id}
                            className="inline-flex items-center gap-1 text-[11px] font-mono text-emerald-300/90"
                          >
                            <MorphIcon icon={Check} size={10} reducedMotion="user" />
                            <span>{formatAgentActionLabel(act)}</span>
                          </span>
                        ))}
                      </div>
                    )}

                    {msg.sources && msg.sources.length > 0 && (
                      <div className="max-w-[92%] w-full orbis-section overflow-hidden">
                        <div className="px-3 py-1.5 border-b border-white/[0.07]">
                          <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-slate-400">
                            Sources vérifiées ({msg.sources.length})
                          </span>
                        </div>
                        <div className="divide-y divide-white/[0.07]">
                          {msg.sources.map((src) => (
                            <a
                              key={src.uri}
                              href={src.uri}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-3 py-2 flex items-start gap-2 active:bg-white/[0.05]"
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
                      </div>
                    )}
                  </div>
                ))
              )}

              {sending && (
                <div className="flex items-center justify-between gap-2 text-xs text-sky-300 px-1 py-1">
                  <span className="inline-flex items-center gap-2">
                    <MorphIcon icon={Loader2} size={14} className="animate-spin" reducedMotion="user" />
                    <span>Analyse en cours...</span>
                  </span>
                  <button
                    type="button"
                    onClick={handleCancelRequest}
                    className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/[0.06] active:bg-white/[0.14] px-2.5 py-1 text-[11px] font-medium text-slate-200"
                  >
                    <MorphIcon icon={X} size={11} reducedMotion="user" />
                    <span>Annuler</span>
                  </button>
                </div>
              )}

              {chatError && (
                <div
                  role="alert"
                  className="text-xs text-rose-200 bg-rose-500/15 border border-rose-500/40 rounded-xl px-3 py-2"
                >
                  {chatError}
                </div>
              )}
            </div>

            {/* Clear Input Bar: Direct Live Voice Button + Text Input + Always-Visible Send Button */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSendMessage();
              }}
              className="shrink-0 px-3 py-2 bg-[#070b15] border-t border-white/[0.08] flex items-center gap-2"
            >
              <button
                type="button"
                onClick={handleOpenVoiceFullscreen}
                aria-label="Démarrer le mode Live Vocal"
                data-testid="phone-launch-voice-btn"
                className="min-w-[44px] min-h-[44px] rounded-full bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 active:bg-emerald-500/25 flex items-center justify-center shrink-0"
              >
                <MorphIcon icon={Mic} size={18} reducedMotion="user" />
              </button>

              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  subMode === 'agent'
                    ? t('assistant.placeholderAgent')
                    : t('assistant.placeholderChat')
                }
                aria-label="Message pour l'assistant IA"
                disabled={sending}
                className="flex-1 min-h-[44px] px-3.5 rounded-full bg-white/[0.05] border border-white/15 focus:border-sky-400/50 focus:outline-none text-[13px] text-white placeholder-slate-400 min-w-0"
              />

              <button
                type="submit"
                disabled={sending || !input.trim()}
                aria-label="Envoyer le message"
                className="min-w-[44px] min-h-[44px] rounded-full bg-sky-400 active:bg-sky-300 text-slate-950 flex items-center justify-center shrink-0 phi-transition disabled:opacity-40"
              >
                <MorphIcon icon={Send} size={17} strokeWidth={2.2} reducedMotion="user" />
              </button>
            </form>
          </>
        )}
      </section>
    );
  }
);
