import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Crown,
  Loader2,
  Play,
  Radio,
  RefreshCw,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { fetchBrazilianCatalog } from '../services/accessApi';
import type { StreamItem } from '../shared/types';
import { BrandLogo } from './BrandLogo';

type CatalogFilter = 'all' | 'popular' | 'new' | 'mobile' | 'interactive';

interface CatalogViewProps {
  currentStreamId?: string;
  isSubscribed: boolean;
  onBackToFeed: () => void;
  onSelectStream: (stream: StreamItem) => void;
  onOpenSubscribe: () => void;
}

const FILTER_OPTIONS: { id: CatalogFilter; label: string }[] = [
  { id: 'all', label: 'Todas' },
  { id: 'popular', label: 'Populares' },
  { id: 'new', label: 'Novatas' },
  { id: 'mobile', label: 'Celular' },
  { id: 'interactive', label: 'Interativo' },
];

interface CatalogCardProps {
  stream: StreamItem;
  isCurrent: boolean;
  onSelect: (stream: StreamItem) => void;
}

const CatalogCard: React.FC<CatalogCardProps> = ({ stream, isCurrent, onSelect }) => {
  const [imgStage, setImgStage] = useState<'live' | 'fallback' | 'broken'>('live');

  return (
    <button
      type="button"
      onClick={() => onSelect(stream)}
      className={`animate-card-enter group relative flex flex-col text-left rounded-xl overflow-hidden bg-zinc-900/90 border transition-all duration-200 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 ${
        isCurrent
          ? 'border-rose-500 ring-1 ring-rose-500/60 shadow-[0_0_20px_-4px_rgba(244,63,94,0.45)]'
          : 'border-zinc-800/80 hover:border-rose-500/70 hover:-translate-y-1 hover:shadow-[0_12px_28px_-8px_rgba(244,63,94,0.35)]'
      }`}
    >
      {/* Thumbnail Stage (matches Stripchat grid ratio) */}
      <div className="relative w-full aspect-[4/3] bg-zinc-950 overflow-hidden">
        {imgStage !== 'broken' ? (
          <img
            src={
              imgStage === 'live'
                ? stream.previewImage
                : stream.fallbackPreviewImage || stream.previewImage
            }
            alt={`${stream.displayName} ao vivo`}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => {
              if (imgStage === 'live' && stream.fallbackPreviewImage) {
                setImgStage('fallback');
              } else {
                setImgStage('broken');
              }
            }}
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-zinc-900 via-zinc-950 to-rose-950/30">
            <Radio className="w-8 h-8 text-zinc-700" />
          </div>
        )}

        {/* Top & bottom subtle gradient scrims */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-12 bg-gradient-to-b from-black/75 to-transparent" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/90 via-black/40 to-transparent" />

        {/* Hover play cue */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/0 group-hover:bg-black/25 transition-colors">
          <div className="w-11 h-11 rounded-full bg-rose-600/90 text-white flex items-center justify-center shadow-lg opacity-0 scale-90 group-hover:opacity-100 group-hover:scale-100 transition-all">
            <Play className="w-5 h-5 fill-white ml-0.5" />
          </div>
        </div>

        {/* Top Row: Live / New Badges */}
        <div className="absolute top-2 left-2 flex flex-wrap items-center gap-1">
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-black/70 backdrop-blur-xs text-[10px] font-bold tracking-wide text-white uppercase">
            <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
            {isCurrent ? 'Atual' : 'Ao Vivo'}
          </span>
          {stream.isNew && (
            <span className="px-1.5 py-0.5 rounded bg-rose-600 text-[10px] font-bold tracking-wide text-white uppercase">
              Nova
            </span>
          )}
        </div>

        {/* Bottom Overlay: Model Name + Device/Interactive Icons */}
        <div className="absolute bottom-2 inset-x-2.5 flex items-end justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm font-semibold font-display text-white truncate leading-tight">
              {stream.displayName}
            </p>
            <p className="text-[11px] text-zinc-300/90 truncate">
              @{stream.username}
            </p>
          </div>

          <div className="flex items-center gap-1 shrink-0 pb-0.5">
            {stream.isMobile && (
              <span
                title="Transmissão pelo celular"
                className="w-5 h-5 rounded bg-black/60 flex items-center justify-center text-zinc-200"
              >
                <Smartphone className="w-3 h-3" />
              </span>
            )}
            {stream.isLovense && (
              <span
                title="Show interativo"
                className="w-5 h-5 rounded bg-rose-600/80 flex items-center justify-center text-white"
              >
                <Sparkles className="w-3 h-3" />
              </span>
            )}
          </div>
        </div>
      </div>
    </button>
  );
};

export const CatalogView: React.FC<CatalogViewProps> = ({
  currentStreamId,
  isSubscribed,
  onBackToFeed,
  onSelectStream,
  onOpenSubscribe,
}) => {
  const [items, setItems] = useState<StreamItem[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [offset, setOffset] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState<CatalogFilter>('all');

  const loadCatalog = useCallback(async (nextOffset: number, append: boolean) => {
    if (append) {
      setIsLoadingMore(true);
    } else {
      setIsLoading(true);
    }
    setErrorMsg(null);

    try {
      const data = await fetchBrazilianCatalog(nextOffset, 60);
      setItems((prev) => {
        if (!append) return data.items;
        const existingIds = new Set(prev.map((p) => p.id));
        const merged = [...prev];
        for (const item of data.items) {
          if (!existingIds.has(item.id)) {
            merged.push(item);
          }
        }
        return merged;
      });
      setHasMore(data.hasMore);
      setOffset(nextOffset);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Não foi possível carregar o catálogo.');
    } finally {
      setIsLoading(false);
      setIsLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    void loadCatalog(0, false);
  }, [loadCatalog]);

  const filteredItems = useMemo(() => {
    switch (activeFilter) {
      case 'popular':
        return [...items].sort((a, b) => b.viewers - a.viewers);
      case 'new':
        return items.filter((s) => s.isNew);
      case 'mobile':
        return items.filter((s) => s.isMobile);
      case 'interactive':
        return items.filter((s) => s.isLovense);
      default:
        return items;
    }
  }, [items, activeFilter]);

  return (
    <div className="min-h-full w-full bg-zinc-950 text-zinc-100 flex flex-col">
      {/* Sticky Catalog Header */}
      <header className="sticky top-0 z-30 bg-zinc-950/92 backdrop-blur-md border-b border-zinc-800/80">
        <div className="max-w-[1440px] mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={onBackToFeed}
              className="btn-neon-glass inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] rounded-lg bg-zinc-900/90 hover:bg-zinc-800 text-zinc-100 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Voltar à Live</span>
            </button>

            <div className="flex items-center gap-2 min-w-0">
              <BrandLogo className="h-[20px] sm:h-[24px]" />
              <span aria-hidden="true" className="text-zinc-600 hidden sm:inline">·</span>
              <span className="hidden sm:inline text-xs sm:text-sm font-medium text-rose-400 truncate">
                Brasileiras ao Vivo
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadCatalog(0, false)}
              disabled={isLoading}
              aria-label="Atualizar catálogo"
              className="btn-neon-glass inline-flex items-center justify-center w-9 h-9 min-w-[38px] min-h-[38px] rounded-lg bg-zinc-900/90 hover:bg-zinc-800 text-zinc-300 hover:text-white cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>

            {!isSubscribed && (
              <button
                type="button"
                onClick={onOpenSubscribe}
                className="btn-neon-rose inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] rounded-lg text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Crown className="w-3.5 h-3.5" />
                Assinar
              </button>
            )}
          </div>
        </div>

        {/* Filter Chips */}
        <div className="max-w-[1440px] mx-auto px-3 sm:px-6 pb-3 pt-1 flex items-center gap-2 overflow-x-auto no-scrollbar">
          {FILTER_OPTIONS.map((opt) => {
            const active = activeFilter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setActiveFilter(opt.id)}
                className={`px-3.5 py-1.5 min-h-[34px] rounded-full text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'btn-neon-rose text-white'
                    : 'btn-neon-glass bg-zinc-900/80 text-zinc-300 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </header>

      {/* Catalog Content */}
      <main className="animate-section-enter flex-1 w-full max-w-[1440px] mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-5">
        {/* Heading Row */}
        <div>
          <h1 className="text-lg sm:text-xl font-bold font-display text-white tracking-tight">
            Cams Brasileiras ao Vivo
          </h1>
          <p className="text-xs text-zinc-400 mt-0.5">
            Clique em qualquer transmissão para abrir e assistir ao vivo no player.
          </p>
        </div>

        {/* Error State */}
        {errorMsg && (
          <div className="p-4 rounded-xl bg-rose-950/50 border border-rose-500/40 text-xs text-rose-200 flex items-center justify-between gap-3">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => void loadCatalog(0, false)}
              className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold shrink-0 cursor-pointer"
            >
              Tentar novamente
            </button>
          </div>
        )}

        {/* Loading Skeleton Grid */}
        {isLoading ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4">
            {Array.from({ length: 15 }).map((_, idx) => (
              <div
                key={idx}
                className="aspect-[4/3] rounded-xl bg-zinc-900 border border-zinc-800/70 animate-pulse"
              />
            ))}
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="py-16 text-center space-y-3 rounded-2xl border border-zinc-800/70 bg-zinc-900/30">
            <Radio className="w-10 h-10 text-zinc-700 mx-auto" />
            <p className="text-sm font-medium text-zinc-300">
              Nenhuma transmissão encontrada para este filtro.
            </p>
            <button
              type="button"
              onClick={() => setActiveFilter('all')}
              className="px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-white transition-colors cursor-pointer"
            >
              Mostrar todas as brasileiras
            </button>
          </div>
        ) : (
          <>
            {/* Responsive Catalog Grid */}
            <div className="catalog-stagger grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4">
              {filteredItems.map((stream) => (
                <CatalogCard
                  key={stream.id}
                  stream={stream}
                  isCurrent={stream.id === currentStreamId}
                  onSelect={onSelectStream}
                />
              ))}
            </div>

            {/* Load More Button */}
            {hasMore && (
              <div className="flex justify-center pt-3 pb-6">
                <button
                  type="button"
                  disabled={isLoadingMore}
                  onClick={() => void loadCatalog(offset + 80, true)}
                  className="btn-neon-rose btn-neon-float inline-flex items-center gap-2 px-6 py-3 min-h-[44px] rounded-xl text-sm font-semibold text-white cursor-pointer disabled:opacity-50"
                >
                  {isLoadingMore ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-rose-400" />
                      Carregando mais...
                    </>
                  ) : (
                    'Carregar mais brasileiras'
                  )}
                </button>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
};
