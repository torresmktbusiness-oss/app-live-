import { auth, type FirestoreConsumptionSnapshot } from '../firebase';
import type {
  AccessStateResponse,
  AdminOverviewResponse,
  LiveComment,
  PlatformSettings,
  PlanConfig,
  StreamItem,
  SubscriptionInterval,
  SubscriptionRecord,
} from '../shared/types';

const VISITOR_STORAGE_KEY = 'velvetlive_visitor_token_v1';

function getStoredVisitorToken(): string | null {
  try {
    return window.localStorage.getItem(VISITOR_STORAGE_KEY);
  } catch {
    return null;
  }
}

function saveVisitorToken(token?: string): void {
  if (!token) return;
  try {
    window.localStorage.setItem(VISITOR_STORAGE_KEY, token);
  } catch {
    // Ignore storage unavailability; HttpOnly cookie remains active
  }
}

async function buildHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...extra,
  };

  const visitorToken = getStoredVisitorToken();
  if (visitorToken) {
    headers['x-visitor-token'] = visitorToken;
  }

  const user = auth.currentUser;
  if (user) {
    try {
      const idToken = await user.getIdToken();
      headers['Authorization'] = `Bearer ${idToken}`;
    } catch {
      // Proceed without token if refresh fails
    }
  }

  return headers;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = await buildHeaders(
    (init?.headers as Record<string, string> | undefined) ?? undefined
  );
  const res = await fetch(url, {
    ...init,
    credentials: 'include',
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      typeof (data as { error?: string }).error === 'string'
        ? (data as { error: string }).error
        : `Erro na requisição (${res.status})`;
    throw new Error(msg);
  }

  if (
    data &&
    typeof data === 'object' &&
    'visitorToken' in data &&
    typeof (data as { visitorToken?: string }).visitorToken === 'string'
  ) {
    saveVisitorToken((data as { visitorToken: string }).visitorToken);
  }

  return data as T;
}

export async function fetchStreams(): Promise<StreamItem[]> {
  const data = await requestJson<{ streams: StreamItem[] }>('/api/streams');
  return data.streams;
}

export async function fetchStreamComments(modelId: string): Promise<LiveComment[]> {
  const data = await requestJson<{ comments: LiveComment[] }>(
    `/api/streams/${encodeURIComponent(modelId)}/chat`
  );
  return Array.isArray(data.comments) ? data.comments : [];
}

export async function fetchBrazilianCatalog(
  offset = 0,
  limit = 60
): Promise<{ items: StreamItem[]; total: number; hasMore: boolean }> {
  return requestJson<{ items: StreamItem[]; total: number; hasMore: boolean }>(
    `/api/catalog/brazilian?offset=${encodeURIComponent(String(offset))}&limit=${encodeURIComponent(String(limit))}`
  );
}

export async function fetchAccessStatus(previewReset = false): Promise<AccessStateResponse> {
  const url = previewReset ? '/api/access/status?previewReset=1' : '/api/access/status';
  return requestJson<AccessStateResponse>(url);
}

export async function linkAccountConsumption(
  firestoreRecord?: FirestoreConsumptionSnapshot | null,
  previewReset = false
): Promise<AccessStateResponse> {
  return requestJson<AccessStateResponse>('/api/access/link', {
    method: 'POST',
    body: JSON.stringify({
      firestoreRecord: firestoreRecord ?? undefined,
      previewReset,
    }),
  });
}

export async function sendPlaybackTick(deltaSeconds: number): Promise<AccessStateResponse> {
  return requestJson<AccessStateResponse>('/api/access/tick', {
    method: 'POST',
    body: JSON.stringify({ deltaSeconds }),
  });
}

export async function sendScrollAdvance(
  direction: 'next' | 'prev',
  scrollId: string
): Promise<AccessStateResponse> {
  return requestJson<AccessStateResponse>('/api/access/scroll', {
    method: 'POST',
    body: JSON.stringify({ direction, scrollId }),
  });
}

export async function sendCatalogSelection(streamId: string): Promise<AccessStateResponse> {
  return requestJson<AccessStateResponse>('/api/access/catalog-select', {
    method: 'POST',
    body: JSON.stringify({ streamId }),
  });
}

export interface CheckoutSession {
  orderId: string;
  checkoutToken: string;
  planId: string;
  planName: string;
  amount: number;
  currency: string;
  interval: SubscriptionInterval;
  durationDays: number;
}

export async function createCheckoutOrder(planId: string): Promise<CheckoutSession> {
  return requestJson<CheckoutSession>('/api/checkout/create', {
    method: 'POST',
    body: JSON.stringify({ planId }),
  });
}

export async function completeGatewayPayment(params: {
  orderId: string;
  checkoutToken: string;
  method: 'pix' | 'card';
}): Promise<{
  confirmed: boolean;
  subscription: SubscriptionRecord;
  accessState: AccessStateResponse;
}> {
  return requestJson('/api/checkout/gateway-complete', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function fetchAdminOverview(): Promise<AdminOverviewResponse> {
  return requestJson<AdminOverviewResponse>('/api/admin/overview');
}

export async function updateAdminSettings(
  settings: Partial<PlatformSettings>
): Promise<{ settings: PlatformSettings; overview: AdminOverviewResponse }> {
  return requestJson('/api/admin/settings', {
    method: 'PUT',
    body: JSON.stringify(settings),
  });
}

export async function upsertAdminPlan(plan: {
  planId?: string;
  name: string;
  description: string;
  price: number;
  currency: string;
  interval: SubscriptionInterval;
  durationDays: number;
  active: boolean;
}): Promise<{ plans: PlanConfig[]; overview: AdminOverviewResponse }> {
  return requestJson('/api/admin/plans', {
    method: 'PUT',
    body: JSON.stringify(plan),
  });
}

export async function expireSubscriptionByAdmin(
  subscriptionId: string
): Promise<{ subscription: SubscriptionRecord; overview: AdminOverviewResponse }> {
  return requestJson(`/api/admin/subscriptions/${encodeURIComponent(subscriptionId)}/expire`, {
    method: 'POST',
  });
}

export async function resetActorByAdmin(
  actorId: string
): Promise<{ ok: boolean; overview: AdminOverviewResponse }> {
  return requestJson(`/api/admin/actors/${encodeURIComponent(actorId)}/reset`, {
    method: 'POST',
  });
}
