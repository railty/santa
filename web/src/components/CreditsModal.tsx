import {
  AlertTriangle,
  CheckCircle2,
  Clapperboard,
  CreditCard,
  Loader2,
  LogIn,
  Sparkles,
  Ticket,
  Wallet,
  X,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { useAuthStore } from "../store/useAuthStore";
import { useChatStore } from "../store/useChatStore";
import { formatCents, useCreditsStore } from "../store/useCreditsStore";

export function CreditsModal() {
  const open = useCreditsStore((s) => s.modalOpen);
  const closeCreditsModal = useCreditsStore((s) => s.closeCreditsModal);
  const balanceCents = useCreditsStore((s) => s.balanceCents);
  const paidBalanceCents = useCreditsStore((s) => s.paidBalanceCents);
  const promoBalanceCents = useCreditsStore((s) => s.promoBalanceCents);
  const stripeEnabled = useCreditsStore((s) => s.stripeEnabled);
  const pricing = useCreditsStore((s) => s.pricing);
  const insufficientContext = useCreditsStore((s) => s.insufficientContext);
  const redeeming = useCreditsStore((s) => s.redeeming);
  const redeemError = useCreditsStore((s) => s.redeemError);
  const redeemSuccess = useCreditsStore((s) => s.redeemSuccess);
  const redeemCoupon = useCreditsStore((s) => s.redeemCoupon);
  const clearRedeemFeedback = useCreditsStore((s) => s.clearRedeemFeedback);
  const topupLoadingCents = useCreditsStore((s) => s.topupLoadingCents);
  const topupError = useCreditsStore((s) => s.topupError);
  const topupSuccess = useCreditsStore((s) => s.topupSuccess);
  const startStripeTopup = useCreditsStore((s) => s.startStripeTopup);

  const authEnabled = useAuthStore((s) => s.enabled);
  const isAnonymous = useAuthStore((s) => s.isAnonymous);
  const openUpgradeModal = useAuthStore((s) => s.openUpgradeModal);
  const generateVideo = useChatStore((s) => s.generateVideo);

  const [codeInput, setCodeInput] = useState("");

  if (!open) return null;

  const canResumePendingVideo = Boolean(
    insufficientContext?.script && balanceCents >= insufficientContext.neededCents,
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await redeemCoupon(codeInput);
    if (ok) {
      setCodeInput("");
    }
  };

  const handleSignInToRedeem = () => {
    const script = insufficientContext?.script ?? null;
    closeCreditsModal();
    openUpgradeModal(script);
  };

  const handleGenerateNow = () => {
    const script = insufficientContext?.script;
    closeCreditsModal();
    if (script) {
      void generateVideo(script);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="credits-modal-title"
    >
      <div className="relative max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl shadow-black/30 dark:border-amber-400/25 dark:bg-slate-900 dark:shadow-black/60">
        <button
          type="button"
          onClick={closeCreditsModal}
          disabled={redeeming}
          aria-label="Close"
          className="absolute right-4 top-4 rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>

        {/* Header & Balance */}
        <div className="mb-4 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-full border border-amber-500/30 bg-amber-50 text-amber-600 dark:border-amber-400/30 dark:bg-amber-500/15 dark:text-amber-300">
            <Wallet className="h-5 w-5" />
          </div>
          <div>
            <h2 id="credits-modal-title" className="text-base font-semibold text-slate-900 dark:text-white">
              Workshop Credits
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              15s video: {formatCents(pricing.price15sCents)} &middot; 30s video:{" "}
              {formatCents(pricing.price30sCents)}
            </p>
          </div>
        </div>

        <div className="mb-5 flex items-center justify-between rounded-xl border border-amber-500/25 bg-gradient-to-r from-amber-50 to-rose-50 px-4 py-3.5 dark:border-amber-400/20 dark:from-amber-500/10 dark:to-red-950/30">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wider text-amber-800/80 dark:text-amber-300/80">
              Available Balance
            </p>
            <p className="mt-0.5 font-mono text-2xl font-bold text-slate-900 dark:text-white">
              {formatCents(balanceCents)}
            </p>
            {paidBalanceCents > 0 && (
              <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                Card: <span className="font-mono font-medium">{formatCents(paidBalanceCents)}</span>
                {promoBalanceCents > 0 ? (
                  <>
                    {" "}
                    &middot; Promo:{" "}
                    <span className="font-mono font-medium">{formatCents(promoBalanceCents)}</span>
                  </>
                ) : null}
              </p>
            )}
          </div>
          <div className="flex items-center gap-1 rounded-full bg-white/80 px-2.5 py-1 text-[11px] font-medium text-amber-700 shadow-2xs dark:bg-slate-950/60 dark:text-amber-300">
            <Sparkles className="h-3.5 w-3.5" />
            <span>
              {isAnonymous
                ? pricing.welcomeCreditCents > 0
                  ? "Welcome credit"
                  : "Guest wallet"
                : "Active wallet"}
            </span>
          </div>
        </div>

        {/* Insufficient credits warning */}
        {insufficientContext && !canResumePendingVideo && (
          <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-amber-500/35 bg-amber-50 px-3.5 py-3 text-xs leading-relaxed text-amber-900 dark:border-amber-400/30 dark:bg-amber-500/10 dark:text-amber-100">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              A <strong>{insufficientContext.durationMode}</strong> Santa video costs{" "}
              <strong>{formatCents(insufficientContext.neededCents)}</strong>, and your current
              balance is <strong>{formatCents(balanceCents)}</strong>. Redeem a coupon code below
              to top up.
            </span>
          </div>
        )}

        {/* Redeem success */}
        {redeemSuccess && (
          <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-50 px-3.5 py-3 text-xs text-emerald-800 dark:border-emerald-400/25 dark:bg-emerald-500/10 dark:text-emerald-200">
            <div className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <div>
                <p className="font-semibold">
                  Added {formatCents(redeemSuccess.amountCents)} to your wallet!
                </p>
                <p className="mt-0.5 opacity-90">
                  Coupon <code className="font-mono font-semibold">{redeemSuccess.code}</code>{" "}
                  redeemed. New balance: <strong>{formatCents(balanceCents)}</strong>.
                </p>
              </div>
            </div>

            {canResumePendingVideo && (
              <button
                type="button"
                onClick={handleGenerateNow}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-red-600 to-rose-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:from-red-500 hover:to-rose-500"
              >
                <Clapperboard className="h-3.5 w-3.5" />
                <span>
                  Generate {insufficientContext?.durationMode} Video Now (
                  {formatCents(insufficientContext?.neededCents ?? 0)})
                </span>
              </button>
            )}
          </div>
        )}

        {/* Redeem error */}
        {redeemError && (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:bg-red-950/60 dark:text-red-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-500 dark:text-red-400" />
            <span>{redeemError}</span>
          </div>
        )}

        {/* Stripe top-up success */}
        {topupSuccess && (
          <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-50 px-3.5 py-3 text-xs text-emerald-800 dark:border-emerald-400/25 dark:bg-emerald-500/10 dark:text-emerald-200">
            <div className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <div>
                <p className="font-semibold">
                  Added {formatCents(topupSuccess.amountCents)} via card!
                </p>
                <p className="mt-0.5 opacity-90">
                  Your payment succeeded. New balance: <strong>{formatCents(balanceCents)}</strong>.
                </p>
              </div>
            </div>

            {canResumePendingVideo && (
              <button
                type="button"
                onClick={handleGenerateNow}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-red-600 to-rose-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:from-red-500 hover:to-rose-500"
              >
                <Clapperboard className="h-3.5 w-3.5" />
                <span>
                  Generate {insufficientContext?.durationMode} Video Now (
                  {formatCents(insufficientContext?.neededCents ?? 0)})
                </span>
              </button>
            )}
          </div>
        )}

        {/* Stripe top-up error */}
        {topupError && (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:bg-red-950/60 dark:text-red-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-500 dark:text-red-400" />
            <span>{topupError}</span>
          </div>
        )}

        {/* Section 1: 6-Letter Coupon Redemption */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-white/10 dark:bg-white/[0.03]">
          <div className="mb-2.5 flex items-center gap-2">
            <Ticket className="h-4 w-4 text-red-600 dark:text-amber-400" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-800 dark:text-slate-200">
              Redeem Coupon Code
            </h3>
          </div>

          {authEnabled && isAnonymous ? (
            <div className="space-y-3">
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                Add your email or continue with Google before redeeming a coupon code so your
                credits stay safely tied to your account.
              </p>
              <button
                type="button"
                onClick={handleSignInToRedeem}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:from-red-500 hover:to-rose-500"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Sign in with Email or Google</span>
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-2.5">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Enter your 6-letter coupon code ($10, $25, $50, or $100).
              </p>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={codeInput}
                  onChange={(e) => {
                    const cleaned = e.target.value.replace(/[^a-zA-Z]/g, "").toUpperCase().slice(0, 6);
                    setCodeInput(cleaned);
                    if (redeemError || redeemSuccess) clearRedeemFeedback();
                  }}
                  placeholder="ABCDEF"
                  maxLength={6}
                  autoCapitalize="characters"
                  autoComplete="off"
                  spellCheck={false}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 font-mono text-sm font-semibold uppercase tracking-[0.25em] text-slate-900 placeholder:tracking-[0.25em] placeholder:text-slate-400 focus:border-red-500 focus:outline-none dark:border-white/15 dark:bg-slate-950 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-amber-400"
                />
                <button
                  type="submit"
                  disabled={redeeming || codeInput.length !== 6}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:from-red-500 hover:to-rose-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {redeeming ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  <span>Redeem</span>
                </button>
              </div>
            </form>
          )}

          <p className="mt-3 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
            Coupon credits have no cash value and cannot be refunded or redeemed for cash.{" "}
            <a
              href="/terms"
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-red-600 underline decoration-red-600/40 underline-offset-2 hover:text-red-500 dark:text-amber-400 dark:decoration-amber-400/40 dark:hover:text-amber-300"
            >
              Terms of Service
            </a>
            {" · "}
            <a
              href="/privacy"
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-red-600 underline decoration-red-600/40 underline-offset-2 hover:text-red-500 dark:text-amber-400 dark:decoration-amber-400/40 dark:hover:text-amber-300"
            >
              Privacy Policy
            </a>
            .
          </p>
        </div>

        {/* Section 2: Card / Stripe Top-Up */}
        <div
          className={`mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-white/10 dark:bg-white/[0.03] ${
            stripeEnabled ? "" : "opacity-85"
          }`}
        >
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CreditCard
                className={`h-4 w-4 ${
                  stripeEnabled
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-slate-500 dark:text-slate-400"
                }`}
              />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                Top Up with Card (Stripe)
              </h3>
            </div>
            {stripeEnabled ? (
              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                Secure Checkout
              </span>
            ) : (
              <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600 dark:bg-white/10 dark:text-slate-300">
                Coming Soon
              </span>
            )}
          </div>

          {stripeEnabled && authEnabled && isAnonymous ? (
            <div className="space-y-2.5">
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                Sign in with your email or Google to top up with a credit card so your balance stays
                tied to your account.
              </p>
              <button
                type="button"
                onClick={handleSignInToRedeem}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-50 dark:border-white/15 dark:bg-slate-950 dark:text-slate-100 dark:hover:bg-white/10"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Sign in to Top Up</span>
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-4 gap-2">
                {pricing.allowedTopupCents.map((cents) => {
                  const isBusy = topupLoadingCents === cents;
                  const disabled = !stripeEnabled || topupLoadingCents !== null || redeeming;
                  return (
                    <button
                      key={cents}
                      type="button"
                      disabled={disabled}
                      onClick={() => void startStripeTopup(cents)}
                      className={
                        stripeEnabled
                          ? "inline-flex items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white py-2 font-mono text-xs font-semibold text-slate-900 shadow-2xs transition hover:border-red-500 hover:bg-red-50/50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-white/15 dark:bg-slate-950 dark:text-white dark:hover:border-amber-400 dark:hover:bg-amber-400/10"
                          : "cursor-not-allowed rounded-lg border border-slate-200 bg-white py-2 font-mono text-xs font-semibold text-slate-400 dark:border-white/10 dark:bg-slate-950/60 dark:text-slate-500"
                      }
                    >
                      {isBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <span>${Math.round(cents / 100)}</span>
                      )}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                {stripeEnabled
                  ? "Prices in USD; applicable taxes are calculated at Stripe Checkout. Promo/coupon credits are always used before card credits."
                  : "Credit card top-ups via Stripe will be enabled in the next release."}
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
