import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Languages, Loader2, Mic, MicOff, PhoneOff, Volume2 } from 'lucide-react';
import { checkLiveWsCapability, resolveLiveWebSocketUrl } from '../utils/liveWsUrl';

interface TranscriptTurn {
  id: string;
  speaker: 'input' | 'output';
  text: string;
}

const TARGET_LANGUAGES = [
  { code: 'en', label: 'Anglais (EN)' },
  { code: 'fr', label: 'Français (FR)' },
  { code: 'ar', label: 'Arabe (AR)' },
  { code: 'es', label: 'Espagnol (ES)' },
  { code: 'de', label: 'Allemand (DE)' },
  { code: 'it', label: 'Italien (IT)' },
  { code: 'pt', label: 'Portugais (PT)' },
  { code: 'zh', label: 'Chinois (ZH)' },
  { code: 'ja', label: 'Japonais (JA)' },
];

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
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const samples = Math.floor(bytes.length / 2);
  const floats = new Float32Array(new ArrayBuffer(samples * 4));
  for (let i = 0; i < samples; i++) {
    floats[i] = view.getInt16(i * 2, true) / 32768;
  }
  return floats;
}

export const LiveTranslatePanel: React.FC = React.memo(() => {
  const [targetLang, setTargetLang] = useState('en');
  const [status, setStatus] = useState<'idle' | 'connecting' | 'live' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [micMuted, setMicMuted] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [turns, setTurns] = useState<TranscriptTurn[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const captureCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const playbackCtxRef = useRef<AudioContext | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const micMutedRef = useRef(false);
  const hasErrorRef = useRef(false);

  micMutedRef.current = micMuted;

  const stopSession = useCallback((preserveError = false) => {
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
      const cur = wsRef.current;
      wsRef.current = null;
      try {
        if (cur.readyState === WebSocket.OPEN) {
          cur.send(JSON.stringify({ type: 'stop' }));
        }
        cur.close();
      } catch {
        // ignore
      }
    }
    setSpeaking(false);
    setStatus(preserveError || hasErrorRef.current ? 'error' : 'idle');
  }, []);

  useEffect(() => () => stopSession(), [stopSession]);

  const schedulePlayback = useCallback((base64Pcm: string) => {
    if (!playbackCtxRef.current) {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      playbackCtxRef.current = new AudioCtx({ sampleRate: 24000 });
      nextStartTimeRef.current = playbackCtxRef.current.currentTime;
    }
    const ctx = playbackCtxRef.current;
    if (ctx.state === 'suspended') void ctx.resume();

    const floats = base64Pcm24kToFloat32(base64Pcm);
    if (floats.length === 0) return;

    const buffer = ctx.createBuffer(1, floats.length, 24000);
    buffer.copyToChannel(floats, 0);

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);

    const startAt = Math.max(ctx.currentTime + 0.01, nextStartTimeRef.current);
    src.start(startAt);
    nextStartTimeRef.current = startAt + buffer.duration;
    setSpeaking(true);

    activeSourcesRef.current.push(src);
    src.onended = () => {
      activeSourcesRef.current = activeSourcesRef.current.filter((s) => s !== src);
      if (activeSourcesRef.current.length === 0) setSpeaking(false);
    };
  }, []);

  const startTranslation = useCallback(async () => {
    if (status === 'connecting' || status === 'live') return;
    hasErrorRef.current = false;
    setError(null);
    setStatus('connecting');

    if (!navigator.mediaDevices?.getUserMedia) {
      hasErrorRef.current = true;
      setError('Microphone non disponible sur ce navigateur.');
      setStatus('error');
      return;
    }

    const wsCap = await checkLiveWsCapability();
    if (!wsCap.supported) {
      hasErrorRef.current = true;
      setError(wsCap.reason || 'Traduction vocale WebSocket indisponible sur cet hébergement.');
      setStatus('error');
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

      const ws = new WebSocket(resolveLiveWebSocketUrl('/live-translate'));
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: 'start',
            targetLanguageCode: targetLang,
            echoTargetLanguage: false,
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
          setStatus('live');
          const activeCap = captureCtxRef.current ?? new AudioCtx({ sampleRate: 16000 });
          captureCtxRef.current = activeCap;
          if (activeCap.state === 'suspended') void activeCap.resume();
          const source = activeCap.createMediaStreamSource(stream);
          const processor = activeCap.createScriptProcessor(4096, 1, 1);
          processorRef.current = processor;
          processor.onaudioprocess = (ev) => {
            if (micMutedRef.current || ws.readyState !== WebSocket.OPEN) return;
            const b64 = float32ToPcm16Base64(ev.inputBuffer.getChannelData(0), activeCap.sampleRate);
            ws.send(JSON.stringify({ type: 'audio', data: b64 }));
          };
          source.connect(processor);
          processor.connect(activeCap.destination);
        } else if (payload.type === 'audio' && payload.data) {
          schedulePlayback(payload.data);
        } else if (payload.type === 'transcript' && payload.text) {
          const spk = payload.speaker === 'user' ? 'input' : 'output';
          setTurns((prev) => {
            const last = prev[prev.length - 1];
            if (last && last.speaker === spk) {
              return [...prev.slice(0, -1), { ...last, text: `${last.text}${payload.text}` }];
            }
            return [
              ...prev.slice(-20),
              {
                id: `tr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                speaker: spk,
                text: payload.text,
              },
            ];
          });
        } else if (payload.type === 'error') {
          hasErrorRef.current = true;
          setError(payload.message || 'Erreur de traduction vocale.');
          stopSession(true);
        } else if (payload.type === 'closed') {
          stopSession(hasErrorRef.current);
        }
      };

      ws.onerror = () => {
        hasErrorRef.current = true;
        setError('Connexion WebSocket /live-translate interrompue.');
        stopSession(true);
      };
      ws.onclose = () => {
        if (wsRef.current === ws) stopSession(hasErrorRef.current);
      };
    } catch (err: any) {
      hasErrorRef.current = true;
      setError(err?.message || "Impossible d'accéder au microphone.");
      stopSession(true);
    }
  }, [status, targetLang, schedulePlayback, stopSession]);

  return (
    <div className="space-y-3 overflow-y-auto scroller">
      <div className="spatial-card rounded-2xl p-3 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Languages size={15} className="text-sky-400 shrink-0" />
            <h3 className="text-xs font-bold text-white">Interprète Vocal Temps Réel</h3>
          </div>
          <span className="text-[10px] font-mono text-emerald-300">Live Translate</span>
        </div>

        <p className="text-[11px] text-slate-400 leading-relaxed">
          Parlez dans votre langue : Gemini traduit instantanément votre voix en audio 24 kHz vers la langue cible sélectionnée.
        </p>

        <div className="space-y-1">
          <label className="text-[10px] font-mono text-slate-400 block">Langue de sortie</label>
          <select
            value={targetLang}
            disabled={status === 'live' || status === 'connecting'}
            onChange={(e) => setTargetLang(e.target.value)}
            aria-label="Choisir la langue cible"
            className="w-full h-9 px-3 rounded-xl bg-[#050811] border border-white/10 text-xs text-white focus:border-sky-400/60 focus:outline-none disabled:opacity-50"
          >
            {TARGET_LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
        </div>

        {error && (
          <p role="alert" className="text-xs text-rose-200 bg-rose-500/15 border border-rose-500/30 rounded-xl px-3 py-2">
            {error}
          </p>
        )}

        <div className="flex items-center gap-2">
          {status === 'idle' || status === 'error' ? (
            <button
              type="button"
              onClick={() => void startTranslation()}
              className="flex-1 h-10 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-xs inline-flex items-center justify-center gap-2"
            >
              <Mic size={14} />
              <span>Démarrer la traduction vocale</span>
            </button>
          ) : status === 'connecting' ? (
            <button
              type="button"
              disabled
              className="flex-1 h-10 rounded-xl bg-white/10 text-sky-200 font-semibold text-xs inline-flex items-center justify-center gap-2"
            >
              <Loader2 size={14} className="animate-spin" />
              <span>Connexion...</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setMicMuted((m) => !m)}
                className={`flex-1 h-10 rounded-xl font-semibold text-xs inline-flex items-center justify-center gap-1.5 border ${
                  micMuted
                    ? 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                    : 'bg-emerald-400/20 text-emerald-200 border-emerald-400/40'
                }`}
              >
                {micMuted ? <MicOff size={14} /> : speaking ? <Volume2 size={14} /> : <Mic size={14} />}
                <span>
                  {micMuted ? 'Micro coupé' : speaking ? 'Audio traduit...' : 'Écoute active'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => stopSession()}
                className="h-10 px-3.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-400/40 font-semibold text-xs inline-flex items-center gap-1.5"
              >
                <PhoneOff size={14} />
                <span>Arrêter</span>
              </button>
            </>
          )}
        </div>
      </div>

      {turns.length > 0 && (
        <div className="spatial-card rounded-2xl p-3 space-y-2 max-h-60 overflow-y-auto scroller">
          <h4 className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">
            Transcription bilingue en direct
          </h4>
          {turns.map((t) => (
            <div
              key={t.id}
              className={`text-xs leading-relaxed p-2 rounded-xl border ${
                t.speaker === 'input'
                  ? 'bg-white/[0.04] border-white/[0.08] text-slate-200'
                  : 'bg-sky-500/10 border-sky-400/30 text-sky-100'
              }`}
            >
              <span className="text-[9.5px] font-mono uppercase text-slate-400 block mb-0.5">
                {t.speaker === 'input' ? 'Source' : `Traduction (${targetLang.toUpperCase()})`}
              </span>
              {t.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
});
