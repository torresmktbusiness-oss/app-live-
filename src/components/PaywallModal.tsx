import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CreditCard,
  Lock,
  QrCode,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  completeGatewayPayment,
  createCheckoutOrder,
  type CheckoutSession,
} from '../services/accessApi';
import type { AccessStateResponse, BlockedReason, PlanConfig } from '../shared/types';

interface PaywallModalProps {
  isOpen: boolean;
  isHardLocked: boolean;
  blockedReason: BlockedReason;
  plans: PlanConfig[];
  user: User | null;
  onSignInGoogle: () => Promise<void>;
  onDismissOptional?: () => void;
  onSubscriptionConfirmed: (nextState: AccessStateResponse) => void;
}

const BENEFITS = [
  'Transmissões ao vivo ilimitadas.',
  'Navegação sem limites.',
  'Acesso contínuo às modelos disponíveis.',
  'Experiência completa sem interrupções.',
];

const INTERVAL_LABELS: Record<string, string> = {
  weekly: 'por semana',
  monthly: 'por mês',
  quarterly: 'por trimestre',
  annual: 'por ano',
};

export const PaywallModal: React.FC<PaywallModalProps> = ({
  isOpen,
  isHardLocked,
  plans,
  user,
  onSignInGoogle,
  onDismissOptional,
  onSubscriptionConfirmed,
}) => {
  const [step, setStep] = useState<'offer' | 'checkout'>('offer');
  const [selectedPlanId, setSelectedPlanId] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<'pix' | 'card'>('pix');
  const [checkoutSession, setCheckoutSession] = useState<CheckoutSession | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const availablePlans = useMemo(
    () => plans.filter((p) => !p.isRetentionOffer),
    [plans]
  );

  useEffect(() => {
    if (availablePlans.length > 0 && !availablePlans.some((p) => p.planId === selectedPlanId)) {
      setSelectedPlanId(availablePlans[0].planId);
    }
  }, [availablePlans, selectedPlanId]);

  useEffect(() => {
    if (!isOpen) {
      setStep('offer');
      setCheckoutSession(null);
      setErrorMsg(null);
    }
  }, [isOpen]);

  // Block Escape key whenever hard-locked so user cannot bypass paywall
  useEffect(() => {
    if (!isOpen || !isHardLocked) return;
    const blockEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', blockEsc, true);
    return () => window.removeEventListener('keydown', blockEsc, true);
  }, [isOpen, isHardLocked]);

  if (!isOpen) return null;

  const selectedPlan =
    availablePlans.find((p) => p.planId === selectedPlanId) ?? availablePlans[0] ?? plans[0] ?? null;

  const displayPrice = selectedPlan?.price ?? 19.9;

  const handleStartCheckout = async () => {
    if (!selectedPlan) {
      setErrorMsg('Nenhum plano ativo disponível no momento.');
      return;
    }
    setErrorMsg(null);
    setIsProcessing(true);
    try {
      const session = await createCheckoutOrder(selectedPlan.planId);
      setCheckoutSession(session);
      setStep('checkout');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao iniciar checkout.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleConfirmPayment = async () => {
    if (!checkoutSession) return;
    setErrorMsg(null);
    setIsProcessing(true);
    try {
      const result = await completeGatewayPayment({
        orderId: checkoutSession.orderId,
        checkoutToken: checkoutSession.checkoutToken,
        method: paymentMethod,
      });
      if (result.confirmed && result.accessState) {
        onSubscriptionConfirmed(result.accessState);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Não foi possível confirmar o pagamento.'
      );
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="paywall-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/90 backdrop-blur-md overflow-y-auto"
    >
      <div className="relative w-full max-w-md rounded-3xl bg-zinc-950 border border-zinc-800 shadow-2xl shadow-black/80 overflow-hidden my-auto">
        <div className="pointer-events-none absolute -top-24 inset-x-10 h-40 bg-rose-600/15 blur-3xl rounded-full" />

        {/* Only show close button when user opened modal voluntarily BEFORE reaching the 1-minute limit */}
        {!isHardLocked && onDismissOptional && (
          <button
            type="button"
            onClick={onDismissOptional}
            aria-label="Voltar às transmissões"
            className="absolute top-4 right-4 z-10 w-10 h-10 min-w-[44px] min-h-[44px] rounded-full bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 flex items-center justify-center text-zinc-400 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}

        <div className="relative p-6 sm:p-7 space-y-5">
          {step === 'offer' ? (
            <>
              {/* Clean Objective Header */}
              <div className="space-y-2.5 text-center">
                <div className="mx-auto w-11 h-11 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-400">
                  {isHardLocked ? <Lock className="w-5 h-5" /> : <Sparkles className="w-5 h-5" />}
                </div>

                <h2
                  id="paywall-title"
                  className="text-xl sm:text-2xl font-bold font-display text-white tracking-tight text-balance"
                >
                  {isHardLocked ? 'SEU ACESSO GRATUITO TERMINOU!' : 'LIBERE O ACESSO COMPLETO'}
                </h2>

                <p className="text-sm text-zinc-300 leading-relaxed">
                  Assine agora para continuar assistindo a todas as transmissões sem limites.
                </p>
              </div>

              {/* Clean Benefits List */}
              <ul className="space-y-2 bg-zinc-900/60 border border-zinc-800/80 rounded-2xl p-4">
                {BENEFITS.map((benefit) => (
                  <li key={benefit} className="flex items-center gap-2.5 text-xs sm:text-sm text-zinc-200">
                    <span className="w-4 h-4 rounded-full bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
                      <Check className="w-3 h-3 text-emerald-400" />
                    </span>
                    <span>{benefit}</span>
                  </li>
                ))}
              </ul>

              {/* Single Direct Price Card (or picker if multiple active plans configured) */}
              {availablePlans.length <= 1 ? (
                <div className="p-4 rounded-2xl bg-zinc-900/80 border border-rose-500/40 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white">
                      {selectedPlan?.name ?? 'Acesso Completo'}
                    </div>
                    <div className="text-xs text-zinc-400 mt-0.5">
                      {selectedPlan?.durationDays ?? 30} dias sem interrupções
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-2xl font-bold font-mono tabular-nums text-white">
                      R$ {displayPrice.toFixed(2).replace('.', ',')}
                    </div>
                    <div className="text-[11px] text-zinc-400">
                      {INTERVAL_LABELS[selectedPlan?.interval ?? 'monthly'] ?? 'por mês'}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  {availablePlans.map((plan) => {
                    const selected = plan.planId === selectedPlan?.planId;
                    return (
                      <button
                        key={plan.planId}
                        type="button"
                        onClick={() => setSelectedPlanId(plan.planId)}
                        className={`w-full text-left p-3.5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-4 ${
                          selected
                            ? 'bg-rose-950/30 border-rose-500/70'
                            : 'bg-zinc-900/60 border-zinc-800 hover:border-zinc-700'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-white truncate">
                            {plan.name}
                          </div>
                          <div className="text-xs text-zinc-400 truncate mt-0.5">
                            {plan.durationDays} dias de acesso ilimitado
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-lg font-bold font-mono tabular-nums text-white">
                            R$ {plan.price.toFixed(2).replace('.', ',')}
                          </div>
                          <div className="text-[11px] text-zinc-400">
                            {INTERVAL_LABELS[plan.interval] ?? plan.interval}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-500/40 text-xs text-rose-200">
                  {errorMsg}
                </div>
              )}

              {/* Primary CTA */}
              <div className="space-y-3">
                <button
                  type="button"
                  disabled={isProcessing || !selectedPlan}
                  onClick={handleStartCheckout}
                  className="w-full py-3.5 px-5 min-h-[48px] rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-sm font-bold tracking-wide transition-colors shadow-lg shadow-rose-950/50 cursor-pointer"
                >
                  {isProcessing ? 'PREPARANDO CHECKOUT...' : 'DESBLOQUEAR ACESSO COMPLETO'}
                </button>

                <div className="flex items-center justify-between gap-3 text-xs text-zinc-400">
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-zinc-400" />
                    Liberação imediata
                  </span>
                  {!user ? (
                    <button
                      type="button"
                      onClick={() => void onSignInGoogle()}
                      className="text-zinc-200 hover:text-white underline underline-offset-4 cursor-pointer"
                    >
                      Já assinei · Entrar
                    </button>
                  ) : (
                    <span className="truncate max-w-[180px] text-zinc-300">
                      {user.email}
                    </span>
                  )}
                </div>
              </div>
            </>
          ) : (
            /* Step 2: Clean Payment Gateway & Webhook Confirmation */
            <div className="space-y-5">
              <div className="space-y-1">
                <p className="text-xs font-medium text-rose-400">
                  Checkout seguro · Liberação imediata
                </p>
                <h3 className="text-xl font-bold font-display text-white">
                  Finalizar assinatura
                </h3>
              </div>

              {checkoutSession && (
                <div className="p-4 rounded-2xl bg-zinc-900 border border-zinc-800 space-y-2">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-zinc-400">Plano</span>
                    <span className="font-semibold text-white">{checkoutSession.planName}</span>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-zinc-400">Validade</span>
                    <span className="font-mono tabular-nums text-zinc-200">
                      {checkoutSession.durationDays} dias
                    </span>
                  </div>
                  <div className="h-px bg-zinc-800 my-1" />
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-zinc-300">Total a pagar</span>
                    <span className="text-lg font-bold font-mono tabular-nums text-white">
                      R$ {checkoutSession.amount.toFixed(2).replace('.', ',')}
                    </span>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setPaymentMethod('pix')}
                  className={`p-3 min-h-[48px] rounded-xl border text-left flex items-center gap-2.5 transition-colors cursor-pointer ${
                    paymentMethod === 'pix'
                      ? 'bg-rose-950/30 border-rose-500/70 text-white'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-700'
                  }`}
                >
                  <QrCode className="w-4 h-4 text-rose-400 shrink-0" />
                  <div>
                    <div className="text-xs font-semibold">PIX Instantâneo</div>
                    <div className="text-[11px] text-zinc-400">Na hora</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setPaymentMethod('card')}
                  className={`p-3 min-h-[48px] rounded-xl border text-left flex items-center gap-2.5 transition-colors cursor-pointer ${
                    paymentMethod === 'card'
                      ? 'bg-rose-950/30 border-rose-500/70 text-white'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-700'
                  }`}
                >
                  <CreditCard className="w-4 h-4 text-rose-400 shrink-0" />
                  <div>
                    <div className="text-xs font-semibold">Cartão</div>
                    <div className="text-[11px] text-zinc-400">Imediato</div>
                  </div>
                </button>
              </div>

              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-500/40 text-xs text-rose-200">
                  {errorMsg}
                </div>
              )}

              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={handleConfirmPayment}
                  className="w-full py-3.5 px-5 min-h-[48px] rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-bold transition-colors cursor-pointer"
                >
                  {isProcessing ? 'Validando pagamento...' : 'Confirmar Pagamento'}
                </button>
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={() => setStep('offer')}
                  className="w-full py-2.5 px-4 min-h-[44px] rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 text-xs font-medium transition-colors cursor-pointer"
                >
                  Voltar
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
