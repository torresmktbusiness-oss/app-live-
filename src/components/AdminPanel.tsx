import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  Clock,
  CreditCard,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../firebase';
import {
  expireSubscriptionByAdmin,
  fetchAdminOverview,
  resetActorByAdmin,
  updateAdminSettings,
  upsertAdminPlan,
} from '../services/accessApi';
import type {
  AdminOverviewResponse,
  PlanConfig,
  SubscriptionInterval,
} from '../shared/types';

interface AdminPanelProps {
  onBackToFeed: () => void;
  onStateMutated: () => Promise<void>;
}

const INTERVAL_TEXT: Record<SubscriptionInterval, string> = {
  weekly: 'Semanal',
  monthly: 'Mensal',
  quarterly: 'Trimestral',
  annual: 'Anual',
};

export const AdminPanel: React.FC<AdminPanelProps> = ({
  onBackToFeed,
  onStateMutated,
}) => {
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [savingPlan, setSavingPlan] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'limits' | 'plans' | 'blocked' | 'subscribers'>('limits');

  // Editable settings form
  const [timeLimitMinutes, setTimeLimitMinutes] = useState('1');
  const [scrollLimitCount, setScrollLimitCount] = useState('20');
  const [catalogLimitCount, setCatalogLimitCount] = useState('2');
  const [timeLimitEnabled, setTimeLimitEnabled] = useState(true);
  const [scrollLimitEnabled, setScrollLimitEnabled] = useState(false);
  const [catalogLimitEnabled, setCatalogLimitEnabled] = useState(true);

  // Plan editor state
  const [editingPlanId, setEditingPlanId] = useState<string | undefined>(undefined);
  const [planName, setPlanName] = useState('');
  const [planDesc, setPlanDesc] = useState('');
  const [planPrice, setPlanPrice] = useState('29.90');
  const [planInterval, setPlanInterval] = useState<SubscriptionInterval>('monthly');
  const [planDays, setPlanDays] = useState('30');
  const [planActive, setPlanActive] = useState(true);

  const hydrateForms = useCallback((data: AdminOverviewResponse) => {
    setTimeLimitMinutes(String(data.settings.timeLimitMinutes));
    setScrollLimitCount(String(data.settings.scrollLimitCount));
    setCatalogLimitCount(String(data.settings.catalogLimitCount ?? 2));
    setTimeLimitEnabled(data.settings.timeLimitEnabled);
    setScrollLimitEnabled(data.settings.scrollLimitEnabled);
    setCatalogLimitEnabled(data.settings.catalogLimitEnabled ?? true);
  }, []);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await fetchAdminOverview();
      setOverview(data);
      hydrateForms(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Falha ao carregar painel administrativo.');
    } finally {
      setLoading(false);
    }
  }, [hydrateForms]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setActionMsg(null);
    setErrorMsg(null);

    const parsedMinutes = Number(timeLimitMinutes);
    const parsedScrolls = Number.parseInt(scrollLimitCount, 10);
    const parsedCatalog = Number.parseInt(catalogLimitCount, 10);

    if (!Number.isFinite(parsedMinutes) || parsedMinutes < 0.1 || parsedMinutes > 1440) {
      setErrorMsg('Tempo gratuito deve estar entre 0.1 e 1440 minutos.');
      setSavingSettings(false);
      return;
    }
    if (!Number.isInteger(parsedScrolls) || parsedScrolls < 1 || parsedScrolls > 1000) {
      setErrorMsg('Quantidade de scrolls deve ser um número inteiro entre 1 e 1000.');
      setSavingSettings(false);
      return;
    }
    if (!Number.isInteger(parsedCatalog) || parsedCatalog < 1 || parsedCatalog > 1000) {
      setErrorMsg('Quantidade de seleções no catálogo deve ser um inteiro entre 1 e 1000.');
      setSavingSettings(false);
      return;
    }

    try {
      const res = await updateAdminSettings({
        timeLimitMinutes: parsedMinutes,
        scrollLimitCount: parsedScrolls,
        catalogLimitCount: parsedCatalog,
        timeLimitEnabled,
        scrollLimitEnabled,
        catalogLimitEnabled,
      });
      setOverview(res.overview);
      hydrateForms(res.overview);

      // Mirror global settings into Firestore
      try {
        await setDoc(doc(db, 'settings', 'global'), {
          timeLimitMinutes: res.settings.timeLimitMinutes,
          scrollLimitCount: res.settings.scrollLimitCount,
          timeLimitEnabled: res.settings.timeLimitEnabled,
          scrollLimitEnabled: res.settings.scrollLimitEnabled,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Backend store remains authoritative even if Firestore mirror is offline
      }

      await onStateMutated();
      setActionMsg('Limites gratuitos atualizados e aplicados imediatamente.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao atualizar configurações.');
    } finally {
      setSavingSettings(false);
    }
  };

  const selectPlanForEdit = (plan: PlanConfig) => {
    setEditingPlanId(plan.planId);
    setPlanName(plan.name);
    setPlanDesc(plan.description);
    setPlanPrice(String(plan.price));
    setPlanInterval(plan.interval);
    setPlanDays(String(plan.durationDays));
    setPlanActive(plan.active);
    setActionMsg(null);
    setErrorMsg(null);
  };

  const clearPlanForm = () => {
    setEditingPlanId(undefined);
    setPlanName('');
    setPlanDesc('');
    setPlanPrice('29.90');
    setPlanInterval('monthly');
    setPlanDays('30');
    setPlanActive(true);
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPlan(true);
    setActionMsg(null);
    setErrorMsg(null);

    const priceNum = Number(planPrice);
    const daysNum = Number.parseInt(planDays, 10);

    if (!planName.trim() || !Number.isFinite(priceNum) || priceNum <= 0) {
      setErrorMsg('Informe um nome válido e preço maior que zero.');
      setSavingPlan(false);
      return;
    }

    try {
      const res = await upsertAdminPlan({
        planId: editingPlanId,
        name: planName.trim(),
        description: planDesc.trim() || 'Acesso ilimitado a todas as transmissões ao vivo.',
        price: priceNum,
        currency: 'BRL',
        interval: planInterval,
        durationDays: Number.isInteger(daysNum) && daysNum > 0 ? daysNum : 30,
        active: planActive,
      });
      setOverview(res.overview);

      // Mirror updated plans to Firestore
      for (const p of res.plans) {
        try {
          await setDoc(doc(db, 'plans', p.planId), {
            planId: p.planId,
            name: p.name,
            description: p.description,
            price: p.price,
            currency: p.currency,
            interval: p.interval,
            durationDays: p.durationDays,
            active: p.active,
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Non-blocking Firestore mirror
        }
      }

      clearPlanForm();
      await onStateMutated();
      setActionMsg('Plano salvo com sucesso.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao salvar plano.');
    } finally {
      setSavingPlan(false);
    }
  };

  const handleExpireSubscription = async (subscriptionId: string) => {
    setActionMsg(null);
    setErrorMsg(null);
    try {
      const res = await expireSubscriptionByAdmin(subscriptionId);
      setOverview(res.overview);
      await onStateMutated();
      setActionMsg('Assinatura vencida e acesso ilimitado revogado imediatamente.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao expirar assinatura.');
    }
  };

  const handleResetActor = async (actorId: string) => {
    setActionMsg(null);
    setErrorMsg(null);
    try {
      const res = await resetActorByAdmin(actorId);
      setOverview(res.overview);
      await onStateMutated();
      setActionMsg(`Consumo de ${actorId} reiniciado para testes.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao reiniciar consumo.');
    }
  };

  const formatDuration = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const rem = Math.floor(secs % 60);
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  };

  const formatDate = (iso: string) => {
    try {
      return new Intl.DateTimeFormat('pt-BR', {
        dateStyle: 'short',
        timeStyle: 'short',
      }).format(new Date(iso));
    } catch {
      return iso;
    }
  };

  return (
    <div className="animate-section-enter min-h-screen bg-zinc-950 text-zinc-100">
      {/* Top Bar */}
      <header className="animate-header-enter sticky top-0 z-30 bg-zinc-950/90 backdrop-blur-md border-b border-zinc-800 px-4 sm:px-8 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <button
            type="button"
            onClick={onBackToFeed}
            className="btn-neon-glass inline-flex items-center gap-2 px-3 py-2 min-h-[40px] rounded-lg bg-zinc-900 hover:bg-zinc-800 text-xs font-medium text-zinc-200 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Voltar ao Feed
          </button>
          <div className="truncate">
            <h1 className="text-base sm:text-lg font-bold font-display text-white truncate">
              Painel Administrativo · Monetização & Limites
            </h1>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadOverview()}
          disabled={loading}
          className="btn-neon-glass inline-flex items-center gap-2 px-3.5 py-2 min-h-[40px] rounded-lg bg-zinc-900 hover:bg-zinc-800 text-xs font-medium text-zinc-200 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Atualizar
        </button>
      </header>

      <main className="animate-section-enter max-w-6xl mx-auto p-4 sm:p-8 space-y-6">
        {/* Metrics Strip */}
        {overview && (
          <div className="catalog-stagger grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="animate-card-enter p-4 rounded-xl bg-zinc-900/70 border border-zinc-800 space-y-1">
              <div className="text-xs text-zinc-400">Usuários Rastreados</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-white">
                {overview.metrics.totalTrackedActors}
              </div>
            </div>
            <div className="animate-card-enter p-4 rounded-xl bg-zinc-900/70 border border-zinc-800 space-y-1">
              <div className="text-xs text-zinc-400">Usuários Bloqueados</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-rose-400">
                {overview.metrics.blockedCount}
              </div>
            </div>
            <div className="animate-card-enter p-4 rounded-xl bg-zinc-900/70 border border-zinc-800 space-y-1">
              <div className="text-xs text-zinc-400">Assinantes Ativos</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-emerald-400">
                {overview.metrics.activeSubscribersCount}
              </div>
            </div>
            <div className="animate-card-enter p-4 rounded-xl bg-zinc-900/70 border border-zinc-800 space-y-1">
              <div className="text-xs text-zinc-400">Receita Ativa</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-white">
                R$ {overview.metrics.monthlyRecurringValue.toFixed(2).replace('.', ',')}
              </div>
            </div>
          </div>
        )}

        {/* Notifications */}
        {actionMsg && (
          <div className="p-3.5 rounded-xl bg-emerald-950/50 border border-emerald-500/40 text-xs sm:text-sm text-emerald-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{actionMsg}</span>
          </div>
        )}
        {errorMsg && (
          <div className="p-3.5 rounded-xl bg-rose-950/50 border border-rose-500/40 text-xs sm:text-sm text-rose-200 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Segmented Navigation Tabs */}
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-zinc-900 border border-zinc-800 w-fit">
          <button
            type="button"
            onClick={() => setActiveTab('limits')}
            className={`px-3.5 py-2 min-h-[40px] rounded-lg text-xs font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'limits'
                ? 'bg-zinc-100 text-zinc-950'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            Limites Gratuitos
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('plans')}
            className={`px-3.5 py-2 min-h-[40px] rounded-lg text-xs font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'plans'
                ? 'bg-zinc-100 text-zinc-950'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <CreditCard className="w-3.5 h-3.5" />
            Planos e Preços
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('blocked')}
            className={`px-3.5 py-2 min-h-[40px] rounded-lg text-xs font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'blocked'
                ? 'bg-zinc-100 text-zinc-950'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <Ban className="w-3.5 h-3.5" />
            Bloqueados ({overview?.blockedActors.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('subscribers')}
            className={`px-3.5 py-2 min-h-[40px] rounded-lg text-xs font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'subscribers'
                ? 'bg-zinc-100 text-zinc-950'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            Assinantes ({overview?.activeSubscriptions.length ?? 0})
          </button>
        </div>

        {/* Tab 1: Free Limits Configuration */}
        {activeTab === 'limits' && (
          <form
            onSubmit={handleSaveSettings}
            className="rounded-2xl bg-zinc-900/60 border border-zinc-800 p-6 space-y-6 max-w-2xl"
          >
            <div>
              <h2 className="text-lg font-semibold font-display text-white">
                Regras de Acesso Gratuito
              </h2>
              <p className="text-xs text-zinc-400 mt-1">
                O bloqueio é disparado imediatamente quando qualquer um dos limites ativos é atingido primeiro.
              </p>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <label
                  htmlFor="timeLimitMinutes"
                  className="block text-xs font-medium text-zinc-300"
                >
                  Tempo gratuito (minutos)
                </label>
                <input
                  id="timeLimitMinutes"
                  type="number"
                  step="0.5"
                  min="0.1"
                  max="1440"
                  value={timeLimitMinutes}
                  onChange={(e) => setTimeLimitMinutes(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-sm font-mono tabular-nums text-white focus:outline-none focus:border-rose-500"
                />
                <p className="text-[11px] text-zinc-500">Padrão: 1 minuto (60 segundos)</p>
              </div>

              <div className="space-y-2">
                <label
                  htmlFor="scrollLimitCount"
                  className="block text-xs font-medium text-zinc-300"
                >
                  Quantidade máxima de avanços (scrolls)
                </label>
                <input
                  id="scrollLimitCount"
                  type="number"
                  step="1"
                  min="1"
                  max="1000"
                  value={scrollLimitCount}
                  onChange={(e) => setScrollLimitCount(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-sm font-mono tabular-nums text-white focus:outline-none focus:border-rose-500"
                />
                <p className="text-[11px] text-zinc-500">Padrão: 20 avanços</p>
              </div>
              <div className="space-y-2 sm:col-span-2">
                <label
                  htmlFor="catalogLimitCount"
                  className="block text-xs font-medium text-zinc-300"
                >
                  Limite de transmissões selecionadas no catálogo
                </label>
                <input
                  id="catalogLimitCount"
                  type="number"
                  step="1"
                  min="1"
                  max="1000"
                  value={catalogLimitCount}
                  onChange={(e) => setCatalogLimitCount(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-sm font-mono tabular-nums text-white focus:outline-none focus:border-rose-500"
                />
                <p className="text-[11px] text-zinc-500">
                  Padrão: 2 transmissões (bloqueia ao tentar abrir a 3ª)
                </p>
              </div>
            </div>

            <div className="space-y-3 pt-2 border-t border-zinc-800">
              <label className="flex items-center justify-between gap-4 p-3 rounded-xl bg-zinc-950/70 border border-zinc-800/80 cursor-pointer">
                <div>
                  <div className="text-sm font-medium text-white">Ativar limite de tempo</div>
                  <div className="text-xs text-zinc-400">
                    Contabiliza apenas reprodução efetiva com player ativo e aba em primeiro plano.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={timeLimitEnabled}
                  onChange={(e) => setTimeLimitEnabled(e.target.checked)}
                  className="w-5 h-5 accent-rose-600 cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between gap-4 p-3 rounded-xl bg-zinc-950/70 border border-zinc-800/80 cursor-pointer">
                <div>
                  <div className="text-sm font-medium text-white">Ativar limite de scrolls</div>
                  <div className="text-xs text-zinc-400">
                    Contabiliza cada avanço confirmado para a próxima transmissão.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={scrollLimitEnabled}
                  onChange={(e) => setScrollLimitEnabled(e.target.checked)}
                  className="w-5 h-5 accent-rose-600 cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between gap-4 p-3 rounded-xl bg-zinc-950/70 border border-zinc-800/80 cursor-pointer">
                <div>
                  <div className="text-sm font-medium text-white">Ativar limite do catálogo</div>
                  <div className="text-xs text-zinc-400">
                    Exibe o paywall quando o usuário tenta abrir uma transmissão além do limite permitido no catálogo.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={catalogLimitEnabled}
                  onChange={(e) => setCatalogLimitEnabled(e.target.checked)}
                  className="w-5 h-5 accent-rose-600 cursor-pointer"
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={savingSettings}
              className="btn-neon-rose btn-neon-float inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
            >
              <Save className="w-4 h-4" />
              {savingSettings ? 'Salvando...' : 'Salvar configurações'}
            </button>
          </form>
        )}

        {/* Tab 2: Plans & Pricing */}
        {activeTab === 'plans' && (
          <div className="grid lg:grid-cols-5 gap-6">
            <div className="lg:col-span-3 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold font-display text-white">
                  Planos Cadastrados
                </h2>
                <button
                  type="button"
                  onClick={clearPlanForm}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs text-zinc-200 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Novo plano
                </button>
              </div>

              <div className="space-y-2.5">
                {overview?.plans.map((plan) => (
                  <div
                    key={plan.planId}
                    className="p-4 rounded-xl bg-zinc-900/60 border border-zinc-800 flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-white truncate">
                          {plan.name}
                        </span>
                        <span className="text-xs text-zinc-500">·</span>
                        <span
                          className={`text-xs font-medium ${
                            plan.active ? 'text-emerald-400' : 'text-zinc-500'
                          }`}
                        >
                          {plan.active ? 'Ativo' : 'Inativo'}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-400 mt-0.5 truncate">{plan.description}</p>
                      <div className="text-xs text-zinc-500 mt-1 font-mono tabular-nums">
                        {INTERVAL_TEXT[plan.interval]} · {plan.durationDays} dias
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right">
                        <div className="text-base font-bold font-mono tabular-nums text-white">
                          R$ {plan.price.toFixed(2).replace('.', ',')}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => selectPlanForEdit(plan)}
                        className="px-3 py-2 min-h-[38px] rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-white transition-colors cursor-pointer"
                      >
                        Editar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <form
              onSubmit={handleSavePlan}
              className="lg:col-span-2 rounded-2xl bg-zinc-900/60 border border-zinc-800 p-5 space-y-4 h-fit"
            >
              <h3 className="text-sm font-semibold font-display text-white">
                {editingPlanId ? 'Editar Plano' : 'Criar Novo Plano'}
              </h3>

              <div className="space-y-1.5">
                <label className="block text-xs text-zinc-400">Nome do plano</label>
                <input
                  type="text"
                  required
                  value={planName}
                  onChange={(e) => setPlanName(e.target.value)}
                  placeholder="Ex.: Passe Mensal Ilimitado"
                  className="w-full px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-sm text-white focus:outline-none focus:border-rose-500"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs text-zinc-400">Descrição</label>
                <input
                  type="text"
                  value={planDesc}
                  onChange={(e) => setPlanDesc(e.target.value)}
                  placeholder="Benefícios resumidos do plano"
                  className="w-full px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-sm text-white focus:outline-none focus:border-rose-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-xs text-zinc-400">Valor (BRL)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    required
                    value={planPrice}
                    onChange={(e) => setPlanPrice(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-sm font-mono tabular-nums text-white focus:outline-none focus:border-rose-500"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs text-zinc-400">Duração (dias)</label>
                  <input
                    type="number"
                    min="1"
                    max="3650"
                    required
                    value={planDays}
                    onChange={(e) => setPlanDays(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-sm font-mono tabular-nums text-white focus:outline-none focus:border-rose-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 items-end">
                <div className="space-y-1.5">
                  <label className="block text-xs text-zinc-400">Periodicidade</label>
                  <select
                    value={planInterval}
                    onChange={(e) => setPlanInterval(e.target.value as SubscriptionInterval)}
                    className="w-full px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-sm text-white focus:outline-none focus:border-rose-500"
                  >
                    <option value="weekly">Semanal</option>
                    <option value="monthly">Mensal</option>
                    <option value="quarterly">Trimestral</option>
                    <option value="annual">Anual</option>
                  </select>
                </div>

                <label className="flex items-center gap-2 px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-zinc-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={planActive}
                    onChange={(e) => setPlanActive(e.target.checked)}
                    className="accent-rose-600"
                  />
                  Plano ativo
                </label>
              </div>

              <button
                type="submit"
                disabled={savingPlan}
                className="w-full py-2.5 px-4 min-h-[44px] rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                {savingPlan ? 'Salvando...' : editingPlanId ? 'Atualizar plano' : 'Cadastrar plano'}
              </button>
            </form>
          </div>
        )}

        {/* Tab 3: Blocked Users & Visitors */}
        {activeTab === 'blocked' && (
          <div className="rounded-2xl bg-zinc-900/60 border border-zinc-800 overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-zinc-800 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold font-display text-white">
                  Usuários e Visitantes Bloqueados
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Contas e visitantes que atingiram o limite gratuito e aguardam assinatura.
                </p>
              </div>
            </div>

            {!overview || overview.blockedActors.length === 0 ? (
              <div className="p-8 text-center text-sm text-zinc-400">
                Nenhum usuário bloqueado registrado até o momento.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-zinc-800 text-zinc-400 text-xs">
                      <th className="py-3 px-4 font-medium">Identificador</th>
                      <th className="py-3 px-4 font-medium">Tipo</th>
                      <th className="py-3 px-4 font-medium text-right">Tempo</th>
                      <th className="py-3 px-4 font-medium text-right">Scrolls</th>
                      <th className="py-3 px-4 font-medium">Motivo</th>
                      <th className="py-3 px-4 font-medium">Atualizado</th>
                      <th className="py-3 px-4 font-medium text-right">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70">
                    {overview.blockedActors.map((actor) => (
                      <tr key={actor.actorId} className="hover:bg-zinc-900/80">
                        <td className="py-3 px-4 font-medium text-white">
                          <div>{actor.email || actor.displayName || actor.actorId}</div>
                          {actor.email && (
                            <div className="text-[11px] font-mono text-zinc-500">
                              {actor.actorId}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-zinc-300">
                          {actor.actorType === 'user' ? 'Autenticado' : 'Visitante'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-zinc-200">
                          {formatDuration(actor.accumulatedSeconds)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-zinc-200">
                          {actor.scrollCount}
                        </td>
                        <td className="py-3 px-4 text-rose-400">
                          {actor.blockedReason === 'time_limit'
                            ? 'Limite de tempo'
                            : actor.blockedReason === 'catalog_limit'
                              ? 'Limite do catálogo'
                              : 'Limite de scrolls'}
                        </td>
                        <td className="py-3 px-4 text-zinc-400 font-mono tabular-nums text-xs">
                          {formatDate(actor.updatedAt)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => void handleResetActor(actor.actorId)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 cursor-pointer"
                            title="Reiniciar consumo gratuito (QA/Suporte)"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Resetar
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Tab 4: Active & Historical Subscribers */}
        {activeTab === 'subscribers' && (
          <div className="rounded-2xl bg-zinc-900/60 border border-zinc-800 overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-zinc-800">
              <h2 className="text-base font-semibold font-display text-white">
                Assinantes Ativos e Histórico
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Assinaturas confirmadas via webhook com controle automático de vencimento.
              </p>
            </div>

            {!overview || overview.allSubscriptions.length === 0 ? (
              <div className="p-8 text-center text-sm text-zinc-400">
                Nenhuma assinatura confirmada até o momento.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-zinc-800 text-zinc-400 text-xs">
                      <th className="py-3 px-4 font-medium">Usuário</th>
                      <th className="py-3 px-4 font-medium">Plano</th>
                      <th className="py-3 px-4 font-medium text-right">Valor</th>
                      <th className="py-3 px-4 font-medium">Periodicidade</th>
                      <th className="py-3 px-4 font-medium">Status</th>
                      <th className="py-3 px-4 font-medium">Ativação</th>
                      <th className="py-3 px-4 font-medium">Vencimento</th>
                      <th className="py-3 px-4 font-medium text-right">Controle</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70">
                    {overview.allSubscriptions.map((sub) => (
                      <tr key={sub.subscriptionId} className="hover:bg-zinc-900/80">
                        <td className="py-3 px-4 font-medium text-white">
                          <div>{sub.email || sub.displayName || sub.actorId}</div>
                          <div className="text-[11px] font-mono text-zinc-500">
                            {sub.subscriptionId}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-zinc-200">{sub.planName}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-white">
                          R$ {sub.amount.toFixed(2).replace('.', ',')}
                        </td>
                        <td className="py-3 px-4 text-zinc-300">
                          {INTERVAL_TEXT[sub.interval]}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`font-medium ${
                              sub.status === 'active'
                                ? 'text-emerald-400'
                                : sub.status === 'expired'
                                  ? 'text-amber-400'
                                  : 'text-zinc-400'
                            }`}
                          >
                            {sub.status === 'active'
                              ? 'Ativa'
                              : sub.status === 'expired'
                                ? 'Vencida'
                                : sub.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-zinc-400 font-mono tabular-nums text-xs">
                          {formatDate(sub.activatedAt)}
                        </td>
                        <td className="py-3 px-4 text-zinc-400 font-mono tabular-nums text-xs">
                          {formatDate(sub.expiresAt)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {sub.status === 'active' ? (
                            <button
                              type="button"
                              onClick={() => void handleExpireSubscription(sub.subscriptionId)}
                              className="px-2.5 py-1.5 rounded-lg bg-amber-950/60 hover:bg-amber-900/70 border border-amber-500/40 text-xs font-medium text-amber-200 transition-colors cursor-pointer"
                            >
                              Simular vencimento
                            </button>
                          ) : (
                            <span className="text-xs text-zinc-500">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
};
