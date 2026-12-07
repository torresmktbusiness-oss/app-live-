import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { Crown, LogIn, LogOut, Settings, ShieldCheck } from 'lucide-react';
import { AdminPanel } from './components/AdminPanel';
import { PaywallModal } from './components/PaywallModal';
import { StreamPlayer, type PlayerPlaybackState } from './components/StreamPlayer';
import {
  auth,
  readUserConsumptionFromFirestore,
  signInWithGoogleAccount,
  signOutAccount,
  syncUserConsumptionToFirestore,
  syncUserPrivateProfile,
} from './firebase';
import {
  fetchAccessStatus,
  fetchStreams,
  linkAccountConsumption,
  sendPlaybackTick,
  sendScrollAdvance,
} from './services/accessApi';
import type { AccessStateResponse, StreamItem } from './shared/types';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [streams, setStreams] = useState<StreamItem[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [accessState, setAccessState] = useState<AccessStateResponse | null>(null);
  const [playbackState, setPlaybackState] = useState<PlayerPlaybackState>('loading');
  const [isTabVisible, setIsTabVisible] = useState(() =>
    typeof document !== 'undefined' ? !document.hidden : true
  );
  const [viewMode, setViewMode] = useState<'feed' | 'admin'>('feed');
  const [optionalCheckoutOpen, setOptionalCheckoutOpen] = useState(false);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [isLoadingInitial, setIsLoadingInitial] = useState(true);
  const [activeStreamReady, setActiveStreamReady] = useState(false);

  const touchStartYRef = useRef<number | null>(null);
  const wheelAccumRef = useRef(0);
  const wheelGestureLockedRef = useRef(false);
  const wheelIdleTimerRef = useRef<number | null>(null);
  const lastWheelNavRef = useRef(0);
  const isNavigatingRef = useRef(false);
  const lastTickTimestampRef = useRef<number>(Date.now());
  const firestoreSyncCounterRef = useRef(0);

  const isHardLocked = Boolean(accessState && !accessState.allowed);
  const isSubscribed = accessState?.consumption.status === 'subscribed';
  const showPaywallModal = isHardLocked || optionalCheckoutOpen;

  useEffect(() => {
    setActiveStreamReady(false);
  }, [currentIndex]);

  useEffect(() => {
    if (playbackState === 'playing') {
      setActiveStreamReady(true);
    }
  }, [playbackState]);

  const refreshStatus = useCallback(async () => {
    try {
      const next = await fetchAccessStatus();
      setAccessState(next);
      return next;
    } catch (err) {
      console.error('Erro ao atualizar status de acesso:', err);
      return null;
    }
  }, []);

  // Load streams on mount
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const list = await fetchStreams();
        if (active) setStreams(list);
      } catch (err) {
        console.error('Erro ao carregar transmissões:', err);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Listen to Firebase Authentication state & synchronize Firestore consumption
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      setUser(fbUser);
      setAuthReady(true);
      try {
        if (fbUser) {
          await syncUserPrivateProfile(fbUser);
          let fsSnapshot = null;
          try {
            fsSnapshot = await readUserConsumptionFromFirestore(fbUser);
          } catch (err) {
            console.warn('Leitura inicial do Firestore ignorada:', err);
          }
          const linkedState = await linkAccountConsumption(fsSnapshot);
          setAccessState(linkedState);
          await syncUserConsumptionToFirestore(fbUser, linkedState.consumption);
        } else {
          const guestState = await fetchAccessStatus();
          setAccessState(guestState);
          setViewMode('feed');
        }
      } catch (err) {
        console.error('Erro ao sincronizar sessão:', err);
        await refreshStatus();
      } finally {
        setIsLoadingInitial(false);
      }
    });
    return () => unsubscribe();
  }, [refreshStatus]);

  // Track tab visibility (pause time counter when tab goes to background)
  useEffect(() => {
    const onVisibilityChange = () => {
      const visible = !document.hidden;
      setIsTabVisible(visible);
      if (visible) {
        lastTickTimestampRef.current = Date.now();
        void refreshStatus();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [refreshStatus]);

  // Periodic subscription expiration / backend reconciliation check (every 15s)
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        void refreshStatus();
      }
    }, 15000);
    return () => window.clearInterval(timer);
  }, [refreshStatus]);

  // Effective playback time counter: ONLY runs while playing, visible, unlocked, and in feed
  const shouldTickTime =
    authReady &&
    !isLoadingInitial &&
    viewMode === 'feed' &&
    !showPaywallModal &&
    !isHardLocked &&
    !isSubscribed &&
    playbackState === 'playing' &&
    isTabVisible;

  useEffect(() => {
    if (!shouldTickTime) return;

    lastTickTimestampRef.current = Date.now();
    let cancelled = false;

    const interval = window.setInterval(async () => {
      if (cancelled || document.hidden) return;
      const now = Date.now();
      const elapsedSec = Math.min(2, Math.max(0.5, (now - lastTickTimestampRef.current) / 1000));
      lastTickTimestampRef.current = now;

      try {
        const nextState = await sendPlaybackTick(elapsedSec);
        if (cancelled) return;
        setAccessState(nextState);

        firestoreSyncCounterRef.current += 1;
        if (
          auth.currentUser &&
          (firestoreSyncCounterRef.current % 5 === 0 || !nextState.allowed)
        ) {
          void syncUserConsumptionToFirestore(auth.currentUser, nextState.consumption);
        }
      } catch (err) {
        console.error('Erro ao enviar tick de tempo:', err);
      }
    }, 1000);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [shouldTickTime]);

  // Confirmed vertical navigation handler
  const handleNavigate = useCallback(
    async (direction: 'next' | 'prev') => {
      if (isHardLocked || showPaywallModal || viewMode !== 'feed') return;
      if (isNavigatingRef.current || streams.length === 0) return;

      const targetIndex =
        direction === 'next'
          ? Math.min(streams.length - 1, currentIndex + 1)
          : Math.max(0, currentIndex - 1);

      if (targetIndex === currentIndex) return;

      isNavigatingRef.current = true;
      try {
        const scrollId = `scr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const nextState = await sendScrollAdvance(direction, scrollId);
        setAccessState(nextState);

        if (auth.currentUser) {
          void syncUserConsumptionToFirestore(auth.currentUser, nextState.consumption);
        }

        // Immediate block on 10th scroll: do NOT advance to next stream, lock immediately!
        if (!nextState.allowed) {
          setPlaybackState('paused');
          return;
        }

        setCurrentIndex(targetIndex);
      } catch (err) {
        console.error('Erro ao navegar no feed:', err);
      } finally {
        isNavigatingRef.current = false;
      }
    },
    [currentIndex, isHardLocked, showPaywallModal, streams.length, viewMode]
  );

  // Keyboard navigation (ArrowUp / ArrowDown)
  useEffect(() => {
    if (viewMode !== 'feed' || isHardLocked || showPaywallModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        void handleNavigate('next');
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        void handleNavigate('prev');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleNavigate, isHardLocked, showPaywallModal, viewMode]);

  // Clean up pending wheel idle timer on unmount
  useEffect(() => {
    return () => {
      if (wheelIdleTimerRef.current !== null) {
        window.clearTimeout(wheelIdleTimerRef.current);
      }
    };
  }, []);

  // Wheel navigation with gesture-consumption lock so 1 physical scroll never fires twice
  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (isHardLocked || showPaywallModal || viewMode !== 'feed') return;
    if (touchStartYRef.current !== null) return;

    // Keep extending the gesture silence window while trackpad/mouse inertia events arrive
    if (wheelIdleTimerRef.current !== null) {
      window.clearTimeout(wheelIdleTimerRef.current);
    }
    wheelIdleTimerRef.current = window.setTimeout(() => {
      wheelGestureLockedRef.current = false;
      wheelAccumRef.current = 0;
      wheelIdleTimerRef.current = null;
    }, 240);

    const now = Date.now();
    if (
      wheelGestureLockedRef.current ||
      isNavigatingRef.current ||
      now - lastWheelNavRef.current < 650
    ) {
      wheelAccumRef.current = 0;
      return;
    }

    wheelAccumRef.current += e.deltaY;
    if (Math.abs(wheelAccumRef.current) >= 60) {
      const dir = wheelAccumRef.current > 0 ? 'next' : 'prev';
      wheelAccumRef.current = 0;
      wheelGestureLockedRef.current = true;
      lastWheelNavRef.current = now;
      void handleNavigate(dir);
    }
  };

  // Touch swipe navigation (ignores incomplete gestures < 70px)
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (isHardLocked || showPaywallModal || viewMode !== 'feed') return;
    touchStartYRef.current = e.touches[0].clientY;
    setDragOffsetY(0);
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (touchStartYRef.current === null || isHardLocked || showPaywallModal) return;
    const delta = e.touches[0].clientY - touchStartYRef.current;
    // Clamp rubber-band drag preview
    setDragOffsetY(Math.max(-140, Math.min(140, delta)));
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (touchStartYRef.current === null) return;
    const delta = e.changedTouches[0].clientY - touchStartYRef.current;
    touchStartYRef.current = null;
    setDragOffsetY(0);

    if (isHardLocked || showPaywallModal || viewMode !== 'feed') return;

    // Require >= 70px swipe to confirm stream change; incomplete gestures snap back without counting
    if (delta <= -70) {
      void handleNavigate('next');
    } else if (delta >= 70) {
      void handleNavigate('prev');
    }
  };

  const handleGoogleSignIn = async () => {
    try {
      await signInWithGoogleAccount();
    } catch (err) {
      console.error('Falha ao entrar com Google:', err);
    }
  };

  const handleSignOut = async () => {
    try {
      await signOutAccount();
    } catch (err) {
      console.error('Falha ao sair:', err);
    }
  };

  if (viewMode === 'admin' && accessState?.isAdmin) {
    return (
      <AdminPanel
        onBackToFeed={() => setViewMode('feed')}
        onStateMutated={async () => {
          await refreshStatus();
        }}
      />
    );
  }

  return (
    <div className="relative h-dvh w-full bg-zinc-950 text-zinc-100 overflow-hidden flex flex-col">
      {/* Compact Single-Row Top Bar (<= 15% mobile height) */}
      <header className="fixed top-0 inset-x-0 z-40 h-14 px-3 sm:px-6 flex items-center justify-between gap-4 bg-gradient-to-b from-black/85 via-black/50 to-transparent pointer-events-none">
        <div className="pointer-events-auto flex items-center gap-3 shrink-0">
          <span className="text-lg font-bold font-display tracking-tight text-white whitespace-nowrap">
            DramasLive
          </span>
        </div>

        {/* Subscription Badge (only shown to active subscribers) */}
        {isSubscribed && (
          <div className="pointer-events-auto hidden sm:flex items-center gap-1.5 text-xs text-emerald-400 font-medium bg-black/50 backdrop-blur-md px-3.5 py-1.5 rounded-full border border-emerald-500/20">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span className="whitespace-nowrap">Assinatura Ativa · Acesso Ilimitado</span>
          </div>
        )}

        {/* Right Actions */}
        <div className="pointer-events-auto flex items-center gap-2 shrink-0">
          {!isSubscribed && !isHardLocked && (
            <button
              type="button"
              onClick={() => setOptionalCheckoutOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Crown className="w-3.5 h-3.5" />
              Assinar
            </button>
          )}

          {accessState?.isAdmin && (
            <button
              type="button"
              onClick={() => setViewMode('admin')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] rounded-lg bg-zinc-900/90 hover:bg-zinc-800 border border-white/15 text-zinc-100 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5" />
              Admin
            </button>
          )}

          {user ? (
            <button
              type="button"
              onClick={() => void handleSignOut()}
              title={`Conectado como ${user.email}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] rounded-lg bg-zinc-900/80 hover:bg-zinc-800 border border-white/15 text-zinc-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden md:inline max-w-[110px] truncate">
                {user.displayName?.split(' ')[0] || 'Sair'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleGoogleSignIn()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] rounded-lg bg-zinc-900/80 hover:bg-zinc-800 border border-white/15 text-zinc-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
              Entrar
            </button>
          )}
        </div>
      </header>

      {/* Vertical Feed Viewport */}
      <main
        onWheel={handleWheel}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        className={`relative flex-1 w-full overflow-hidden ${
          isHardLocked ? 'touch-none pointer-events-none' : 'touch-pan-y'
        }`}
      >
        {streams.length === 0 ? (
          <div className="h-full w-full flex items-center justify-center text-sm text-zinc-400">
            Carregando transmissões ao vivo...
          </div>
        ) : (
          <div
            className="w-full h-full transition-transform duration-300 ease-out"
            style={{
              transform: `translate3d(0, calc(-${currentIndex * 100}% + ${dragOffsetY}px), 0)`,
            }}
          >
            {streams.map((stream, index) => {
              const isNearby = Math.abs(index - currentIndex) <= 1;
              return (
                <div key={stream.id} className="w-full h-full shrink-0">
                  {isNearby ? (
                    <StreamPlayer
                      stream={stream}
                      isActive={index === currentIndex}
                      isPreloading={
                        index === currentIndex + 1 &&
                        !isHardLocked &&
                        !showPaywallModal &&
                        activeStreamReady
                      }
                      isLocked={isHardLocked || showPaywallModal}
                      canGoPrev={currentIndex > 0 && !isHardLocked}
                      canGoNext={currentIndex < streams.length - 1 && !isHardLocked}
                      onNavigate={(dir) => void handleNavigate(dir)}
                      onPlaybackStateChange={setPlaybackState}
                      onOpenSubscribe={() => setOptionalCheckoutOpen(true)}
                    />
                  ) : (
                    <div className="w-full h-full bg-zinc-950" />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* Paywall & Subscription Modal */}
      <PaywallModal
        isOpen={showPaywallModal}
        isHardLocked={isHardLocked}
        blockedReason={accessState?.consumption.blockedReason ?? null}
        plans={accessState?.plans ?? []}
        user={user}
        onSignInGoogle={handleGoogleSignIn}
        onDismissOptional={
          isHardLocked ? undefined : () => setOptionalCheckoutOpen(false)
        }
        onSubscriptionConfirmed={(nextState) => {
          setAccessState(nextState);
          setOptionalCheckoutOpen(false);
        }}
      />
    </div>
  );
}
