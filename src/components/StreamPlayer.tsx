import React, { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  ChevronDown,
  ChevronUp,
  Coins,
  Loader2,
  MessageSquare,
  Pause,
  Play,
  Radio,
  Send,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { fetchStreamComments } from '../services/accessApi';
import type { LiveComment, StreamItem } from '../shared/types';

export type PlayerPlaybackState = 'playing' | 'paused' | 'loading' | 'unavailable';

interface StreamPlayerProps {
  stream: StreamItem;
  isActive: boolean;
  isPreloading?: boolean;
  isLocked: boolean;
  canGoPrev: boolean;
  canGoNext: boolean;
  onNavigate: (direction: 'prev' | 'next') => void;
  onPlaybackStateChange: (state: PlayerPlaybackState) => void;
  onOpenSubscribe: () => void;
}

export const StreamPlayer: React.FC<StreamPlayerProps> = ({
  stream,
  isActive,
  isPreloading = false,
  isLocked,
  canGoPrev,
  canGoNext,
  onNavigate,
  onPlaybackStateChange,
  onOpenSubscribe,
}) => {
  const [userPaused, setUserPaused] = useState(false);
  const [muted, setMuted] = useState(true);
  const [hasFirstFrame, setHasFirstFrame] = useState(false);
  const [isBuffering, setIsBuffering] = useState(true);
  const [isReconnecting, setIsReconnecting] = useState(false);
  const [imageStage, setImageStage] = useState<'live' | 'fallback' | 'broken'>('live');
  const [retrySeed, setRetrySeed] = useState(0);
  const [comments, setComments] = useState<LiveComment[]>([]);
  const [showComments, setShowComments] = useState(true);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const usedFallbackHlsRef = useRef(false);
  const reconnectTimerRef = useRef<number | null>(null);
  const startupWatchdogRef = useRef<number | null>(null);

  const isActiveRef = useRef(isActive);
  const userPausedRef = useRef(userPaused);
  const mutedRef = useRef(muted);
  const hasFirstFrameRef = useRef(hasFirstFrame);

  isActiveRef.current = isActive;
  userPausedRef.current = userPaused;
  mutedRef.current = muted;
  hasFirstFrameRef.current = hasFirstFrame;

  // Reset per-stream transient state only when stream changes or locked
  useEffect(() => {
    usedFallbackHlsRef.current = false;
    setUserPaused(false);
    setHasFirstFrame(false);
    setIsBuffering(true);
    setIsReconnecting(false);
    setImageStage('live');
    setComments([]);
  }, [stream.id]);

  // Reset UI overlay when locked or deactivated
  useEffect(() => {
    if (isLocked) {
      setIsBuffering(false);
      setIsReconnecting(false);
      setHasFirstFrame(false);
    } else if (!isActive) {
      setUserPaused(false);
    }
  }, [isActive, isLocked]);

  // Fetch and poll real live room comments ONLY for the active slide
  useEffect(() => {
    if (!isActive || isLocked || !stream.modelId) {
      return;
    }

    const modelId = stream.modelId;
    let cancelled = false;

    const loadComments = async () => {
      if (cancelled || document.hidden) return;
      try {
        const list = await fetchStreamComments(modelId);
        if (!cancelled) {
          setComments(list);
        }
      } catch {
        // Keep previously loaded comments if a single poll times out
      }
    };

    void loadComments();

    const pollTimer = window.setInterval(() => {
      if (!userPausedRef.current && !document.hidden) {
        void loadComments();
      }
    }, 4500);

    return () => {
      cancelled = true;
      window.clearInterval(pollTimer);
    };
  }, [isActive, isLocked, stream.modelId]);

  const shouldAttachHls = (isActive || isPreloading) && !isLocked;

  // Attach fast-start HLS live video stream (reused seamlessly from preloading -> active)
  useEffect(() => {
    const video = videoRef.current;

    const cleanupMedia = () => {
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (startupWatchdogRef.current !== null) {
        window.clearTimeout(startupWatchdogRef.current);
        startupWatchdogRef.current = null;
      }
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      if (video) {
        video.pause();
        video.removeAttribute('src');
        video.load();
      }
    };

    if (!shouldAttachHls) {
      cleanupMedia();
      return;
    }

    const hlsSource = stream.hlsPlaylist || stream.hlsFallbackPlaylist;
    if (!hlsSource || !video) {
      setIsBuffering(false);
      setIsReconnecting(true);
      return;
    }

    let cancelled = false;
    setIsReconnecting(false);
    if (video.readyState < 2) {
      setIsBuffering(true);
    }

    const scheduleQuietRetry = () => {
      if (cancelled || reconnectTimerRef.current !== null) return;
      setIsReconnecting(true);
      reconnectTimerRef.current = window.setTimeout(() => {
        reconnectTimerRef.current = null;
        if (!cancelled) {
          setRetrySeed((s) => s + 1);
        }
      }, 2000);
    };

    const startPlayback = async () => {
      if (cancelled || !video || !isActiveRef.current || userPausedRef.current) return;
      video.muted = mutedRef.current;
      try {
        await video.play();
      } catch {
        // Browsers reject unmuted autoplay before user interaction; retry muted so video never stalls
        if (!cancelled && video && isActiveRef.current && !userPausedRef.current) {
          video.muted = true;
          setMuted(true);
          try {
            await video.play();
          } catch {
            // Ignored; user can tap play
          }
        }
      }
    };

    if (Hls.isSupported()) {
      const hls = new Hls({
        autoStartLoad: true,
        startFragPrefetch: true,
        enableWorker: false,
        lowLatencyMode: false,
        liveSyncDurationCount: 1.5,
        liveMaxLatencyDurationCount: 4,
        backBufferLength: 6,
        maxBufferLength: 6,
        maxMaxBufferLength: 14,
        manifestLoadingTimeOut: 4500,
        manifestLoadingMaxRetry: 2,
        manifestLoadingRetryDelay: 250,
        levelLoadingTimeOut: 4500,
        levelLoadingMaxRetry: 2,
        levelLoadingRetryDelay: 250,
        fragLoadingTimeOut: 5500,
        fragLoadingMaxRetry: 2,
        fragLoadingRetryDelay: 250,
        abrEwmaDefaultEstimate: 450_000,
      });
      hlsRef.current = hls;

      hls.loadSource(hlsSource);
      hls.attachMedia(video);

      hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
        if (cancelled) return;
        // Pick fastest lowest-bitrate level (e.g. 240p) for instant first frame, then let ABR upgrade
        if (data.levels && data.levels.length > 1) {
          let lowestIdx = 0;
          for (let i = 1; i < data.levels.length; i++) {
            const b = data.levels[i]?.bitrate ?? 0;
            const cur = data.levels[lowestIdx]?.bitrate ?? 0;
            if (b > 0 && (cur === 0 || b < cur)) {
              lowestIdx = i;
            }
          }
          hls.currentLevel = lowestIdx;
          hls.nextLevel = -1;
        }
        if (isActiveRef.current && !userPausedRef.current) {
          void startPlayback();
        }
      });

      hls.on(Hls.Events.FRAG_BUFFERED, () => {
        if (cancelled || !video) return;
        if (video.readyState >= 2) {
          setHasFirstFrame(true);
          setIsBuffering(false);
          setIsReconnecting(false);
        }
        if (isActiveRef.current && !userPausedRef.current && video.paused) {
          void startPlayback();
        }
      });

      let mediaRecoveryAttempts = 0;
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (cancelled || !data.fatal) return;

        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          if (
            !usedFallbackHlsRef.current &&
            stream.hlsFallbackPlaylist &&
            stream.hlsFallbackPlaylist !== hlsSource
          ) {
            usedFallbackHlsRef.current = true;
            hls.loadSource(stream.hlsFallbackPlaylist);
            return;
          }
          hls.startLoad();
          return;
        }

        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRecoveryAttempts < 2) {
          mediaRecoveryAttempts += 1;
          hls.recoverMediaError();
          return;
        }

        hls.destroy();
        hlsRef.current = null;
        scheduleQuietRetry();
      });
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = hlsSource;
      if (isActiveRef.current && !userPausedRef.current) {
        void startPlayback();
      }
    } else {
      scheduleQuietRetry();
    }

    return () => {
      cancelled = true;
      cleanupMedia();
    };
  }, [shouldAttachHls, stream.id, stream.hlsPlaylist, stream.hlsFallbackPlaylist, retrySeed]);

  // Startup watchdog: if active stream still has no frame after 4s, switch to fallback or retry
  useEffect(() => {
    if (startupWatchdogRef.current !== null) {
      window.clearTimeout(startupWatchdogRef.current);
      startupWatchdogRef.current = null;
    }

    if (!isActive || isLocked || userPaused || hasFirstFrame) {
      return;
    }

    startupWatchdogRef.current = window.setTimeout(() => {
      startupWatchdogRef.current = null;
      if (!isActiveRef.current || userPausedRef.current || hasFirstFrameRef.current) return;

      const hls = hlsRef.current;
      if (
        hls &&
        !usedFallbackHlsRef.current &&
        stream.hlsFallbackPlaylist &&
        stream.hlsFallbackPlaylist !== stream.hlsPlaylist
      ) {
        usedFallbackHlsRef.current = true;
        hls.loadSource(stream.hlsFallbackPlaylist);
      } else {
        setRetrySeed((s) => s + 1);
      }
    }, 4000);

    return () => {
      if (startupWatchdogRef.current !== null) {
        window.clearTimeout(startupWatchdogRef.current);
        startupWatchdogRef.current = null;
      }
    };
  }, [isActive, isLocked, userPaused, hasFirstFrame, stream.hlsFallbackPlaylist, stream.hlsPlaylist]);

  // Sync mute state without reloading HLS stream
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.muted = isActive ? muted : true;
    }
  }, [muted, isActive]);

  // Sync active/preload play & pause state immediately on slide transition
  useEffect(() => {
    const video = videoRef.current;
    if (!video || isLocked) return;

    if (!isActive || userPaused) {
      video.pause();
      return;
    }

    if (video.readyState >= 2) {
      setHasFirstFrame(true);
      setIsBuffering(false);
    }

    video.muted = mutedRef.current;
    video.play().catch(() => {
      if (videoRef.current && isActiveRef.current && !userPausedRef.current) {
        videoRef.current.muted = true;
        setMuted(true);
        videoRef.current.play().catch(() => undefined);
      }
    });
  }, [userPaused, isActive, isLocked]);

  // Report authoritative playback state upstream for the background time counter
  useEffect(() => {
    if (!isActive) return;
    if (isLocked) {
      onPlaybackStateChange('paused');
      return;
    }
    if (isReconnecting) {
      onPlaybackStateChange('unavailable');
      return;
    }
    if (userPaused) {
      onPlaybackStateChange('paused');
      return;
    }
    if (!hasFirstFrame || isBuffering) {
      onPlaybackStateChange('loading');
      return;
    }
    onPlaybackStateChange('playing');
  }, [isActive, isLocked, isReconnecting, hasFirstFrame, isBuffering, userPaused, onPlaybackStateChange]);

  // Spacebar toggles play/pause when slide is active and unlocked
  useEffect(() => {
    if (!isActive || isLocked) return;
    const handleKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.code === 'Space') {
        e.preventDefault();
        setUserPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isActive, isLocked]);

  const togglePlayPause = () => {
    if (isLocked) return;
    if (isReconnecting) {
      setIsReconnecting(false);
      setIsBuffering(true);
      setRetrySeed((s) => s + 1);
      return;
    }
    setUserPaused((prev) => !prev);
  };

  return (
    <div className="relative w-full h-full bg-zinc-950 overflow-hidden select-none flex items-center justify-center">
      {/* Locked state: completely unmount & block media */}
      {isLocked ? (
        <div className="absolute inset-0 bg-zinc-950 flex flex-col items-center justify-center p-6 text-center">
          <div className="w-16 h-16 rounded-full bg-zinc-900 border border-zinc-800 flex items-center justify-center mb-4">
            <Pause className="w-7 h-7 text-rose-400" />
          </div>
          <p className="text-sm font-medium text-zinc-400">
            Transmissão bloqueada — assinatura necessária para continuar
          </p>
        </div>
      ) : (
        <>
          {/* Center Stage Canvas (9:16 vertical framing on desktop, edge-to-edge on mobile) */}
          <div className="relative w-full h-full max-w-[540px] mx-auto bg-zinc-900 overflow-hidden md:border-x md:border-zinc-800/70">
            {/* Poster / Background Image visible until first video frame renders */}
            {imageStage !== 'broken' ? (
              <img
                src={
                  imageStage === 'live'
                    ? stream.previewImage
                    : stream.fallbackPreviewImage || stream.previewImage
                }
                alt={`${stream.displayName} — ${stream.title}`}
                referrerPolicy="no-referrer"
                onError={() => {
                  if (imageStage === 'live' && stream.fallbackPreviewImage) {
                    setImageStage('fallback');
                  } else {
                    setImageStage('broken');
                  }
                }}
                className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 ${
                  userPaused ? 'brightness-75' : ''
                }`}
              />
            ) : (
              <div className="absolute inset-0 w-full h-full bg-gradient-to-br from-zinc-900 via-zinc-950 to-rose-950/30 flex items-center justify-center">
                <Radio className="w-16 h-16 text-zinc-700" />
              </div>
            )}

            {/* Real Live HLS Video Stream (mounted during both active & preload states) */}
            {shouldAttachHls && (
              <video
                ref={videoRef}
                playsInline
                autoPlay={isActive}
                muted={!isActive || muted}
                preload="auto"
                poster={stream.previewImage}
                onLoadedData={() => {
                  setHasFirstFrame(true);
                  setIsReconnecting(false);
                }}
                onCanPlay={() => {
                  setHasFirstFrame(true);
                  setIsBuffering(false);
                  setIsReconnecting(false);
                }}
                onPlaying={() => {
                  setHasFirstFrame(true);
                  setIsBuffering(false);
                  setIsReconnecting(false);
                }}
                onWaiting={() => {
                  if (isActiveRef.current && !userPausedRef.current) {
                    setIsBuffering(true);
                  }
                }}
                onError={() => {
                  if (!hlsRef.current) {
                    setIsReconnecting(true);
                    setIsBuffering(true);
                  }
                }}
                className={`relative z-[5] w-full h-full object-cover transition-opacity duration-200 ${
                  hasFirstFrame ? 'opacity-100' : 'opacity-0'
                } ${userPaused ? 'brightness-75' : ''}`}
              />
            )}

            {/* Measured contrast scrims for legibility */}
            <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-black/80 via-black/35 to-transparent z-10" />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-56 bg-gradient-to-t from-black/95 via-black/55 to-transparent z-10" />

            {/* Tap center stage to play/pause */}
            <button
              type="button"
              onClick={togglePlayPause}
              aria-label={userPaused ? 'Continuar transmissão' : 'Pausar transmissão'}
              className="absolute inset-x-16 inset-y-24 z-10 cursor-pointer focus:outline-none"
            />

            {/* Initial Loading Overlay (only shown before first frame renders so playback never vanishes) */}
            {isActive && !hasFirstFrame && !userPaused && (
              <div className="absolute inset-0 z-20 bg-black/35 flex flex-col items-center justify-center gap-3 pointer-events-none">
                <Loader2 className="w-8 h-8 text-rose-400 animate-spin" />
                <p className="text-xs font-medium tracking-wide text-zinc-200">
                  Conectando ao vivo...
                </p>
              </div>
            )}

            {/* Paused Overlay */}
            {isActive && userPaused && (
              <div className="absolute inset-0 z-20 bg-black/55 backdrop-blur-xs flex flex-col items-center justify-center gap-4 px-6 text-center pointer-events-none">
                <div className="w-16 h-16 rounded-full bg-white/10 border border-white/20 flex items-center justify-center">
                  <Play className="w-7 h-7 text-white fill-white ml-0.5" />
                </div>
                <div className="space-y-1">
                  <p className="text-base font-semibold font-display text-white">
                    Reprodução pausada
                  </p>
                  <p className="text-xs text-zinc-300">
                    Toque no centro da tela para continuar assistindo.
                  </p>
                </div>
              </div>
            )}

            {/* Bottom Info + Floating Live Comments Overlay */}
            <div className="absolute bottom-5 left-4 right-20 z-20 flex flex-col gap-3">
              {/* Live Comments Stream */}
              {isActive && showComments && comments.length > 0 && (
                <div
                  aria-label="Comentários ao vivo"
                  className="pointer-events-none max-h-[168px] overflow-hidden flex flex-col justify-end gap-1.5 [mask-image:linear-gradient(to_bottom,transparent_0%,black_22%,black_100%)]"
                >
                  {comments.slice(-8).map((c) => (
                    <div
                      key={c.id}
                      className="w-fit max-w-full rounded-lg bg-black/45 backdrop-blur-[2px] px-2.5 py-1 text-xs leading-snug text-zinc-100 shadow-sm"
                    >
                      {c.type === 'tip' || c.type === 'lovense' ? (
                        <span className="inline-flex flex-wrap items-center gap-1.5">
                          <Coins className="w-3 h-3 text-amber-400 shrink-0" />
                          <span className="font-semibold text-amber-300">{c.author}</span>
                          {c.tokens !== undefined && c.tokens > 0 && (
                            <span className="font-mono tabular-nums text-[11px] font-semibold text-amber-200">
                              +{c.tokens} tk
                            </span>
                          )}
                          <span className="text-zinc-100/95 break-words">{c.body}</span>
                        </span>
                      ) : (
                        <span className="break-words">
                          <span
                            className={`font-semibold mr-1.5 ${
                              c.isModel ? 'text-rose-400' : 'text-zinc-300'
                            }`}
                          >
                            {c.author}
                            {c.isModel ? ' (Modelo)' : ''}:
                          </span>
                          <span className="text-white/95">{c.body}</span>
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-2">
                <div className="flex items-center gap-2 text-xs text-zinc-200">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-rose-400">
                    <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                    AO VIVO
                  </span>
                  <span aria-hidden="true" className="text-zinc-500">·</span>
                  <span className="tabular-nums font-mono text-zinc-300">
                    {stream.viewers.toLocaleString('pt-BR')} assistindo
                  </span>
                  <span aria-hidden="true" className="text-zinc-500">·</span>
                  <span className="text-zinc-300 truncate">{stream.category}</span>
                </div>

                <div>
                  <h2 className="text-xl font-bold font-display text-white tracking-tight leading-snug">
                    {stream.displayName}
                  </h2>
                  <p className="text-sm text-zinc-300 line-clamp-2 mt-0.5">
                    {stream.title}
                  </p>
                </div>

                <div className="flex items-center gap-2 text-xs text-zinc-400">
                  <span>@{stream.username}</span>
                  <span aria-hidden="true">·</span>
                  <span>{stream.tags.join(' · ')}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenSubscribe();
                }}
                className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 min-h-[44px] rounded-xl bg-black/55 hover:bg-black/75 border border-white/15 backdrop-blur-md text-xs text-zinc-200 transition-colors cursor-pointer"
              >
                <span className="truncate">Comentar ao vivo...</span>
                <span className="inline-flex items-center gap-1.5 font-semibold text-rose-400 shrink-0">
                  Comentar
                  <Send className="w-3.5 h-3.5" />
                </span>
              </button>
            </div>

            {/* Right Action Rail (Play/Pause, Mute, Comments Toggle, Prev/Next Feed Controls) */}
            <div className="absolute right-3 bottom-6 z-20 flex flex-col items-center gap-3">
              <button
                type="button"
                onClick={togglePlayPause}
                aria-label={userPaused ? 'Reproduzir' : 'Pausar'}
                className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-black/60 hover:bg-black/80 border border-white/15 backdrop-blur-md flex items-center justify-center text-white transition-colors cursor-pointer"
              >
                {userPaused ? <Play className="w-5 h-5 fill-white ml-0.5" /> : <Pause className="w-5 h-5" />}
              </button>

              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                aria-label={muted ? 'Ativar áudio' : 'Silenciar áudio'}
                className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-black/60 hover:bg-black/80 border border-white/15 backdrop-blur-md flex items-center justify-center text-white transition-colors cursor-pointer"
              >
                {muted ? <VolumeX className="w-5 h-5 text-zinc-300" /> : <Volume2 className="w-5 h-5 text-rose-400" />}
              </button>

              <button
                type="button"
                onClick={() => setShowComments((v) => !v)}
                aria-label={showComments ? 'Ocultar comentários' : 'Mostrar comentários'}
                className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-black/60 hover:bg-black/80 border border-white/15 backdrop-blur-md flex items-center justify-center text-white transition-colors cursor-pointer"
              >
                <MessageSquare
                  className={`w-4 h-4 ${showComments ? 'text-rose-400' : 'text-zinc-400'}`}
                />
              </button>

              <div className="h-px w-6 bg-white/15 my-0.5" />

              <button
                type="button"
                disabled={!canGoPrev}
                onClick={() => onNavigate('prev')}
                aria-label="Transmissão anterior"
                className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-black/60 hover:bg-black/80 disabled:opacity-30 disabled:cursor-not-allowed border border-white/15 backdrop-blur-md flex items-center justify-center text-white transition-colors cursor-pointer"
              >
                <ChevronUp className="w-5 h-5" />
              </button>

              <button
                type="button"
                disabled={!canGoNext}
                onClick={() => onNavigate('next')}
                aria-label="Próxima transmissão"
                className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-rose-600 hover:bg-rose-500 disabled:opacity-30 disabled:cursor-not-allowed border border-rose-400/30 shadow-lg shadow-rose-950/50 flex items-center justify-center text-white transition-colors cursor-pointer"
              >
                <ChevronDown className="w-5 h-5" />
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
