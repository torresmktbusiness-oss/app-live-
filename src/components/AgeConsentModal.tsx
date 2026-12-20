import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';

interface AgeConsentModalProps {
  isOpen: boolean;
  onConfirm: () => void;
}

export const AgeConsentModal: React.FC<AgeConsentModalProps> = ({
  isOpen,
  onConfirm,
}) => {
  const [declined, setDeclined] = useState(false);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="age-consent-title"
      className="animate-modal-backdrop fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/95 backdrop-blur-lg overflow-y-auto"
    >
      <div className="animate-modal-enter relative w-full max-w-[400px] rounded-3xl bg-[#09090b] border border-rose-500/40 shadow-[0_0_60px_-14px_rgba(244,63,94,0.35)] overflow-hidden my-auto">
        <div className="animate-stage-glow pointer-events-none absolute -top-24 inset-x-10 h-44 bg-rose-600/25 blur-3xl rounded-full" />

        <div className="relative p-6 sm:p-7 text-center space-y-5">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-rose-500/10 border border-rose-500/45 shadow-[0_0_28px_rgba(244,63,94,0.32)] flex items-center justify-center">
            <span className="text-xl font-bold font-display text-rose-500 tracking-tight">
              18+
            </span>
          </div>

          {!declined ? (
            <>
              <div className="space-y-2">
                <h2
                  id="age-consent-title"
                  className="text-2xl font-bold font-display text-white tracking-tight text-balance"
                >
                  Conteúdo exclusivo para maiores de 18 anos
                </h2>
                <p className="text-sm text-zinc-400 leading-relaxed">
                  Ao continuar, você confirma que possui 18 anos ou mais e concorda em acessar transmissões ao vivo voltadas ao público adulto.
                </p>
              </div>

              <div className="space-y-3 pt-1">
                <button
                  type="button"
                  onClick={onConfirm}
                  className="btn-neon-rose btn-neon-float w-full py-3.5 px-5 min-h-[48px] rounded-2xl text-white text-sm font-bold font-display uppercase tracking-wide cursor-pointer"
                >
                  Tenho 18 anos ou mais
                </button>

                <button
                  type="button"
                  onClick={() => setDeclined(true)}
                  className="btn-neon-glass w-full py-2.5 px-4 min-h-[42px] rounded-xl bg-zinc-900/80 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 text-xs font-medium cursor-pointer"
                >
                  Sou menor de 18 anos
                </button>
              </div>

              <p className="inline-flex items-center justify-center gap-1.5 text-[11px] text-zinc-500 pt-1">
                <ShieldCheck className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                <span>Fica tranquilo, aqui você assiste e nada fica salvo!</span>
              </p>
            </>
          ) : (
            <div className="space-y-4">
              <div className="space-y-2">
                <h2
                  id="age-consent-title"
                  className="text-xl font-bold font-display text-white tracking-tight"
                >
                  Acesso restrito
                </h2>
                <p className="text-sm text-zinc-400 leading-relaxed">
                  Esta plataforma é permitida apenas para maiores de 18 anos. Feche esta guia ou volte quando atingir a maioridade.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setDeclined(false)}
                className="btn-neon-glass w-full py-2.5 px-4 min-h-[42px] rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white text-xs font-medium cursor-pointer"
              >
                Voltar
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
