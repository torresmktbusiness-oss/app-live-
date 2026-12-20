import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CreditCard,
  ExternalLink,
  Lock,
  QrCode,
  ShieldCheck,
  X,
  Zap,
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
      const preferred =
        availablePlans.find((p) => p.interval === 'monthly') ?? availablePlans[0];
      setSelectedPlanId(preferred.planId);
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

  const safeCheckoutUrl = (() => {
    const raw = selectedPlan?.checkoutUrl;
    if (!raw) return null;
    try {
      const parsed = new URL(raw);
      return parsed.protocol === 'https:' ? parsed.toString() : null;
    } catch {
      return null;
    }
  })();

  const displayPrice = selectedPlan?.price ?? 9.9;
  const formattedPrice = displayPrice.toFixed(2).replace('.', ',');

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
      className="animate-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/90 backdrop-blur-md overflow-y-auto"
    >
      <div className="animate-modal-enter relative w-full max-w-[420px] rounded-3xl bg-[#09090b] border border-rose-500/45 shadow-[0_0_60px_-12px_rgba(244,63,94,0.35)] overflow-hidden my-auto">
        <div className="animate-stage-glow pointer-events-none absolute -top-24 inset-x-10 h-44 bg-rose-600/25 blur-3xl rounded-full" />

        {/* Only show close button when opened voluntarily BEFORE reaching the free limit */}
        {!isHardLocked && onDismissOptional && (
          <button
            type="button"
            onClick={onDismissOptional}
            aria-label="Voltar às transmissões"
            className="btn-neon-glass absolute top-4 right-4 z-10 w-10 h-10 min-w-[44px] min-h-[44px] rounded-full bg-zinc-900/90 hover:bg-zinc-800 flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}

        <div className="relative p-6 sm:p-7 space-y-5">
          {step === 'offer' ? (
            <>
              {/* Centered Header Matching Reference Structure in DramasLive Red & Typography */}
              <div className="space-y-3 text-center pt-1">
                <div className="mx-auto w-12 h-12 rounded-2xl bg-rose-500/10 border border-rose-500/40 shadow-[0_0_24px_rgba(244,63,94,0.25)] flex items-center justify-center text-rose-500">
                  <Lock className="w-5 h-5" />
                </div>

                <h2
                  id="paywall-title"
                  className="text-2xl sm:text-[26px] font-bold font-display text-white tracking-tight uppercase leading-tight text-balance"
                >
                  SEU ACESSO GRATUITO TERMINOU!
                </h2>

                <p className="text-sm text-zinc-400 leading-relaxed max-w-xs mx-auto">
                  Assine agora para continuar assistindo a todas as transmissões sem limites.
                </p>
              </div>

              {/* Centered Featured Red Price Box */}
              {availablePlans.length <= 1 ? (
                <div className="rounded-2xl border border-rose-500/35 bg-zinc-900/50 px-5 py-5 text-center space-y-3">
                  <div className="inline-flex items-center justify-center gap-1.5 text-xs font-bold font-display tracking-wider uppercase text-rose-400">
                    <Zap className="w-3.5 h-3.5 fill-rose-400" />
                    <span>{selectedPlan?.name ?? 'Liberação Acesso Completo'}</span>
                  </div>

                  <div className="flex items-baseline justify-center gap-1.5">
                    <span className="text-base font-bold font-display text-rose-500">R$</span>
                    <span className="text-5xl font-bold font-display tabular-nums tracking-tight text-rose-500 drop-shadow-[0_0_22px_rgba(244,63,94,0.45)]">
                      {formattedPrice}
                    </span>
                  </div>

                  <p className="text-xs font-medium text-zinc-400">
                    {selectedPlan?.durationDays ?? 30} dias{' '}
                    {INTERVAL_LABELS[selectedPlan?.interval ?? 'monthly'] ?? 'por mês'} · Sem interrupções
                  </p>

                  <div className="pt-2 border-t border-zinc-800/80">
                    <ul className="space-y-1.5 text-left">
                      {BENEFITS.map((benefit) => (
                        <li key={benefit} className="flex items-center gap-2 text-xs text-zinc-300">
                          <Check className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                          <span>{benefit}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="space-y-2">
                    {availablePlans.map((plan) => {
                      const selected = plan.planId === selectedPlan?.planId;
                      return (
                        <button
                          key={plan.planId}
                          type="button"
                          onClick={() => setSelectedPlanId(plan.planId)}
                          className={`w-full text-left p-4 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-4 ${
                            selected
                              ? 'bg-rose-950/30 border-rose-500/70'
                              : 'bg-zinc-900/50 border-zinc-800 hover:border-zinc-700'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-semibold font-display text-white truncate">
                              {plan.name}
                            </div>
                            <div className="text-xs text-zinc-400 truncate mt-0.5">
                              {plan.durationDays} dias de acesso ilimitado
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-xl font-bold font-display tabular-nums text-rose-400">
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

                  <ul className="space-y-1.5 rounded-2xl border border-zinc-800/80 bg-zinc-900/40 p-3.5">
                    {BENEFITS.map((benefit) => (
                      <li key={benefit} className="flex items-center gap-2 text-xs text-zinc-300">
                        <Check className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                        <span>{benefit}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-500/40 text-xs text-rose-200 text-center">
                  {errorMsg}
                </div>
              )}

              {/* Full-Width Red CTA Button */}
              <div className="space-y-3 pt-1">
                {safeCheckoutUrl ? (
                  <a
                    href={safeCheckoutUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-neon-rose btn-neon-float w-full py-4 px-5 min-h-[52px] rounded-2xl text-white text-sm font-bold font-display tracking-wide uppercase flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>DESBLOQUEAR ACESSO COMPLETO</span>
                    <ExternalLink className="w-4 h-4 shrink-0" />
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled={isProcessing || !selectedPlan}
                    onClick={handleStartCheckout}
                    className="btn-neon-rose btn-neon-float w-full py-4 px-5 min-h-[52px] rounded-2xl disabled:opacity-50 text-white text-sm font-bold font-display tracking-wide uppercase cursor-pointer"
                  >
                    {isProcessing ? 'PREPARANDO CHECKOUT...' : 'DESBLOQUEAR ACESSO COMPLETO'}
                  </button>
                )}

                <div className="flex items-center justify-between gap-3 text-xs text-zinc-400 px-1">
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-rose-400" />
                    Liberação imediata
                  </span>
                  {!user ? (
                    <button
                      type="button"
                      onClick={() => void onSignInGoogle()}
                      className="text-zinc-300 hover:text-white underline underline-offset-4 cursor-pointer"
                    >
                      Já assinei · Entrar
                    </button>
                  ) : (
                    <span className="truncate max-w-[180px] text-zinc-400">
                      {user.email}
                    </span>
                  )}
                </div>
              </div>
            </>
          ) : (
            /* Step 2: Clean Payment Gateway & Webhook Confirmation */
            <div className="space-y-5">
              <div className="space-y-1 text-center">
                <p className="text-xs font-semibold font-display uppercase tracking-wider text-rose-400">
                  Checkout seguro · Liberação imediata
                </p>
                <h3 className="text-xl font-bold font-display text-white">
                  Finalizar assinatura
                </h3>
              </div>

              {checkoutSession && (
                <div className="p-4 rounded-2xl bg-zinc-900/70 border border-rose-500/30 space-y-2">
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
                    <span className="text-xl font-bold font-display tabular-nums text-rose-400">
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
                      ? 'bg-rose-950/35 border-rose-500/70 text-white'
                      : 'bg-zinc-900/60 border-zinc-800 text-zinc-300 hover:border-zinc-700'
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
                      ? 'bg-rose-950/35 border-rose-500/70 text-white'
                      : 'bg-zinc-900/60 border-zinc-800 text-zinc-300 hover:border-zinc-700'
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
                <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-500/40 text-xs text-rose-200 text-center">
                  {errorMsg}
                </div>
              )}

              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={handleConfirmPayment}
                  className="btn-neon-rose btn-neon-float w-full py-3.5 px-5 min-h-[48px] rounded-2xl disabled:opacity-50 text-white text-sm font-bold font-display uppercase tracking-wide cursor-pointer"
                >
                  {isProcessing ? 'Validando pagamento...' : 'Confirmar Pagamento'}
                </button>
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={() => setStep('offer')}
                  className="btn-neon-glass w-full py-2.5 px-4 min-h-[44px] rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white text-xs font-medium cursor-pointer"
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
