import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { Crown, LayoutGrid, LogIn, LogOut, Settings, ShieldCheck } from 'lucide-react';
import { AdminPanel } from './components/AdminPanel';
import { AgeConsentModal } from './components/AgeConsentModal';
import { BrandLogo } from './components/BrandLogo';
import { CatalogView } from './components/CatalogView';
import { PaywallModal } from './components/PaywallModal';
import { StreamPlayer, type PlayerPlaybackState } from './components/StreamPlayer';
import { WelcomeModal } from './components/WelcomeModal';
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
  sendCatalogSelection,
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
  const [viewMode, setViewMode] = useState<'feed' | 'catalog' | 'admin'>('feed');
  const [optionalCheckoutOpen, setOptionalCheckoutOpen] = useState(false);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [isLoadingInitial, setIsLoadingInitial] = useState(true);
  const [activeStreamReady, setActiveStreamReady] = useState(false);
  const [ageVerified, setAgeVerified] = useState(false);
  const [welcomeAccepted, setWelcomeAccepted] = useState(false);
  const [catalogClosing, setCatalogClosing] = useState(false);
  const [isCleanFullscreen, setIsCleanFullscreen] = useState(false);
  const gatesCleared = ageVerified && welcomeAccepted;

  const catalogCloseTimerRef = useRef<number | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const wheelAccumRef = useRef(0);
  const wheelGestureLockedRef = useRef(false);
  const wheelIdleTimerRef = useRef<number | null>(null);
  const lastWheelNavRef = useRef(0);
  const isNavigatingRef = useRef(false);
  const isSelectingCatalogRef = useRef(false);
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

  const didInitialPreviewResetRef = useRef(false);
  const isDevPreviewEnv =
    typeof window !== 'undefined' &&
    (window.location.hostname.startsWith('ais-dev-') ||
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1');

  // Listen to Firebase Authentication state & synchronize Firestore consumption
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      setUser(fbUser);
      setAuthReady(true);
      const shouldPreviewReset = isDevPreviewEnv && !didInitialPreviewResetRef.current;
      didInitialPreviewResetRef.current = true;
      try {
        if (fbUser) {
          await syncUserPrivateProfile(fbUser);
          let fsSnapshot = null;
          if (!shouldPreviewReset) {
            try {
              fsSnapshot = await readUserConsumptionFromFirestore(fbUser);
            } catch (err) {
              console.warn('Leitura inicial do Firestore ignorada:', err);
            }
          }
          const linkedState = await linkAccountConsumption(fsSnapshot, shouldPreviewReset);
          setAccessState(linkedState);
          await syncUserConsumptionToFirestore(fbUser, linkedState.consumption);
        } else {
          const guestState = await fetchAccessStatus(shouldPreviewReset);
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
  }, [refreshStatus, isDevPreviewEnv]);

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

  // Effective playback time counter: ONLY runs after 18+ consent & welcome while playing, visible, unlocked, and in feed
  const shouldTickTime =
    gatesCleared &&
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
      if (!gatesCleared || isHardLocked || showPaywallModal || viewMode !== 'feed') return;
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
    [gatesCleared, currentIndex, isHardLocked, showPaywallModal, streams.length, viewMode]
  );

  // Keyboard navigation (ArrowUp / ArrowDown)
  useEffect(() => {
    if (!gatesCleared || viewMode !== 'feed' || isHardLocked || showPaywallModal) return;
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
  }, [gatesCleared, handleNavigate, isHardLocked, showPaywallModal, viewMode]);

  // Clean up pending wheel & catalog timers on unmount
  useEffect(() => {
    return () => {
      if (wheelIdleTimerRef.current !== null) {
        window.clearTimeout(wheelIdleTimerRef.current);
      }
      if (catalogCloseTimerRef.current !== null) {
        window.clearTimeout(catalogCloseTimerRef.current);
      }
    };
  }, []);

  const openCatalog = useCallback(() => {
    if (isHardLocked || !gatesCleared) return;
    if (catalogCloseTimerRef.current !== null) {
      window.clearTimeout(catalogCloseTimerRef.current);
      catalogCloseTimerRef.current = null;
    }
    setCatalogClosing(false);
    setViewMode('catalog');
  }, [gatesCleared, isHardLocked]);

  const closeCatalog = useCallback(() => {
    if (viewMode !== 'catalog' || catalogClosing) return;
    setCatalogClosing(true);
    if (catalogCloseTimerRef.current !== null) {
      window.clearTimeout(catalogCloseTimerRef.current);
    }
    catalogCloseTimerRef.current = window.setTimeout(() => {
      catalogCloseTimerRef.current = null;
      setCatalogClosing(false);
      setViewMode('feed');
    }, 340);
  }, [catalogClosing, viewMode]);

  const toggleCleanFullscreen = useCallback(() => {
    setIsCleanFullscreen((prev) => !prev);
  }, []);

  // Exit clean fullscreen when user presses Escape
  useEffect(() => {
    if (!isCleanFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsCleanFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isCleanFullscreen]);

  // Automatically exit clean fullscreen when paywall locks or user leaves feed
  useEffect(() => {
    if ((isHardLocked || showPaywallModal || viewMode !== 'feed') && isCleanFullscreen) {
      setIsCleanFullscreen(false);
    }
  }, [isCleanFullscreen, isHardLocked, showPaywallModal, viewMode]);

  // Wheel navigation with gesture-consumption lock so 1 physical scroll never fires twice
  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!gatesCleared || isHardLocked || showPaywallModal || viewMode !== 'feed') return;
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
    if (!gatesCleared || isHardLocked || showPaywallModal || viewMode !== 'feed') return;
    touchStartYRef.current = e.touches[0].clientY;
    setDragOffsetY(0);
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!gatesCleared || touchStartYRef.current === null || isHardLocked || showPaywallModal) return;
    const delta = e.touches[0].clientY - touchStartYRef.current;
    // Clamp rubber-band drag preview
    setDragOffsetY(Math.max(-140, Math.min(140, delta)));
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (touchStartYRef.current === null) return;
    const delta = e.changedTouches[0].clientY - touchStartYRef.current;
    touchStartYRef.current = null;
    setDragOffsetY(0);

    if (!gatesCleared || isHardLocked || showPaywallModal || viewMode !== 'feed') return;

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

  const handleSelectCatalogStream = useCallback(
    async (selected: StreamItem) => {
      if (isHardLocked) {
        setViewMode('feed');
        return;
      }
      if (isSelectingCatalogRef.current) return;
      isSelectingCatalogRef.current = true;
      try {
        const nextState = await sendCatalogSelection(selected.id);
        setAccessState(nextState);

        if (auth.currentUser) {
          void syncUserConsumptionToFirestore(auth.currentUser, nextState.consumption);
        }

        // Immediately lock & show paywall when attempting to access beyond 2 catalog streams
        if (!nextState.allowed) {
          setPlaybackState('paused');
          setViewMode('feed');
          return;
        }

        const existingIdx = streams.findIndex((s) => s.id === selected.id);
        if (existingIdx >= 0) {
          setCurrentIndex(existingIdx);
        } else {
          setStreams((prev) => [selected, ...prev.filter((s) => s.id !== selected.id)]);
          setCurrentIndex(0);
        }
        setPlaybackState('loading');
        closeCatalog();
      } catch (err) {
        console.error('Erro ao validar seleção do catálogo:', err);
      } finally {
        isSelectingCatalogRef.current = false;
      }
    },
    [closeCatalog, isHardLocked, streams]
  );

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

  const showCatalogOverlay = (viewMode === 'catalog' || catalogClosing) && gatesCleared && !isHardLocked;

  return (
    <div className="relative h-dvh w-full bg-zinc-950 text-zinc-100 overflow-hidden flex flex-col">
      {/* Compact Single-Row Top Bar (<= 15% mobile height; unmounted in clean fullscreen) */}
      {!isCleanFullscreen && (
        <header className="animate-header-enter fixed top-0 inset-x-0 z-40 h-12 px-2.5 sm:px-5 flex items-center justify-between gap-2 bg-gradient-to-b from-black/80 via-black/40 to-transparent pointer-events-none">
        <div className="pointer-events-auto flex items-center shrink-0">
          <BrandLogo className="h-[22px] sm:h-[26px]" />
        </div>

        {/* Subscription Badge (only shown to active subscribers) */}
        {isSubscribed && (
          <div className="pointer-events-auto hidden sm:flex items-center gap-1 text-[11px] text-emerald-400 font-medium bg-black/45 backdrop-blur-md px-2.5 py-1 rounded-full border border-emerald-500/20">
            <ShieldCheck className="w-3 h-3" />
            <span className="whitespace-nowrap">Assinatura Ativa</span>
          </div>
        )}

        {/* Right Actions */}
        <div className="pointer-events-auto flex items-center gap-2 shrink-0">
          {!isHardLocked && (
            <button
              type="button"
              onClick={openCatalog}
              className="btn-neon-white inline-flex items-center gap-1 h-7 px-2.5 rounded-md bg-white text-zinc-950 text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LayoutGrid className="w-3 h-3" />
              Catálogo
            </button>
          )}

          {!isSubscribed && !isHardLocked && (
            <button
              type="button"
              onClick={() => setOptionalCheckoutOpen(true)}
              aria-label="Assinar"
              title="Assinar"
              className="btn-neon-rose inline-flex items-center justify-center w-7 h-7 rounded-md text-white shrink-0 cursor-pointer"
            >
              <Crown className="w-3.5 h-3.5" />
            </button>
          )}

          {accessState?.isAdmin && (
            <button
              type="button"
              onClick={() => setViewMode('admin')}
              title="Admin"
              className="btn-neon-glass inline-flex items-center gap-1 h-7 px-2 rounded-md bg-black/50 hover:bg-black/75 backdrop-blur-sm text-zinc-200 hover:text-white text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Settings className="w-3 h-3" />
              <span className="hidden sm:inline">Admin</span>
            </button>
          )}

          {user ? (
            <button
              type="button"
              onClick={() => void handleSignOut()}
              title={`Conectado como ${user.email}`}
              className="btn-neon-glass inline-flex items-center gap-1 h-7 px-2 rounded-md bg-black/50 hover:bg-black/75 backdrop-blur-sm text-zinc-200 hover:text-white text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3 h-3" />
              <span className="hidden md:inline max-w-[90px] truncate">
                {user.displayName?.split(' ')[0] || 'Sair'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleGoogleSignIn()}
              aria-label="Entrar"
              title="Entrar"
              className="btn-neon-glass inline-flex items-center justify-center w-7 h-7 rounded-md bg-black/50 hover:bg-black/75 backdrop-blur-sm text-zinc-200 hover:text-white shrink-0 cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        </header>
      )}

      {/* Vertical Feed Viewport */}
      <main
        onWheel={handleWheel}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        className={`animate-section-enter relative flex-1 w-full overflow-hidden transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isHardLocked ? 'touch-none pointer-events-none' : 'touch-pan-y'
        } ${isCleanFullscreen ? 'z-40' : ''} ${
          showCatalogOverlay && !catalogClosing ? 'scale-[0.96] brightness-75 rounded-2xl' : 'scale-100 brightness-100'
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
                        gatesCleared &&
                        !isHardLocked &&
                        !showPaywallModal &&
                        activeStreamReady
                      }
                      isLocked={!gatesCleared || isHardLocked || showPaywallModal || (viewMode === 'catalog' && !catalogClosing)}
                      isCleanFullscreen={isCleanFullscreen}
                      canGoPrev={currentIndex > 0 && gatesCleared && !isHardLocked}
                      canGoNext={currentIndex < streams.length - 1 && gatesCleared && !isHardLocked}
                      onNavigate={(dir) => void handleNavigate(dir)}
                      onPlaybackStateChange={setPlaybackState}
                      onOpenSubscribe={() => setOptionalCheckoutOpen(true)}
                      onToggleFullscreen={toggleCleanFullscreen}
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

      {/* Catalog Full-Screen Slide-Up Drawer */}
      {showCatalogOverlay && (
        <div
          className={`fixed inset-0 z-[45] overflow-y-auto overscroll-contain bg-zinc-950 shadow-[0_-24px_60px_rgba(0,0,0,0.85)] border-t border-rose-500/25 ${
            catalogClosing ? 'animate-catalog-slide-down' : 'animate-catalog-slide-up'
          }`}
        >
          <CatalogView
            currentStreamId={streams[currentIndex]?.id}
            isSubscribed={isSubscribed}
            onBackToFeed={closeCatalog}
            onSelectStream={handleSelectCatalogStream}
            onOpenSubscribe={() => setOptionalCheckoutOpen(true)}
          />
        </div>
      )}

      {/* 18+ Age Consent Gate (shown on opening the app; nothing saved) */}
      <AgeConsentModal
        isOpen={!ageVerified}
        onConfirm={() => setAgeVerified(true)}
      />

      {/* Welcome Pop-up (shown immediately after 18+ consent) */}
      <WelcomeModal
        isOpen={ageVerified && !welcomeAccepted}
        onContinue={() => setWelcomeAccepted(true)}
      />

      {/* Paywall & Subscription Modal */}
      <PaywallModal
        isOpen={gatesCleared && showPaywallModal}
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
