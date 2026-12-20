import cookieParser from 'cookie-parser';
import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import firebaseConfig from './firebase-applet-config.json' with { type: 'json' };
import { store } from './server/store.ts';
import type { LiveComment, StreamItem, SubscriptionInterval } from './src/shared/types.ts';

dotenv.config();

const PORT = 3000;
const VISITOR_COOKIE_NAME = 'vl_visitor';

// In-memory cryptographic fallback secrets (never hardcoded literals)
const VISITOR_TOKEN_SECRET =
  process.env.VISITOR_TOKEN_SECRET || crypto.randomBytes(32).toString('hex');
const PAYMENT_WEBHOOK_SECRET =
  process.env.PAYMENT_WEBHOOK_SECRET || crypto.randomBytes(32).toString('hex');

// Initialize firebase-admin strictly for verifyIdToken (works on Starter Tier without IAM)
const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

const FALLBACK_IMAGES = [
  '/src/assets/images/stream_stage_velvet_1796366604073.jpg',
  '/src/assets/images/stream_stage_studio_1796366604049.jpg',
  '/src/assets/images/stream_stage_atelier_1796366605804.jpg',
  '/src/assets/images/stream_stage_neon_1796366605994.jpg',
  '/src/assets/images/stream_stage_lounge_1796366607073.jpg',
];

const CURATED_FALLBACK_STREAMS: StreamItem[] = [
  {
    id: 'st_camila_velvet',
    username: 'camila_velvet',
    displayName: 'Camila Velvet',
    title: 'Acoustic Lounge & Late Night Session',
    category: 'Música & Lounge',
    viewers: 2840,
    isLive: true,
    stripchatEmbedUrl: 'https://stripchat.com/embed/camila_velvet',
    previewImage: FALLBACK_IMAGES[0],
    tags: ['Ao Vivo', 'HD 60fps', 'VIP Lounge'],
  },
  {
    id: 'st_sofia_beats',
    username: 'sofia_beats',
    displayName: 'Sofia Beats',
    title: 'Deep House Live Set — Estúdio Privado',
    category: 'DJ & Eletrônica',
    viewers: 1920,
    isLive: true,
    stripchatEmbedUrl: 'https://stripchat.com/embed/sofia_beats',
    previewImage: FALLBACK_IMAGES[1],
    tags: ['Ao Vivo', 'Studio Set', 'Interativo'],
  },
  {
    id: 'st_clara_atelier',
    username: 'clara_atelier',
    displayName: 'Clara Atelier',
    title: 'Sunset Loft Movement & Conversa Aberta',
    category: 'Performance',
    viewers: 1540,
    isLive: true,
    stripchatEmbedUrl: 'https://stripchat.com/embed/clara_atelier',
    previewImage: FALLBACK_IMAGES[2],
    tags: ['Ao Vivo', 'Golden Hour', 'HD'],
  },
  {
    id: 'st_rafael_midnight',
    username: 'rafael_midnight',
    displayName: 'Rafael Midnight',
    title: 'Late Night Talk & Q&A Exclusivo',
    category: 'Talk Show',
    viewers: 1185,
    isLive: true,
    stripchatEmbedUrl: 'https://stripchat.com/embed/rafael_midnight',
    previewImage: FALLBACK_IMAGES[3],
    tags: ['Ao Vivo', 'Chat Ativo', 'Estúdio'],
  },
  {
    id: 'st_valentina_sky',
    username: 'valentina_sky',
    displayName: 'Valentina Sky',
    title: 'Rooftop Penthouse Afterhours',
    category: 'Lifestyle',
    viewers: 3410,
    isLive: true,
    stripchatEmbedUrl: 'https://stripchat.com/embed/valentina_sky',
    previewImage: FALLBACK_IMAGES[4],
    tags: ['Ao Vivo', 'Rooftop', '4K'],
  },
  {
    id: 'st_luna_noir',
    username: 'luna_noir',
    displayName: 'Luna Noir',
    title: 'Velvet Room Showcase — Sessão Especial',
    category: 'Lounge VIP',
    viewers: 2110,
    isLive: true,
    stripchatEmbedUrl: 'https://stripchat.com/embed/luna_noir',
    previewImage: FALLBACK_IMAGES[0],
    tags: ['Ao Vivo', 'Especial', 'HD'],
  },
  {
    id: 'st_marina_pulse',
    username: 'marina_pulse',
    displayName: 'Marina Pulse',
    title: 'Synthwave & Vinyl Live Mixing',
    category: 'DJ & Eletrônica',
    viewers: 1690,
    isLive: true,
    stripchatEmbedUrl: 'https://stripchat.com/embed/marina_pulse',
    previewImage: FALLBACK_IMAGES[1],
    tags: ['Ao Vivo', 'Vinyl', 'Estéreo'],
  },
  {
    id: 'st_helena_gold',
    username: 'helena_gold',
    displayName: 'Helena Gold',
    title: 'Ensaio Contemporâneo no Ateliê',
    category: 'Arte & Dança',
    viewers: 1320,
    isLive: true,
    stripchatEmbedUrl: 'https://stripchat.com/embed/helena_gold',
    previewImage: FALLBACK_IMAGES[2],
    tags: ['Ao Vivo', 'Ateliê', 'HD'],
  },
  {
    id: 'st_diego_after',
    username: 'diego_after',
    displayName: 'Diego Afterhours',
    title: 'Sessão Acústica & Bastidores',
    category: 'Talk Show',
    viewers: 940,
    isLive: true,
    stripchatEmbedUrl: 'https://stripchat.com/embed/diego_after',
    previewImage: FALLBACK_IMAGES[3],
    tags: ['Ao Vivo', 'Bastidores', 'HD'],
  },
  {
    id: 'st_aurora_prime',
    username: 'aurora_prime',
    displayName: 'Aurora Prime',
    title: 'Skyline Lounge — Edição Limitada',
    category: 'Lifestyle',
    viewers: 2760,
    isLive: true,
    stripchatEmbedUrl: 'https://stripchat.com/embed/aurora_prime',
    previewImage: FALLBACK_IMAGES[4],
    tags: ['Ao Vivo', 'Skyline', 'VIP'],
  },
  {
    id: 'st_bianca_soul',
    username: 'bianca_soul',
    displayName: 'Bianca Soul',
    title: 'Jazz & Soul Midnight Set',
    category: 'Música & Lounge',
    viewers: 1850,
    isLive: true,
    stripchatEmbedUrl: 'https://stripchat.com/embed/bianca_soul',
    previewImage: FALLBACK_IMAGES[0],
    tags: ['Ao Vivo', 'Jazz', 'HD'],
  },
  {
    id: 'st_nina_electro',
    username: 'nina_electro',
    displayName: 'Nina Electro',
    title: 'Modular Synth Jam Ao Vivo',
    category: 'DJ & Eletrônica',
    viewers: 1475,
    isLive: true,
    stripchatEmbedUrl: 'https://stripchat.com/embed/nina_electro',
    previewImage: FALLBACK_IMAGES[1],
    tags: ['Ao Vivo', 'Synth', '60fps'],
  },
  {
    id: 'st_lara_studio',
    username: 'lara_studio',
    displayName: 'Lara Studio',
    title: 'Expressão Corporal & Luz Natural',
    category: 'Performance',
    viewers: 1120,
    isLive: true,
    stripchatEmbedUrl: 'https://stripchat.com/embed/lara_studio',
    previewImage: FALLBACK_IMAGES[2],
    tags: ['Ao Vivo', 'Loft', 'HD'],
  },
  {
    id: 'st_isabela_lux',
    username: 'isabela_lux',
    displayName: 'Isabela Lux',
    title: 'Penthouse Live & Bate-Papo',
    category: 'Lifestyle',
    viewers: 3090,
    isLive: true,
    stripchatEmbedUrl: 'https://stripchat.com/embed/isabela_lux',
    previewImage: FALLBACK_IMAGES[4],
    tags: ['Ao Vivo', 'Penthouse', 'VIP'],
  },
];

function signVisitorId(visitorId: string): string {
  const sig = crypto
    .createHmac('sha256', VISITOR_TOKEN_SECRET)
    .update(visitorId)
    .digest('hex');
  return `${visitorId}.${sig}`;
}

function verifySignedVisitorToken(rawToken: string | undefined): string | null {
  if (!rawToken || typeof rawToken !== 'string') return null;
  const parts = rawToken.split('.');
  if (parts.length !== 2) return null;
  const [visitorId, sig] = parts;
  if (!/^[a-zA-Z0-9_\-]{6,64}$/.test(visitorId) || !/^[a-f0-9]{64}$/.test(sig)) {
    return null;
  }
  const expectedSig = crypto
    .createHmac('sha256', VISITOR_TOKEN_SECRET)
    .update(visitorId)
    .digest('hex');
  const a = Buffer.from(sig, 'hex');
  const b = Buffer.from(expectedSig, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  return visitorId;
}

function signWebhookPayload(rawPayload: string): string {
  return crypto
    .createHmac('sha256', PAYMENT_WEBHOOK_SECRET)
    .update(rawPayload)
    .digest('hex');
}

function verifyWebhookSignature(rawPayload: string, signatureHeader: string | undefined): boolean {
  if (!signatureHeader || typeof signatureHeader !== 'string') return false;
  const cleanSig = signatureHeader.replace(/^sha256=/i, '').trim();
  if (!/^[a-f0-9]{64}$/i.test(cleanSig)) return false;
  const expected = signWebhookPayload(rawPayload);
  const a = Buffer.from(cleanSig, 'hex');
  const b = Buffer.from(expected, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function setVisitorCookie(req: express.Request, res: express.Response, signedToken: string) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [
    `${VISITOR_COOKIE_NAME}=${encodeURIComponent(signedToken)}`,
    'Path=/',
    'Max-Age=31536000',
    'HttpOnly',
  ];
  if (isHttps) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function isDevPreviewRequest(req: express.Request): boolean {
  const candidates = [
    req.headers['x-forwarded-host'],
    req.headers.host,
    req.headers.origin,
    req.headers.referer,
  ]
    .filter((v): v is string => typeof v === 'string')
    .join(' ')
    .toLowerCase();

  if (!candidates || candidates.includes('ais-pre-')) {
    return false;
  }

  return (
    candidates.includes('ais-dev-') ||
    candidates.includes('localhost') ||
    candidates.includes('127.0.0.1')
  );
}

async function resolveCallerIdentity(
  req: express.Request,
  res: express.Response
): Promise<{
  actorId: string;
  actorType: 'user' | 'visitor';
  userId?: string;
  email?: string;
  emailVerified?: boolean;
  displayName?: string;
  visitorId?: string;
  visitorToken?: string;
  decodedToken?: DecodedIdToken;
}> {
  // 1. Check Bearer Firebase ID Token
  let decodedToken: DecodedIdToken | undefined;
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const idToken = authHeader.slice(7).trim();
    if (idToken.length > 20) {
      try {
        decodedToken = await adminAuth.verifyIdToken(idToken);
      } catch (err) {
        console.warn('Invalid Firebase ID token presented:', err instanceof Error ? err.message : err);
      }
    }
  }

  // 2. Resolve persistent visitor token from HttpOnly cookie or header
  const cookieToken = req.cookies?.[VISITOR_COOKIE_NAME] as string | undefined;
  const headerToken = req.headers['x-visitor-token'] as string | undefined;
  let visitorId =
    verifySignedVisitorToken(cookieToken) ?? verifySignedVisitorToken(headerToken);
  let visitorToken = visitorId ? signVisitorId(visitorId) : undefined;

  if (!visitorId) {
    visitorId = `vis_${crypto.randomBytes(12).toString('hex')}`;
    visitorToken = signVisitorId(visitorId);
  }

  // Always refresh HttpOnly Partitioned cookie so persistence holds across reloads/restarts
  setVisitorCookie(req, res, visitorToken!);

  if (decodedToken?.uid) {
    const resolved = store.resolveActorKey({ uid: decodedToken.uid, visitorId });
    return {
      actorId: resolved.actorId,
      actorType: resolved.actorType,
      userId: decodedToken.uid,
      email: decodedToken.email,
      emailVerified: Boolean(decodedToken.email_verified),
      displayName: typeof decodedToken.name === 'string' ? decodedToken.name : undefined,
      visitorId,
      visitorToken,
      decodedToken,
    };
  }

  const resolved = store.resolveActorKey({ visitorId });
  return {
    actorId: resolved.actorId,
    actorType: resolved.actorType,
    visitorId,
    visitorToken,
  };
}

async function requireAdmin(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Autenticação administrativa necessária.' });
    return;
  }
  const idToken = authHeader.slice(7).trim();
  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    if (!decoded.email_verified || !store.isAdminEmail(decoded.email, decoded.uid)) {
      res.status(403).json({ error: 'Permissão administrativa negada.' });
      return;
    }
    (req as express.Request & { adminUser?: DecodedIdToken }).adminUser = decoded;
    next();
  } catch {
    res.status(401).json({ error: 'Token administrativo inválido ou expirado.' });
  }
}

interface StripchatApiModel {
  id?: number | string;
  username?: string;
  name?: string;
  country?: string;
  modelsCountry?: string;
  status?: string;
  broadcastGender?: string;
  viewersCount?: number;
  snapshotTimestamp?: string | number;
  snapshotUrl?: string;
  previewUrl?: string;
  previewUrlThumbBig?: string;
  previewUrlThumbSmall?: string;
  avatarUrl?: string;
  hlsPlaylist?: string;
  broadcastHD?: boolean;
  isHd?: boolean;
  isMobile?: boolean;
  isNew?: boolean;
  isLovense?: boolean;
  isLive?: boolean;
  isOnline?: boolean;
  stream?: {
    url?: string;
    urls?: {
      abr?: string;
      '480p'?: string;
      '240p'?: string;
      original?: string;
    };
  };
}

let cachedBrStreams: { fetchedAt: number; items: StreamItem[] } | null = null;
let inflightStreamsFetch: Promise<StreamItem[]> | null = null;

async function refreshStripchatStreams(): Promise<StreamItem[]> {
  if (inflightStreamsFetch) {
    return inflightStreamsFetch;
  }

  inflightStreamsFetch = (async () => {
    try {
      const seen = new Map<string, StripchatApiModel>();

      // Primary live feed: live Brazilian girls with verified saawsedge HLS streams
      const primaryController = new AbortController();
      const primaryTimer = setTimeout(() => primaryController.abort(), 3500);
      try {
        const resp = await fetch(
          'https://go.myavlive.com/api/models?modelsCountry=br&limit=100&strict=true&tag=girls',
          {
            signal: primaryController.signal,
            headers: {
              Accept: 'application/json',
              'Accept-Language': 'pt-BR,pt;q=0.9',
              'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36',
            },
          }
        );
        if (resp.ok) {
          const data = (await resp.json()) as { models?: StripchatApiModel[] };
          if (Array.isArray(data?.models)) {
            for (const m of data.models) {
              const countryCode = (m.modelsCountry || m.country || '').toLowerCase();
              if (
                typeof m.username === 'string' &&
                /^[a-zA-Z0-9_\-]+$/.test(m.username) &&
                countryCode === 'br' &&
                m.status === 'public' &&
                m.stream?.url &&
                !seen.has(m.username)
              ) {
                seen.set(m.username, m);
              }
            }
          }
        }
      } catch {
        // Fall through to br.stripchat.com front endpoint if primary times out
      } finally {
        clearTimeout(primaryTimer);
      }

      // Only query secondary pages if primary returned fewer than 10 live Brazilian public models
      if (seen.size < 10) {
        const offsets = [0, 40, 80];
        await Promise.all(
          offsets.map(async (offset) => {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 2500);
            try {
              const resp = await fetch(
                `https://br.stripchat.com/api/front/models?limit=40&offset=${offset}&primaryTag=girls`,
                {
                  signal: controller.signal,
                  headers: {
                    Accept: 'application/json',
                    'Accept-Language': 'pt-BR,pt;q=0.9',
                    Referer: 'https://br.stripchat.com/girls/more',
                    'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36',
                  },
                }
              );
              if (!resp.ok) return;
              const data = (await resp.json()) as { models?: StripchatApiModel[] };
              if (!Array.isArray(data?.models)) return;

              for (const m of data.models) {
                if (
                  typeof m.username === 'string' &&
                  /^[a-zA-Z0-9_\-]+$/.test(m.username) &&
                  m.country?.toLowerCase() === 'br' &&
                  m.status === 'public' &&
                  m.isLive === true &&
                  m.isOnline === true &&
                  !seen.has(m.username)
                ) {
                  seen.set(m.username, m);
                }
              }
            } catch {
              // Ignore single-page timeout
            } finally {
              clearTimeout(timer);
            }
          })
        );
      }

      const brModels = Array.from(seen.values());
      if (brModels.length === 0) {
        return cachedBrStreams?.items ?? CURATED_FALLBACK_STREAMS;
      }

    const nowSec = Math.floor(Date.now() / 1000);
    const items: StreamItem[] = brModels.map((m, idx) => {
      const username = m.username!;
      const modelId = m.id !== undefined ? String(m.id) : undefined;
      const ts = m.snapshotTimestamp ? String(m.snapshotTimestamp) : String(nowSec);
      const liveSnapshot =
        m.snapshotUrl ||
        (modelId
          ? `https://img.doppiocdn.com/thumbs/${ts}/${modelId}`
          : FALLBACK_IMAGES[idx % FALLBACK_IMAGES.length]);
      const fallbackThumb =
        m.previewUrlThumbBig ||
        m.previewUrlThumbSmall ||
        m.previewUrl ||
        m.avatarUrl ||
        FALLBACK_IMAGES[idx % FALLBACK_IMAGES.length];

      const primaryHls =
        m.stream?.urls?.['480p'] ||
        m.stream?.url ||
        m.stream?.urls?.original ||
        m.hlsPlaylist ||
        (modelId ? `https://edge-hls.saawsedge.com/hls/${modelId}/master/${modelId}_480p.m3u8` : undefined);
      const fallbackHls =
        m.stream?.urls?.['240p'] ||
        m.stream?.urls?.abr ||
        (modelId ? `https://edge-hls.saawsedge.com/hls/${modelId}/master/${modelId}.m3u8` : undefined);

      const statusLabel =
        m.status === 'public'
          ? 'Pública'
          : m.status === 'p2p'
            ? 'Privado P2P'
            : m.status === 'groupShow'
              ? 'Show em Grupo'
              : 'Ao Vivo';

      const widgetUrl = `https://creative.myavlive.com/widgets/v4/Universal?modelsList=${encodeURIComponent(username)}&strict=true&gridRows=1&gridColumns=1&autoplay=all&autoplayForce=true&player=hls&hideTitle=true&hideButton=true&hideLiveBadge=true&hideModelName=true&thumbFit=cover`;

      return {
        id: `sc_br_${modelId ?? username}`,
        modelId,
        username,
        displayName: m.name || username,
        title: `Transmissão Brasileira ao Vivo · ${username}`,
        category: m.broadcastGender === 'group' ? 'Grupo · Brasil' : 'Brasil · Ao Vivo',
        country: 'br',
        viewers: typeof m.viewersCount === 'number' ? m.viewersCount : 0,
        isLive: true,
        stripchatEmbedUrl: widgetUrl,
        stripchatRoomUrl: `https://br.stripchat.com/${encodeURIComponent(username)}`,
        previewImage: liveSnapshot,
        fallbackPreviewImage: fallbackThumb,
        hlsPlaylist: primaryHls,
        hlsFallbackPlaylist: fallbackHls,
        tags: ['Brasil', m.broadcastHD || m.isHd ? 'HD' : 'Ao Vivo', statusLabel],
      };
    });

      cachedBrStreams = { fetchedAt: Date.now(), items };
      return items;
    } catch {
      return cachedBrStreams?.items ?? CURATED_FALLBACK_STREAMS;
    } finally {
      inflightStreamsFetch = null;
    }
  })();

  return inflightStreamsFetch;
}

async function fetchStripchatStreams(): Promise<StreamItem[]> {
  if (cachedBrStreams) {
    // Stale-while-revalidate: serve immediately and refresh in background after 45s
    if (Date.now() - cachedBrStreams.fetchedAt > 45_000) {
      void refreshStripchatStreams();
    }
    return cachedBrStreams.items;
  }
  return refreshStripchatStreams();
}

const cachedCatalogPages = new Map<
  number,
  { fetchedAt: number; items: StreamItem[]; total: number; hasMore: boolean }
>();

function mapModelToStreamItem(m: StripchatApiModel, idx: number, nowSec: number): StreamItem {
  const username = m.username!;
  const modelId = m.id !== undefined ? String(m.id) : undefined;
  const ts = m.snapshotTimestamp ? String(m.snapshotTimestamp) : String(nowSec);
  const liveSnapshot =
    m.snapshotUrl ||
    (modelId
      ? `https://img.doppiocdn.com/thumbs/${ts}/${modelId}`
      : FALLBACK_IMAGES[idx % FALLBACK_IMAGES.length]);
  const fallbackThumb =
    m.previewUrlThumbBig ||
    m.previewUrlThumbSmall ||
    m.previewUrl ||
    m.avatarUrl ||
    FALLBACK_IMAGES[idx % FALLBACK_IMAGES.length];

  const primaryHls =
    m.stream?.urls?.['480p'] ||
    m.stream?.url ||
    m.stream?.urls?.original ||
    (modelId
      ? `https://edge-hls.saawsedge.com/hls/${modelId}/master/${modelId}_480p.m3u8`
      : m.hlsPlaylist);
  const fallbackHls =
    m.stream?.urls?.['240p'] ||
    m.stream?.urls?.abr ||
    (modelId ? `https://edge-hls.saawsedge.com/hls/${modelId}/master/${modelId}.m3u8` : undefined);

  const isHd = Boolean(m.broadcastHD || m.isHd);
  const isMobile = Boolean(m.isMobile);
  const isNew = Boolean(m.isNew);
  const isLovense = Boolean(m.isLovense);

  const statusLabel =
    m.status === 'public'
      ? 'Pública'
      : m.status === 'p2p'
        ? 'Privado P2P'
        : m.status === 'groupShow'
          ? 'Show em Grupo'
          : 'Ao Vivo';

  const tags = ['Brasil', isHd ? 'HD' : 'Ao Vivo'];
  if (isNew) tags.push('Novata');
  else tags.push(statusLabel);

  return {
    id: `sc_br_${modelId ?? username}`,
    modelId,
    username,
    displayName: m.name || username,
    title: `Transmissão Brasileira ao Vivo · ${username}`,
    category: m.broadcastGender === 'group' ? 'Grupo · Brasil' : 'Brasileiras · Ao Vivo',
    country: 'br',
    viewers: typeof m.viewersCount === 'number' ? m.viewersCount : 0,
    isLive: true,
    stripchatEmbedUrl: '',
    previewImage: liveSnapshot,
    fallbackPreviewImage: fallbackThumb,
    hlsPlaylist: primaryHls,
    hlsFallbackPlaylist: fallbackHls,
    tags,
    isHd,
    isMobile,
    isNew,
    isLovense,
  };
}

async function fetchBrazilianCatalog(offset = 0, limit = 60): Promise<{
  items: StreamItem[];
  total: number;
  hasMore: boolean;
}> {
  const safeOffset = Math.max(0, Math.min(600, Math.floor(offset)));
  const safeLimit = Math.max(12, Math.min(60, Math.floor(limit)));
  const cached = cachedCatalogPages.get(safeOffset);
  if (cached && Date.now() - cached.fetchedAt < 30_000) {
    return { items: cached.items, total: cached.total, hasMore: cached.hasMore };
  }

  const seen = new Map<string, StripchatApiModel>();
  let totalFiltered = 0;

  // Fetch directly from the exact endpoint backing https://br.stripchat.com/girls/brazilian
  const batchOffsets = [safeOffset, safeOffset + 40];
  await Promise.all(
    batchOffsets.map(async (pageOffset) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      try {
        const resp = await fetch(
          `https://br.stripchat.com/api/front/models?limit=40&offset=${pageOffset}&primaryTag=girls&parentTag=brazilian`,
          {
            signal: controller.signal,
            headers: {
              Accept: 'application/json',
              'Accept-Language': 'pt-BR,pt;q=0.9',
              Referer: 'https://br.stripchat.com/girls/brazilian',
              'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36',
            },
          }
        );
        if (!resp.ok) return;
        const data = (await resp.json()) as {
          models?: StripchatApiModel[];
          filteredCount?: number;
        };
        if (typeof data?.filteredCount === 'number' && data.filteredCount > totalFiltered) {
          totalFiltered = data.filteredCount;
        }
        if (!Array.isArray(data?.models)) return;
        for (const m of data.models) {
          if (
            typeof m.username === 'string' &&
            /^[a-zA-Z0-9_\-]+$/.test(m.username) &&
            m.status === 'public' &&
            m.isLive === true &&
            m.isOnline === true &&
            m.id !== undefined &&
            !seen.has(m.username)
          ) {
            seen.set(m.username, m);
          }
        }
      } catch {
        // Ignore single batch error
      } finally {
        clearTimeout(timer);
      }
    })
  );

  // Fallback to go.myavlive.com if Stripchat front API returned nothing
  if (seen.size === 0 && safeOffset === 0) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const resp = await fetch(
        'https://go.myavlive.com/api/models?tag=girls/brazilian&limit=100&strict=true',
        {
          signal: controller.signal,
          headers: {
            Accept: 'application/json',
            'Accept-Language': 'pt-BR,pt;q=0.9',
            'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36',
          },
        }
      );
      if (resp.ok) {
        const data = (await resp.json()) as { models?: StripchatApiModel[] };
        for (const m of data?.models ?? []) {
          if (
            typeof m.username === 'string' &&
            /^[a-zA-Z0-9_\-]+$/.test(m.username) &&
            m.status === 'public' &&
            m.stream?.url &&
            !seen.has(m.username)
          ) {
            seen.set(m.username, m);
          }
        }
      }
    } catch {
      // Fallback handled below
    } finally {
      clearTimeout(timer);
    }
  }

  const models = Array.from(seen.values());
  if (models.length === 0) {
    const fallbackItems = cached?.items ?? (safeOffset === 0 ? await fetchStripchatStreams() : []);
    return {
      items: fallbackItems,
      total: fallbackItems.length,
      hasMore: false,
    };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const items = models.slice(0, safeLimit).map((m, idx) => mapModelToStreamItem(m, idx, nowSec));
  const total = Math.max(totalFiltered, safeOffset + items.length);
  const hasMore = safeOffset + 80 < Math.min(totalFiltered || 0, 480);

  cachedCatalogPages.set(safeOffset, {
    fetchedAt: Date.now(),
    items,
    total,
    hasMore,
  });

  return { items, total, hasMore };
}

interface StripchatChatMessage {
  id?: number | string;
  type?: string;
  isDeleted?: boolean;
  createdAt?: string;
  userData?: {
    username?: string;
    isModel?: boolean;
  };
  details?: {
    body?: string;
    amount?: number;
    isAnonymous?: boolean;
    goal?: number;
    lovenseDetails?: {
      detail?: {
        name?: string;
        amount?: string | number;
        time?: number;
      };
      clientUserInfo?: {
        username?: string;
      };
    };
  };
}

const cachedRoomComments = new Map<string, { fetchedAt: number; comments: LiveComment[] }>();

async function fetchStripchatRoomComments(modelId: string): Promise<LiveComment[]> {
  const cached = cachedRoomComments.get(modelId);
  if (cached && Date.now() - cached.fetchedAt < 3500) {
    return cached.comments;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const resp = await fetch(`https://br.stripchat.com/api/front/v2/models/${modelId}/chat`, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'Accept-Language': 'pt-BR,pt;q=0.9',
        Referer: 'https://br.stripchat.com/',
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36',
      },
    });
    if (!resp.ok) {
      return cached?.comments ?? [];
    }

    const data = (await resp.json()) as { messages?: StripchatChatMessage[] };
    const rawList = Array.isArray(data?.messages) ? data.messages : [];
    const comments: LiveComment[] = [];

    for (const msg of rawList) {
      if (msg.isDeleted) continue;
      const id = String(msg.id ?? `${Date.now()}_${comments.length}`);
      const createdAt = msg.createdAt || new Date().toISOString();
      const isModel = Boolean(msg.userData?.isModel);

      if (msg.type === 'text') {
        const body = msg.details?.body?.trim();
        if (!body) continue;
        comments.push({
          id,
          type: 'text',
          author: msg.userData?.username || 'Visitante',
          isModel,
          body,
          createdAt,
        });
      } else if (msg.type === 'tip') {
        const amount = typeof msg.details?.amount === 'number' ? msg.details.amount : undefined;
        const extraBody = msg.details?.body?.trim();
        const author = msg.details?.isAnonymous
          ? 'Anônimo'
          : msg.userData?.username || 'Apoiador';
        comments.push({
          id,
          type: 'tip',
          author,
          isModel: false,
          tokens: amount,
          body: extraBody || (amount ? `enviou ${amount} tokens` : 'enviou uma gorjeta'),
          createdAt,
        });
      } else if (msg.type === 'lovense') {
        const detail = msg.details?.lovenseDetails?.detail;
        const sender =
          msg.details?.lovenseDetails?.clientUserInfo?.username ||
          detail?.name ||
          'Apoiador';
        const amount = detail?.amount !== undefined ? Number(detail.amount) : undefined;
        const secs = detail?.time;
        comments.push({
          id,
          type: 'lovense',
          author: sender,
          isModel: false,
          tokens: Number.isFinite(amount) ? amount : undefined,
          body: secs ? `ativou vibração por ${secs}s` : 'ativou vibração',
          createdAt,
        });
      } else if (msg.type === 'goal' || msg.type === 'thresholdGoal') {
        const body = msg.details?.body?.trim();
        if (!body) continue;
        comments.push({
          id,
          type: 'goal',
          author: msg.userData?.username || 'Meta da sala',
          isModel: true,
          tokens: typeof msg.details?.goal === 'number' ? msg.details.goal : undefined,
          body: `Meta: ${body}`,
          createdAt,
        });
      }
    }

    const latest = comments.slice(-30);
    cachedRoomComments.set(modelId, { fetchedAt: Date.now(), comments: latest });
    return latest;
  } catch {
    return cached?.comments ?? [];
  } finally {
    clearTimeout(timer);
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(cookieParser());

  // Webhook route captures raw body for exact HMAC verification
  app.post(
    '/api/webhooks/payment',
    express.raw({ type: 'application/json', limit: '256kb' }),
    async (req, res) => {
      try {
        const rawBody = Buffer.isBuffer(req.body)
          ? req.body.toString('utf-8')
          : JSON.stringify(req.body ?? {});
        const signature = req.headers['x-webhook-signature'] as string | undefined;

        if (!verifyWebhookSignature(rawBody, signature)) {
          res.status(401).json({ error: 'Assinatura de webhook inválida.' });
          return;
        }

        const payload = JSON.parse(rawBody) as {
          event?: string;
          orderId?: string;
          transactionId?: string;
          gateway?: string;
        };

        if (payload.event !== 'payment.succeeded' || !payload.orderId || !payload.transactionId) {
          res.status(400).json({ error: 'Payload de webhook inválido.' });
          return;
        }

        const subscription = await store.activateSubscriptionFromWebhook({
          orderId: payload.orderId,
          transactionId: payload.transactionId,
          gateway: payload.gateway || 'stripay_gateway',
        });

        res.json({ received: true, subscription });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Erro ao processar webhook.',
        });
      }
    }
  );

  app.use(express.json({ limit: '256kb' }));

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Live stream feed metadata
  app.get('/api/streams', async (_req, res) => {
    const streams = await fetchStripchatStreams();
    res.json({ streams });
  });

  // Live Brazilian girls catalog (mirrors https://br.stripchat.com/girls/brazilian)
  app.get('/api/catalog/brazilian', async (req, res) => {
    try {
      const offsetRaw = Number(req.query.offset ?? 0);
      const limitRaw = Number(req.query.limit ?? 60);
      const offset = Number.isFinite(offsetRaw) ? offsetRaw : 0;
      const limit = Number.isFinite(limitRaw) ? limitRaw : 60;
      const catalog = await fetchBrazilianCatalog(offset, limit);
      res.json(catalog);
    } catch {
      res.status(500).json({ error: 'Erro ao carregar catálogo brasileiro.' });
    }
  });

  // Live chat comments for a specific stream room
  app.get('/api/streams/:modelId/chat', async (req, res) => {
    const modelId = req.params.modelId;
    if (!/^\d{1,20}$/.test(modelId)) {
      res.status(400).json({ error: 'modelId inválido.' });
      return;
    }
    const comments = await fetchStripchatRoomComments(modelId);
    res.json({ comments });
  });

  // Get authoritative access status (checks expiration, limits, and active subscription)
  app.get('/api/access/status', async (req, res) => {
    try {
      const caller = await resolveCallerIdentity(req, res);
      if (req.query.previewReset === '1' && isDevPreviewRequest(req)) {
        await store.resetActorConsumption(caller.actorId);
      }
      const state = await store.getStatus(caller);
      res.json({ ...state, visitorToken: caller.visitorToken });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Erro ao consultar status de acesso.',
      });
    }
  });

  // Link anonymous visitor consumption & sync Firestore record upon login
  app.post('/api/access/link', async (req, res) => {
    try {
      const caller = await resolveCallerIdentity(req, res);
      if (!caller.userId) {
        res.status(401).json({ error: 'Usuário não autenticado.' });
        return;
      }

      const body = req.body as {
        previewReset?: boolean;
        firestoreRecord?: {
          accumulatedSeconds?: number;
          scrollCount?: number;
          status?: string;
          startedAt?: string;
        };
      };

      const allowPreviewReset = Boolean(body?.previewReset) && isDevPreviewRequest(req);
      if (allowPreviewReset) {
        if (caller.visitorId) {
          await store.resetActorConsumption(caller.visitorId);
        }
        await store.resetActorConsumption(caller.userId);
      }

      const state = await store.linkVisitorToUser({
        visitorId: caller.visitorId,
        userId: caller.userId,
        email: caller.email,
        displayName: caller.displayName,
        firestoreRecord: allowPreviewReset ? undefined : body?.firestoreRecord,
      });

      res.json({ ...state, visitorToken: caller.visitorToken });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Erro ao vincular sessão.',
      });
    }
  });

  // Atomic playback time tick
  app.post('/api/access/tick', async (req, res) => {
    try {
      const caller = await resolveCallerIdentity(req, res);
      const body = req.body as { deltaSeconds?: unknown };
      const deltaSeconds = typeof body?.deltaSeconds === 'number' ? body.deltaSeconds : 1;
      if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0 || deltaSeconds > 10) {
        res.status(400).json({ error: 'deltaSeconds inválido.' });
        return;
      }

      const state = await store.recordPlaybackTick({
        actorId: caller.actorId,
        actorType: caller.actorType,
        userId: caller.userId,
        email: caller.email,
        displayName: caller.displayName,
        deltaSeconds,
      });

      res.json({ ...state, visitorToken: caller.visitorToken });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Erro ao contabilizar tempo.',
      });
    }
  });

  // Atomic confirmed scroll advance
  app.post('/api/access/scroll', async (req, res) => {
    try {
      const caller = await resolveCallerIdentity(req, res);
      const body = req.body as { direction?: unknown; scrollId?: unknown };
      const direction = body?.direction === 'prev' ? 'prev' : 'next';
      const scrollId =
        typeof body?.scrollId === 'string' && /^[a-zA-Z0-9_\-]{4,64}$/.test(body.scrollId)
          ? body.scrollId
          : undefined;

      const state = await store.recordScrollAdvance({
        actorId: caller.actorId,
        actorType: caller.actorType,
        userId: caller.userId,
        email: caller.email,
        displayName: caller.displayName,
        direction,
        scrollId,
      });

      res.json({ ...state, visitorToken: caller.visitorToken });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Erro ao contabilizar avanço.',
      });
    }
  });

  // Atomic catalog selection limit check (max 2 free selections before paywall)
  app.post('/api/access/catalog-select', async (req, res) => {
    try {
      const caller = await resolveCallerIdentity(req, res);
      const body = req.body as { streamId?: unknown };
      const streamId =
        typeof body?.streamId === 'string' && /^[a-zA-Z0-9_\-]{1,100}$/.test(body.streamId)
          ? body.streamId
          : '';
      if (!streamId) {
        res.status(400).json({ error: 'streamId inválido.' });
        return;
      }

      const state = await store.recordCatalogSelection({
        actorId: caller.actorId,
        actorType: caller.actorType,
        userId: caller.userId,
        email: caller.email,
        displayName: caller.displayName,
        streamId,
      });

      res.json({ ...state, visitorToken: caller.visitorToken });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Erro ao validar acesso no catálogo.',
      });
    }
  });

  // Create pending checkout session
  app.post('/api/checkout/create', async (req, res) => {
    try {
      const caller = await resolveCallerIdentity(req, res);
      const body = req.body as { planId?: unknown };
      if (typeof body?.planId !== 'string' || !/^[a-zA-Z0-9_\-]{1,64}$/.test(body.planId)) {
        res.status(400).json({ error: 'planId inválido.' });
        return;
      }

      const order = await store.createCheckoutOrder({
        actorId: caller.actorId,
        actorType: caller.actorType,
        userId: caller.userId,
        email: caller.email,
        displayName: caller.displayName,
        planId: body.planId,
      });

      res.json({
        orderId: order.orderId,
        checkoutToken: order.checkoutToken,
        planId: order.planId,
        planName: order.planName,
        amount: order.amount,
        currency: order.currency,
        interval: order.interval,
        durationDays: order.durationDays,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Erro ao iniciar checkout.',
      });
    }
  });

  // Gateway completion endpoint: signs & dispatches authentic webhook to /api/webhooks/payment
  app.post('/api/checkout/gateway-complete', async (req, res) => {
    try {
      const caller = await resolveCallerIdentity(req, res);
      const body = req.body as { orderId?: unknown; checkoutToken?: unknown; method?: unknown };
      if (typeof body?.orderId !== 'string' || typeof body?.checkoutToken !== 'string') {
        res.status(400).json({ error: 'Parâmetros de pagamento ausentes.' });
        return;
      }

      const order = store.getPendingOrder(body.orderId);
      if (!order || order.checkoutToken !== body.checkoutToken || order.actorId !== caller.actorId) {
        res.status(403).json({ error: 'Sessão de checkout inválida.' });
        return;
      }

      const webhookPayload = JSON.stringify({
        event: 'payment.succeeded',
        orderId: order.orderId,
        transactionId: `tx_${crypto.randomBytes(10).toString('hex')}`,
        gateway: body.method === 'pix' ? 'pix_instant_gw' : 'card_gateway_pro',
        paidAt: new Date().toISOString(),
      });

      const signature = signWebhookPayload(webhookPayload);
      const localUrl = `http://127.0.0.1:${PORT}/api/webhooks/payment`;
      const webhookRes = await fetch(localUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-webhook-signature': signature,
        },
        body: webhookPayload,
      });

      if (!webhookRes.ok) {
        const errBody = await webhookRes.text();
        res.status(502).json({ error: `Falha na confirmação do webhook: ${errBody}` });
        return;
      }

      const webhookData = await webhookRes.json();
      const updatedState = await store.getStatus(caller);
      res.json({
        confirmed: true,
        subscription: webhookData.subscription,
        accessState: updatedState,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Erro ao confirmar pagamento.',
      });
    }
  });

  // Admin API routes (strictly protected by Firebase ID token + verified admin email)
  app.get('/api/admin/overview', requireAdmin, (_req, res) => {
    res.json(store.getAdminOverview());
  });

  app.put('/api/admin/settings', requireAdmin, async (req, res) => {
    try {
      const body = req.body as {
        timeLimitMinutes?: number;
        scrollLimitCount?: number;
        catalogLimitCount?: number;
        timeLimitEnabled?: boolean;
        scrollLimitEnabled?: boolean;
        catalogLimitEnabled?: boolean;
      };
      const updated = await store.updateSettings(body);
      res.json({ settings: updated, overview: store.getAdminOverview() });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Erro ao salvar configurações.',
      });
    }
  });

  app.put('/api/admin/plans', requireAdmin, async (req, res) => {
    try {
      const body = req.body as {
        planId?: string;
        name?: string;
        description?: string;
        price?: number;
        currency?: string;
        interval?: SubscriptionInterval;
        durationDays?: number;
        active?: boolean;
        checkoutUrl?: string;
      };

      if (
        typeof body?.name !== 'string' ||
        body.name.trim().length === 0 ||
        typeof body?.price !== 'number' ||
        !Number.isFinite(body.price) ||
        body.price <= 0
      ) {
        res.status(400).json({ error: 'Dados do plano inválidos.' });
        return;
      }

      const validIntervals: SubscriptionInterval[] = ['weekly', 'monthly', 'quarterly', 'annual'];
      const interval = validIntervals.includes(body.interval as SubscriptionInterval)
        ? (body.interval as SubscriptionInterval)
        : 'monthly';

      const plans = await store.upsertPlan({
        planId: body.planId,
        name: body.name,
        description: typeof body.description === 'string' && body.description.trim()
          ? body.description
          : 'Acesso ilimitado a todas as transmissões ao vivo.',
        price: body.price,
        currency: typeof body.currency === 'string' ? body.currency : 'BRL',
        interval,
        durationDays: typeof body.durationDays === 'number' ? body.durationDays : 30,
        active: body.active !== false,
        checkoutUrl: typeof body.checkoutUrl === 'string' ? body.checkoutUrl : undefined,
      });

      res.json({ plans, overview: store.getAdminOverview() });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Erro ao salvar plano.',
      });
    }
  });

  app.post('/api/admin/subscriptions/:subscriptionId/expire', requireAdmin, async (req, res) => {
    try {
      const subId = req.params.subscriptionId;
      if (!/^[a-zA-Z0-9_\-]{1,128}$/.test(subId)) {
        res.status(400).json({ error: 'ID de assinatura inválido.' });
        return;
      }
      const subscription = await store.expireSubscriptionNow(subId);
      res.json({ subscription, overview: store.getAdminOverview() });
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : 'Assinatura não encontrada.',
      });
    }
  });

  app.post('/api/admin/actors/:actorId/reset', requireAdmin, async (req, res) => {
    try {
      const actorId = req.params.actorId;
      if (!/^[a-zA-Z0-9_\-]{1,128}$/.test(actorId)) {
        res.status(400).json({ error: 'ID de usuário inválido.' });
        return;
      }
      await store.resetActorConsumption(actorId);
      res.json({ ok: true, overview: store.getAdminOverview() });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Erro ao resetar consumo.',
      });
    }
  });

  // Mount Vite middleware in dev or serve static dist in production
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.resolve('dist'));
  if (isProd) {
    app.use(express.static(path.resolve('dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve('dist', 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`DramasLive server running on http://0.0.0.0:${PORT}`);
    // Pre-warm live Brazilian streams immediately on boot
    void fetchStripchatStreams();
  });
}

startServer();
