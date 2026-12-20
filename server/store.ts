import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  AccessStateResponse,
  AdminOverviewResponse,
  ConsumptionRecord,
  PlanConfig,
  PlatformSettings,
  SubscriptionInterval,
  SubscriptionRecord,
} from '../src/shared/types.ts';

interface PendingOrder {
  orderId: string;
  checkoutToken: string;
  actorId: string;
  actorType: 'user' | 'visitor';
  userId?: string;
  email?: string;
  displayName?: string;
  planId: string;
  planName: string;
  amount: number;
  currency: string;
  interval: SubscriptionInterval;
  durationDays: number;
  status: 'pending' | 'paid' | 'failed';
  createdAt: string;
  updatedAt: string;
}

interface DatabaseSchema {
  schemaVersion?: number;
  settings: PlatformSettings;
  plans: PlanConfig[];
  consumptions: Record<string, ConsumptionRecord>;
  subscriptions: Record<string, SubscriptionRecord>;
  orders: Record<string, PendingOrder>;
  processedScrollIds: Record<string, string[]>;
  catalogSelectedIds: Record<string, string[]>;
  lastTickAtMs: Record<string, number>;
  visitorLinks: Record<string, string>; // visitorId -> userId
  admins: string[];
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const DB_FILE = path.join(DATA_DIR, 'dramaslive-store.json');
const LEGACY_DB_FILE = path.join(DATA_DIR, 'velvetlive-store.json');

const BOOTSTRAP_ADMIN_EMAIL = 'leonardotvnovalimoeiro@gmail.com';

const DEFAULT_SETTINGS: PlatformSettings = {
  timeLimitMinutes: 1,
  scrollLimitCount: 20,
  catalogLimitCount: 2,
  timeLimitEnabled: true,
  scrollLimitEnabled: false,
  catalogLimitEnabled: true,
  updatedAt: new Date().toISOString(),
};

const DEFAULT_PLANS: PlanConfig[] = [
  {
    planId: 'plan_weekly_599',
    name: 'Plano Semanal',
    description: '7 dias de acesso completo e ilimitado a todas as transmissões ao vivo.',
    price: 5.99,
    currency: 'BRL',
    interval: 'weekly',
    durationDays: 7,
    active: true,
    isRetentionOffer: false,
    checkoutUrl: 'https://pay.lowify.com.br/checkout?product_id=7cuvQw',
    updatedAt: new Date().toISOString(),
  },
  {
    planId: 'plan_monthly_990',
    name: 'Plano Mensal',
    description: '30 dias de acesso completo e ilimitado a todas as transmissões ao vivo.',
    price: 9.9,
    currency: 'BRL',
    interval: 'monthly',
    durationDays: 30,
    active: true,
    isRetentionOffer: false,
    checkoutUrl: 'https://pay.lowify.com.br/checkout?product_id=6dbhQ4',
    updatedAt: new Date().toISOString(),
  },
];

function sanitizeCheckoutUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

// Per-actor mutex queue to guarantee strict atomicity on concurrent requests
const actorLocks = new Map<string, Promise<unknown>>();

export function withActorLock<T>(actorKey: string, task: () => Promise<T> | T): Promise<T> {
  const prev = actorLocks.get(actorKey) ?? Promise.resolve();
  const next = prev.then(() => task(), () => task());
  const settled = next.then(
    () => undefined,
    () => undefined
  );
  actorLocks.set(actorKey, settled);
  settled.then(() => {
    if (actorLocks.get(actorKey) === settled) {
      actorLocks.delete(actorKey);
    }
  });
  return next;
}

class StoreManager {
  private db: DatabaseSchema;

  constructor() {
    this.db = this.load();
  }

  private load(): DatabaseSchema {
    try {
      const sourceFile = fs.existsSync(DB_FILE)
        ? DB_FILE
        : fs.existsSync(LEGACY_DB_FILE)
          ? LEGACY_DB_FILE
          : null;

      if (sourceFile) {
        const raw = fs.readFileSync(sourceFile, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
        const settings: PlatformSettings = {
          ...DEFAULT_SETTINGS,
          ...(parsed.settings ?? {}),
        };
        const prevVersion = parsed.schemaVersion ?? 1;
        const needsV3Upgrade = prevVersion < 3;
        const needsV4Upgrade = prevVersion < 4;
        const needsV5Upgrade = prevVersion < 5;

        if (needsV3Upgrade) {
          settings.timeLimitMinutes = 1;
          settings.timeLimitEnabled = true;
          settings.scrollLimitEnabled = false;
          settings.updatedAt = new Date().toISOString();
        }
        if (needsV4Upgrade) {
          settings.catalogLimitCount = 2;
          settings.catalogLimitEnabled = true;
          settings.updatedAt = new Date().toISOString();
        }

        const hasLowifyPlans =
          Array.isArray(parsed.plans) &&
          parsed.plans.some((p) => p.planId === 'plan_weekly_599' || p.planId === 'plan_monthly_990');
        const basePlans =
          !needsV5Upgrade && hasLowifyPlans ? parsed.plans! : [...DEFAULT_PLANS];
        const plans = needsV3Upgrade
          ? basePlans.filter((p) => p.planId !== 'plan_retention_10' && !p.isRetentionOffer)
          : basePlans;

        const loaded: DatabaseSchema = {
          schemaVersion: 5,
          settings,
          plans: plans.length > 0 ? plans : [...DEFAULT_PLANS],
          consumptions: parsed.consumptions ?? {},
          subscriptions: parsed.subscriptions ?? {},
          orders: parsed.orders ?? {},
          processedScrollIds: parsed.processedScrollIds ?? {},
          catalogSelectedIds: parsed.catalogSelectedIds ?? {},
          lastTickAtMs: parsed.lastTickAtMs ?? {},
          visitorLinks: parsed.visitorLinks ?? {},
          admins: parsed.admins ?? [],
        };

        if (needsV3Upgrade) {
          const maxSeconds = Math.max(1, Math.round(settings.timeLimitMinutes * 60));
          for (const rec of Object.values(loaded.consumptions)) {
            if (rec.status === 'subscribed') continue;
            if (rec.accumulatedSeconds >= maxSeconds) {
              rec.status = 'blocked';
              rec.blockedReason = 'time_limit';
            } else {
              rec.status = 'free';
              rec.blockedReason = null;
            }
            rec.updatedAt = new Date().toISOString();
          }
        }
        for (const rec of Object.values(loaded.consumptions)) {
          if (typeof rec.catalogSelectCount !== 'number' || !Number.isFinite(rec.catalogSelectCount)) {
            rec.catalogSelectCount = 0;
          }
        }
        if (needsV5Upgrade) {
          try {
            if (!fs.existsSync(DATA_DIR)) {
              fs.mkdirSync(DATA_DIR, { recursive: true });
            }
            fs.writeFileSync(DB_FILE, JSON.stringify(loaded, null, 2), 'utf-8');
          } catch (persistErr) {
            console.error('Failed to persist v5 plan migration:', persistErr);
          }
        }
        return loaded;
      }
    } catch (err) {
      console.error('Failed to read store file, initializing fresh store:', err);
    }
    return {
      schemaVersion: 5,
      settings: { ...DEFAULT_SETTINGS },
      plans: [...DEFAULT_PLANS],
      consumptions: {},
      subscriptions: {},
      orders: {},
      processedScrollIds: {},
      catalogSelectedIds: {},
      lastTickAtMs: {},
      visitorLinks: {},
      admins: [],
    };
  }

  private persist(): void {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpFile = `${DB_FILE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(this.db, null, 2), 'utf-8');
    fs.renameSync(tmpFile, DB_FILE);
  }

  public isAdminEmail(email?: string | null, uid?: string | null): boolean {
    if (email && email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase()) {
      return true;
    }
    if (uid && this.db.admins.includes(uid)) {
      return true;
    }
    return false;
  }

  public getSettings(): PlatformSettings {
    return { ...this.db.settings };
  }

  public getPlans(includeInactive = false): PlanConfig[] {
    return this.db.plans
      .filter((p) => includeInactive || p.active)
      .map((p) => ({ ...p }));
  }

  public resolveActorKey(params: {
    uid?: string;
    visitorId?: string;
  }): { actorId: string; actorType: 'user' | 'visitor' } {
    if (params.uid) {
      return { actorId: params.uid, actorType: 'user' };
    }
    if (params.visitorId) {
      const linkedUid = this.db.visitorLinks[params.visitorId];
      if (linkedUid) {
        return { actorId: linkedUid, actorType: 'user' };
      }
      return { actorId: params.visitorId, actorType: 'visitor' };
    }
    const generated = `vis_${crypto.randomBytes(12).toString('hex')}`;
    return { actorId: generated, actorType: 'visitor' };
  }

  private ensureConsumption(
    actorId: string,
    actorType: 'user' | 'visitor',
    profile?: { userId?: string; email?: string; displayName?: string }
  ): ConsumptionRecord {
    const now = new Date().toISOString();
    let rec = this.db.consumptions[actorId];
    if (!rec) {
      rec = {
        actorId,
        actorType,
        userId: profile?.userId,
        email: profile?.email,
        displayName: profile?.displayName,
        accumulatedSeconds: 0,
        scrollCount: 0,
        catalogSelectCount: 0,
        status: 'free',
        blockedReason: null,
        startedAt: now,
        updatedAt: now,
      };
      this.db.consumptions[actorId] = rec;
    } else {
      if (typeof rec.catalogSelectCount !== 'number' || !Number.isFinite(rec.catalogSelectCount)) {
        rec.catalogSelectCount = 0;
      }
      if (profile?.userId && !rec.userId) rec.userId = profile.userId;
      if (profile?.email && !rec.email) rec.email = profile.email;
      if (profile?.displayName && !rec.displayName) rec.displayName = profile.displayName;
    }
    return rec;
  }

  public findActiveSubscription(actorId: string, userId?: string): SubscriptionRecord | null {
    const nowMs = Date.now();
    let activeSub: SubscriptionRecord | null = null;
    let changed = false;

    for (const sub of Object.values(this.db.subscriptions)) {
      const matchesActor = sub.actorId === actorId || (userId && sub.userId === userId);
      if (!matchesActor) continue;

      if (sub.status === 'active') {
        const expMs = Date.parse(sub.expiresAt);
        if (Number.isNaN(expMs) || expMs <= nowMs) {
          sub.status = 'expired';
          sub.updatedAt = new Date().toISOString();
          changed = true;
        } else {
          if (!activeSub || Date.parse(sub.expiresAt) > Date.parse(activeSub.expiresAt)) {
            activeSub = sub;
          }
        }
      }
    }

    if (changed) {
      this.persist();
    }

    return activeSub ? { ...activeSub } : null;
  }

  private evaluateAndPersist(rec: ConsumptionRecord): AccessStateResponse {
    const settings = this.db.settings;
    const maxSeconds = Math.max(1, Math.round(settings.timeLimitMinutes * 60));
    const maxScrolls = Math.max(1, settings.scrollLimitCount);
    const maxCatalogSelections = Math.max(1, settings.catalogLimitCount ?? 2);
    const catalogCount = rec.catalogSelectCount ?? 0;
    const activeSub = this.findActiveSubscription(rec.actorId, rec.userId);

    if (activeSub) {
      rec.status = 'subscribed';
      rec.blockedReason = null;
      rec.updatedAt = new Date().toISOString();
      this.persist();
      return {
        allowed: true,
        consumption: { ...rec, catalogSelectCount: catalogCount },
        settings: { ...settings },
        activeSubscription: activeSub,
        plans: this.getPlans(false),
        isAdmin: this.isAdminEmail(rec.email, rec.userId),
        limits: {
          maxSeconds,
          remainingSeconds: Number.POSITIVE_INFINITY,
          maxScrolls,
          remainingScrolls: Number.POSITIVE_INFINITY,
          maxCatalogSelections,
          remainingCatalogSelections: Number.POSITIVE_INFINITY,
        },
      };
    }

    // If subscription expired or never existed, evaluate free limits
    const timeExceeded = settings.timeLimitEnabled && rec.accumulatedSeconds >= maxSeconds;
    const scrollExceeded = settings.scrollLimitEnabled && rec.scrollCount >= maxScrolls;
    const catalogExceeded =
      (settings.catalogLimitEnabled ?? true) && catalogCount > maxCatalogSelections;

    if (timeExceeded || scrollExceeded || catalogExceeded) {
      rec.status = 'blocked';
      rec.blockedReason = timeExceeded
        ? 'time_limit'
        : scrollExceeded
          ? 'scroll_limit'
          : 'catalog_limit';
    } else {
      // If previously subscribed (now expired) or limits were raised by admin, return to 'free'
      rec.status = 'free';
      rec.blockedReason = null;
    }

    rec.updatedAt = new Date().toISOString();
    this.persist();

    const remainingSeconds = settings.timeLimitEnabled
      ? Math.max(0, maxSeconds - rec.accumulatedSeconds)
      : Number.POSITIVE_INFINITY;
    const remainingScrolls = settings.scrollLimitEnabled
      ? Math.max(0, maxScrolls - rec.scrollCount)
      : Number.POSITIVE_INFINITY;
    const remainingCatalogSelections = (settings.catalogLimitEnabled ?? true)
      ? Math.max(0, maxCatalogSelections - catalogCount)
      : Number.POSITIVE_INFINITY;

    return {
      allowed: rec.status === 'free',
      consumption: { ...rec, catalogSelectCount: catalogCount },
      settings: { ...settings },
      activeSubscription: null,
      plans: this.getPlans(false),
      isAdmin: this.isAdminEmail(rec.email, rec.userId),
      limits: {
        maxSeconds,
        remainingSeconds,
        maxScrolls,
        remainingScrolls,
        maxCatalogSelections,
        remainingCatalogSelections,
      },
    };
  }

  public async getStatus(params: {
    actorId: string;
    actorType: 'user' | 'visitor';
    userId?: string;
    email?: string;
    displayName?: string;
  }): Promise<AccessStateResponse> {
    return withActorLock(params.actorId, () => {
      const rec = this.ensureConsumption(params.actorId, params.actorType, {
        userId: params.userId,
        email: params.email,
        displayName: params.displayName,
      });
      return this.evaluateAndPersist(rec);
    });
  }

  public async linkVisitorToUser(params: {
    visitorId?: string;
    userId: string;
    email?: string;
    displayName?: string;
    firestoreRecord?: {
      accumulatedSeconds?: number;
      scrollCount?: number;
      status?: string;
      startedAt?: string;
    };
  }): Promise<AccessStateResponse> {
    return withActorLock(params.userId, () => {
      const userRec = this.ensureConsumption(params.userId, 'user', {
        userId: params.userId,
        email: params.email,
        displayName: params.displayName,
      });

      if (params.visitorId && params.visitorId !== params.userId) {
        const visitorRec = this.db.consumptions[params.visitorId];
        if (visitorRec) {
          userRec.accumulatedSeconds = Math.max(
            userRec.accumulatedSeconds,
            visitorRec.accumulatedSeconds
          );
          userRec.scrollCount = Math.max(userRec.scrollCount, visitorRec.scrollCount);
          const visitorCatIds = this.db.catalogSelectedIds[params.visitorId] ?? [];
          const userCatIds = this.db.catalogSelectedIds[params.userId] ?? [];
          const mergedCatIds = Array.from(new Set([...userCatIds, ...visitorCatIds])).slice(0, 50);
          if (mergedCatIds.length > 0) {
            this.db.catalogSelectedIds[params.userId] = mergedCatIds;
          }
          userRec.catalogSelectCount = Math.max(
            userRec.catalogSelectCount ?? 0,
            visitorRec.catalogSelectCount ?? 0,
            mergedCatIds.length
          );
          if (Date.parse(visitorRec.startedAt) < Date.parse(userRec.startedAt)) {
            userRec.startedAt = visitorRec.startedAt;
          }
          // Transfer any active subscription from visitor to user if applicable
          for (const sub of Object.values(this.db.subscriptions)) {
            if (sub.actorId === params.visitorId && !sub.userId) {
              sub.userId = params.userId;
              sub.email = params.email ?? sub.email;
              sub.displayName = params.displayName ?? sub.displayName;
            }
          }
        }
        this.db.visitorLinks[params.visitorId] = params.userId;
      }

      if (params.firestoreRecord) {
        if (
          typeof params.firestoreRecord.accumulatedSeconds === 'number' &&
          Number.isFinite(params.firestoreRecord.accumulatedSeconds)
        ) {
          userRec.accumulatedSeconds = Math.max(
            userRec.accumulatedSeconds,
            Math.max(0, params.firestoreRecord.accumulatedSeconds)
          );
        }
        if (
          typeof params.firestoreRecord.scrollCount === 'number' &&
          Number.isFinite(params.firestoreRecord.scrollCount)
        ) {
          userRec.scrollCount = Math.max(
            userRec.scrollCount,
            Math.max(0, Math.floor(params.firestoreRecord.scrollCount))
          );
        }
        if (
          params.firestoreRecord.startedAt &&
          !Number.isNaN(Date.parse(params.firestoreRecord.startedAt)) &&
          Date.parse(params.firestoreRecord.startedAt) < Date.parse(userRec.startedAt)
        ) {
          userRec.startedAt = params.firestoreRecord.startedAt;
        }
      }

      return this.evaluateAndPersist(userRec);
    });
  }

  public async recordPlaybackTick(params: {
    actorId: string;
    actorType: 'user' | 'visitor';
    userId?: string;
    email?: string;
    displayName?: string;
    deltaSeconds: number;
  }): Promise<AccessStateResponse> {
    return withActorLock(params.actorId, () => {
      const rec = this.ensureConsumption(params.actorId, params.actorType, {
        userId: params.userId,
        email: params.email,
        displayName: params.displayName,
      });

      const currentState = this.evaluateAndPersist(rec);
      if (!currentState.allowed || currentState.consumption.status === 'subscribed') {
        return currentState;
      }

      const nowMs = Date.now();
      const prevMs = this.db.lastTickAtMs[params.actorId] ?? 0;
      const elapsedWallSec = prevMs > 0 ? (nowMs - prevMs) / 1000 : params.deltaSeconds;

      // Clamp incoming delta and prevent rapid burst spoofing
      const clampedRequestDelta = Math.min(Math.max(params.deltaSeconds, 0), 5);
      const allowedDelta =
        prevMs > 0
          ? Math.min(clampedRequestDelta, Math.max(0.5, elapsedWallSec + 1.0))
          : clampedRequestDelta;

      this.db.lastTickAtMs[params.actorId] = nowMs;

      const maxSeconds = Math.max(1, Math.round(this.db.settings.timeLimitMinutes * 60));
      const nextSeconds = Number((rec.accumulatedSeconds + allowedDelta).toFixed(2));
      rec.accumulatedSeconds = this.db.settings.timeLimitEnabled
        ? Math.min(maxSeconds, nextSeconds)
        : nextSeconds;

      return this.evaluateAndPersist(rec);
    });
  }

  public async recordScrollAdvance(params: {
    actorId: string;
    actorType: 'user' | 'visitor';
    userId?: string;
    email?: string;
    displayName?: string;
    direction: 'next' | 'prev';
    scrollId?: string;
  }): Promise<AccessStateResponse> {
    return withActorLock(params.actorId, () => {
      const rec = this.ensureConsumption(params.actorId, params.actorType, {
        userId: params.userId,
        email: params.email,
        displayName: params.displayName,
      });

      const currentState = this.evaluateAndPersist(rec);
      if (!currentState.allowed || currentState.consumption.status === 'subscribed') {
        return currentState;
      }

      // Returning to previous video NEVER decreases or increments scrollCount
      if (params.direction !== 'next') {
        return currentState;
      }

      if (params.scrollId) {
        const seen = this.db.processedScrollIds[params.actorId] ?? [];
        if (seen.includes(params.scrollId)) {
          return currentState;
        }
        seen.push(params.scrollId);
        if (seen.length > 50) {
          seen.shift();
        }
        this.db.processedScrollIds[params.actorId] = seen;
      }

      const maxScrolls = Math.max(1, this.db.settings.scrollLimitCount);
      rec.scrollCount = this.db.settings.scrollLimitEnabled
        ? Math.min(maxScrolls, rec.scrollCount + 1)
        : rec.scrollCount + 1;

      return this.evaluateAndPersist(rec);
    });
  }

  public async recordCatalogSelection(params: {
    actorId: string;
    actorType: 'user' | 'visitor';
    userId?: string;
    email?: string;
    displayName?: string;
    streamId: string;
  }): Promise<AccessStateResponse> {
    return withActorLock(params.actorId, () => {
      const rec = this.ensureConsumption(params.actorId, params.actorType, {
        userId: params.userId,
        email: params.email,
        displayName: params.displayName,
      });

      const currentState = this.evaluateAndPersist(rec);
      if (!currentState.allowed || currentState.consumption.status === 'subscribed') {
        return currentState;
      }

      if (!(this.db.settings.catalogLimitEnabled ?? true)) {
        return currentState;
      }

      const maxCatalog = Math.max(1, this.db.settings.catalogLimitCount ?? 2);
      const seen = this.db.catalogSelectedIds[params.actorId] ?? [];

      // Re-opening one of the already selected free streams does not consume a new slot
      if (seen.includes(params.streamId)) {
        return currentState;
      }

      const currentCount = rec.catalogSelectCount ?? 0;
      if (currentCount >= maxCatalog) {
        // Attempting to open a stream beyond the allowed free selections locks immediately
        rec.catalogSelectCount = maxCatalog + 1;
        return this.evaluateAndPersist(rec);
      }

      seen.push(params.streamId);
      if (seen.length > 50) {
        seen.shift();
      }
      this.db.catalogSelectedIds[params.actorId] = seen;
      rec.catalogSelectCount = Math.min(maxCatalog, Math.max(currentCount + 1, seen.length));

      return this.evaluateAndPersist(rec);
    });
  }

  public async createCheckoutOrder(params: {
    actorId: string;
    actorType: 'user' | 'visitor';
    userId?: string;
    email?: string;
    displayName?: string;
    planId: string;
  }): Promise<PendingOrder> {
    const plan = this.db.plans.find((p) => p.planId === params.planId && p.active);
    if (!plan) {
      throw new Error('Plano selecionado não encontrado ou inativo.');
    }

    return withActorLock(params.actorId, () => {
      this.ensureConsumption(params.actorId, params.actorType, {
        userId: params.userId,
        email: params.email,
        displayName: params.displayName,
      });

      const now = new Date().toISOString();
      const orderId = `ord_${crypto.randomBytes(10).toString('hex')}`;
      const checkoutToken = crypto.randomBytes(16).toString('hex');

      const order: PendingOrder = {
        orderId,
        checkoutToken,
        actorId: params.actorId,
        actorType: params.actorType,
        userId: params.userId,
        email: params.email,
        displayName: params.displayName,
        planId: plan.planId,
        planName: plan.name,
        amount: plan.price,
        currency: plan.currency,
        interval: plan.interval,
        durationDays: plan.durationDays,
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      };

      this.db.orders[orderId] = order;
      this.persist();
      return { ...order };
    });
  }

  public getPendingOrder(orderId: string): PendingOrder | null {
    const order = this.db.orders[orderId];
    return order ? { ...order } : null;
  }

  public async activateSubscriptionFromWebhook(params: {
    orderId: string;
    transactionId: string;
    gateway: string;
  }): Promise<SubscriptionRecord> {
    const order = this.db.orders[params.orderId];
    if (!order) {
      throw new Error('Pedido não encontrado para confirmação de webhook.');
    }

    return withActorLock(order.actorId, () => {
      const existingActive = Object.values(this.db.subscriptions).find(
        (s) => s.externalReference === params.transactionId && s.status === 'active'
      );
      if (existingActive) {
        return { ...existingActive };
      }

      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const expiresIso = new Date(nowMs + order.durationDays * 24 * 60 * 60 * 1000).toISOString();

      // Expire any older active subscriptions for this actor cleanly
      for (const sub of Object.values(this.db.subscriptions)) {
        if (sub.actorId === order.actorId && sub.status === 'active') {
          sub.status = 'canceled';
          sub.updatedAt = nowIso;
        }
      }

      order.status = 'paid';
      order.updatedAt = nowIso;

      const subscriptionId = `sub_${crypto.randomBytes(10).toString('hex')}`;
      const subscription: SubscriptionRecord = {
        subscriptionId,
        actorId: order.actorId,
        userId: order.userId,
        email: order.email,
        displayName: order.displayName,
        planId: order.planId,
        planName: order.planName,
        amount: order.amount,
        currency: order.currency,
        interval: order.interval,
        status: 'active',
        paymentGateway: params.gateway,
        externalReference: params.transactionId,
        activatedAt: nowIso,
        expiresAt: expiresIso,
        updatedAt: nowIso,
      };

      this.db.subscriptions[subscriptionId] = subscription;

      const rec = this.ensureConsumption(order.actorId, order.actorType, {
        userId: order.userId,
        email: order.email,
        displayName: order.displayName,
      });
      rec.status = 'subscribed';
      rec.blockedReason = null;
      rec.updatedAt = nowIso;

      this.persist();
      return { ...subscription };
    });
  }

  public async updateSettings(partial: Partial<PlatformSettings>): Promise<PlatformSettings> {
    const next: PlatformSettings = {
      timeLimitMinutes:
        typeof partial.timeLimitMinutes === 'number' &&
        Number.isFinite(partial.timeLimitMinutes) &&
        partial.timeLimitMinutes >= 0.1 &&
        partial.timeLimitMinutes <= 1440
          ? Number(partial.timeLimitMinutes)
          : this.db.settings.timeLimitMinutes,
      scrollLimitCount:
        typeof partial.scrollLimitCount === 'number' &&
        Number.isInteger(partial.scrollLimitCount) &&
        partial.scrollLimitCount >= 1 &&
        partial.scrollLimitCount <= 1000
          ? partial.scrollLimitCount
          : this.db.settings.scrollLimitCount,
      catalogLimitCount:
        typeof partial.catalogLimitCount === 'number' &&
        Number.isInteger(partial.catalogLimitCount) &&
        partial.catalogLimitCount >= 1 &&
        partial.catalogLimitCount <= 1000
          ? partial.catalogLimitCount
          : (this.db.settings.catalogLimitCount ?? 2),
      timeLimitEnabled:
        typeof partial.timeLimitEnabled === 'boolean'
          ? partial.timeLimitEnabled
          : this.db.settings.timeLimitEnabled,
      scrollLimitEnabled:
        typeof partial.scrollLimitEnabled === 'boolean'
          ? partial.scrollLimitEnabled
          : this.db.settings.scrollLimitEnabled,
      catalogLimitEnabled:
        typeof partial.catalogLimitEnabled === 'boolean'
          ? partial.catalogLimitEnabled
          : (this.db.settings.catalogLimitEnabled ?? true),
      updatedAt: new Date().toISOString(),
    };

    this.db.settings = next;
    // Re-evaluate non-subscribed actors against new settings
    for (const rec of Object.values(this.db.consumptions)) {
      this.evaluateAndPersist(rec);
    }
    this.persist();
    return { ...this.db.settings };
  }

  public async upsertPlan(planInput: {
    planId?: string;
    name: string;
    description: string;
    price: number;
    currency: string;
    interval: SubscriptionInterval;
    durationDays: number;
    active: boolean;
    checkoutUrl?: string;
  }): Promise<PlanConfig[]> {
    const now = new Date().toISOString();
    const id =
      planInput.planId && /^[a-zA-Z0-9_\-]+$/.test(planInput.planId)
        ? planInput.planId
        : `plan_${crypto.randomBytes(6).toString('hex')}`;

    const idx = this.db.plans.findIndex((p) => p.planId === id);
    const existingRetention = idx >= 0 ? this.db.plans[idx].isRetentionOffer : undefined;
    const existingCheckoutUrl = idx >= 0 ? this.db.plans[idx].checkoutUrl : undefined;
    const nextCheckoutUrl =
      planInput.checkoutUrl !== undefined
        ? sanitizeCheckoutUrl(planInput.checkoutUrl)
        : existingCheckoutUrl;

    const updatedPlan: PlanConfig = {
      planId: id,
      name: planInput.name.trim().slice(0, 80),
      description: planInput.description.trim().slice(0, 240),
      price: Number(Math.max(0.5, Math.min(100000, planInput.price)).toFixed(2)),
      currency: planInput.currency.trim().slice(0, 8) || 'BRL',
      interval: planInput.interval,
      durationDays: Math.max(1, Math.min(3650, Math.floor(planInput.durationDays))),
      active: Boolean(planInput.active),
      ...(existingRetention ? { isRetentionOffer: true } : {}),
      ...(nextCheckoutUrl ? { checkoutUrl: nextCheckoutUrl } : {}),
      updatedAt: now,
    };

    if (idx >= 0) {
      this.db.plans[idx] = updatedPlan;
    } else {
      this.db.plans.push(updatedPlan);
    }
    this.persist();
    return this.getPlans(true);
  }

  public async expireSubscriptionNow(subscriptionId: string): Promise<SubscriptionRecord> {
    const sub = this.db.subscriptions[subscriptionId];
    if (!sub) {
      throw new Error('Assinatura não encontrada.');
    }

    return withActorLock(sub.actorId, () => {
      const nowIso = new Date().toISOString();
      sub.status = 'expired';
      sub.expiresAt = nowIso;
      sub.updatedAt = nowIso;

      const rec = this.db.consumptions[sub.actorId];
      if (rec) {
        this.evaluateAndPersist(rec);
      } else {
        this.persist();
      }
      return { ...sub };
    });
  }

  public async resetActorConsumption(actorId: string): Promise<void> {
    return withActorLock(actorId, () => {
      const now = new Date().toISOString();
      const rec = this.db.consumptions[actorId];
      if (rec) {
        const activeSub = this.findActiveSubscription(rec.actorId, rec.userId);
        if (activeSub) {
          this.evaluateAndPersist(rec);
          return;
        }
        rec.accumulatedSeconds = 0;
        rec.scrollCount = 0;
        rec.catalogSelectCount = 0;
        rec.status = 'free';
        rec.blockedReason = null;
        rec.startedAt = now;
        rec.updatedAt = now;
        this.db.lastTickAtMs[actorId] = 0;
        this.db.processedScrollIds[actorId] = [];
        this.db.catalogSelectedIds[actorId] = [];
        this.evaluateAndPersist(rec);
      }
    });
  }

  public getAdminOverview(): AdminOverviewResponse {
    // Refresh expiration status before returning overview
    for (const rec of Object.values(this.db.consumptions)) {
      this.findActiveSubscription(rec.actorId, rec.userId);
    }

    const allActors = Object.values(this.db.consumptions).sort(
      (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
    );
    const blockedActors = allActors.filter((a) => a.status === 'blocked');

    const allSubscriptions = Object.values(this.db.subscriptions).sort(
      (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
    );
    const activeSubscriptions = allSubscriptions.filter((s) => s.status === 'active');
    const expiredCount = allSubscriptions.filter((s) => s.status === 'expired').length;

    const monthlyRecurringValue = activeSubscriptions.reduce((sum, s) => sum + s.amount, 0);

    return {
      settings: this.getSettings(),
      plans: this.getPlans(true),
      blockedActors,
      allActors,
      activeSubscriptions,
      allSubscriptions,
      metrics: {
        totalTrackedActors: allActors.length,
        blockedCount: blockedActors.length,
        activeSubscribersCount: activeSubscriptions.length,
        expiredSubscribersCount: expiredCount,
        monthlyRecurringValue: Number(monthlyRecurringValue.toFixed(2)),
      },
    };
  }
}

export const store = new StoreManager();
