import React from 'react';
import { ShieldCheck } from 'lucide-react';
import { BrandLogo } from './BrandLogo';

interface WelcomeModalProps {
  isOpen: boolean;
  onContinue: () => void;
}

export const WelcomeModal: React.FC<WelcomeModalProps> = ({
  isOpen,
  onContinue,
}) => {
  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="welcome-title"
      className="animate-modal-backdrop fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/92 backdrop-blur-lg overflow-y-auto"
    >
      <div className="animate-modal-enter relative w-full max-w-[410px] rounded-3xl bg-[#09090b] border border-rose-500/40 shadow-[0_0_60px_-14px_rgba(244,63,94,0.35)] overflow-hidden my-auto">
        <div className="animate-stage-glow pointer-events-none absolute -top-24 inset-x-10 h-44 bg-rose-600/25 blur-3xl rounded-full" />

        <div className="relative p-6 sm:p-7 text-center space-y-5">
          <div className="space-y-2.5 pt-1">
            <h2
              id="welcome-title"
              className="text-xl sm:text-2xl font-bold font-display text-white tracking-tight"
            >
              Boas-Vindas ao
            </h2>
            <BrandLogo className="h-8 sm:h-9 mx-auto" />
          </div>

          <div className="space-y-3 text-sm text-zinc-300 leading-relaxed">
            <p>
              Aqui você está seguro(a), assiste o que quiser e nada fica salvo.
            </p>
            <p className="text-zinc-400">
              Visando garantir o melhor da sua experiência e a confidencialidade que você precisa 👀
            </p>
          </div>

          <div className="inline-flex items-center justify-center gap-2 text-xs font-medium text-rose-300">
            <ShieldCheck className="w-4 h-4 text-rose-400 shrink-0" />
            <span>Não enviamos nada para o seu celular!</span>
          </div>

          <div className="pt-1">
            <button
              type="button"
              onClick={onContinue}
              className="btn-neon-rose btn-neon-float w-full py-3.5 px-5 min-h-[48px] rounded-2xl text-white text-sm font-bold font-display uppercase tracking-wide cursor-pointer"
            >
              Começar a assistir
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
