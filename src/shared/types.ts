export type AccessStatus = 'free' | 'blocked' | 'subscribed';

export type BlockedReason = 'time_limit' | 'scroll_limit' | 'catalog_limit' | null;

export type SubscriptionInterval = 'weekly' | 'monthly' | 'quarterly' | 'annual';

export type SubscriptionStatus = 'pending' | 'active' | 'expired' | 'canceled';

export interface ConsumptionRecord {
  actorId: string;
  actorType: 'user' | 'visitor';
  userId?: string;
  email?: string;
  displayName?: string;
  accumulatedSeconds: number;
  scrollCount: number;
  catalogSelectCount?: number;
  status: AccessStatus;
  blockedReason: BlockedReason;
  startedAt: string;
  updatedAt: string;
}

export interface SubscriptionRecord {
  subscriptionId: string;
  actorId: string;
  userId?: string;
  email?: string;
  displayName?: string;
  planId: string;
  planName: string;
  amount: number;
  currency: string;
  interval: SubscriptionInterval;
  status: SubscriptionStatus;
  paymentGateway: string;
  externalReference: string;
  activatedAt: string;
  expiresAt: string;
  updatedAt: string;
}

export interface PlanConfig {
  planId: string;
  name: string;
  description: string;
  price: number;
  currency: string;
  interval: SubscriptionInterval;
  durationDays: number;
  active: boolean;
  isRetentionOffer?: boolean;
  checkoutUrl?: string;
  updatedAt: string;
}

export interface PlatformSettings {
  timeLimitMinutes: number;
  scrollLimitCount: number;
  catalogLimitCount: number;
  timeLimitEnabled: boolean;
  scrollLimitEnabled: boolean;
  catalogLimitEnabled: boolean;
  updatedAt: string;
}

export interface AccessStateResponse {
  allowed: boolean;
  consumption: ConsumptionRecord;
  settings: PlatformSettings;
  activeSubscription: SubscriptionRecord | null;
  plans: PlanConfig[];
  visitorToken?: string;
  isAdmin: boolean;
  limits: {
    maxSeconds: number;
    remainingSeconds: number;
    maxScrolls: number;
    remainingScrolls: number;
    maxCatalogSelections: number;
    remainingCatalogSelections: number;
  };
}

export interface StreamItem {
  id: string;
  modelId?: string;
  username: string;
  displayName: string;
  title: string;
  category: string;
  country?: string;
  viewers: number;
  isLive: boolean;
  stripchatEmbedUrl: string;
  stripchatRoomUrl?: string;
  previewImage: string;
  fallbackPreviewImage?: string;
  hlsPlaylist?: string;
  hlsFallbackPlaylist?: string;
  tags: string[];
  isHd?: boolean;
  isMobile?: boolean;
  isNew?: boolean;
  isLovense?: boolean;
}

export interface LiveComment {
  id: string;
  type: 'text' | 'tip' | 'lovense' | 'goal';
  author: string;
  isModel: boolean;
  body: string;
  tokens?: number;
  createdAt: string;
}

export interface AdminOverviewResponse {
  settings: PlatformSettings;
  plans: PlanConfig[];
  blockedActors: ConsumptionRecord[];
  allActors: ConsumptionRecord[];
  activeSubscriptions: SubscriptionRecord[];
  allSubscriptions: SubscriptionRecord[];
  metrics: {
    totalTrackedActors: number;
    blockedCount: number;
    activeSubscribersCount: number;
    expiredSubscribersCount: number;
    monthlyRecurringValue: number;
  };
}
