import { AlertTriangle, ArrowLeft, KeyRound, Loader2, Mail, Sparkles, Wallet, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { trackEmailGateStep } from "../lib/analytics";
import { useAuthStore } from "../store/useAuthStore";
import { formatCents, useCreditsStore } from "../store/useCreditsStore";

function isEmbeddedInAppBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return /FBAN|FBAV|FB_IAB|Instagram|Line\/|MicroMessenger|TikTok|Snapchat/i.test(ua);
}

export function AuthUpgradeModal() {
  const open = useAuthStore((s) => s.upgradeModalOpen);
  const closeUpgradeModal = useAuthStore((s) => s.closeUpgradeModal);
  const pendingScript = useAuthStore((s) => s.pendingScript);
  const otpEmail = useAuthStore((s) => s.otpEmail);
  const isSubmitting = useAuthStore((s) => s.isSubmitting);
  const authError = useAuthStore((s) => s.authError);
  const requestEmailUpgrade = useAuthStore((s) => s.requestEmailUpgrade);
  const verifyEmailOtp = useAuthStore((s) => s.verifyEmailOtp);
  const resetOtpStep = useAuthStore((s) => s.resetOtpStep);
  const continueWithGoogle = useAuthStore((s) => s.continueWithGoogle);

  const pricing = useCreditsStore((s) => s.pricing);

  const [emailInput, setEmailInput] = useState("");
  const [otpInput, setOtpInput] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resentNotice, setResentNotice] = useState(false);
  const autoSubmittedCodeRef = useRef<string | null>(null);
  const inAppWebView = isEmbeddedInAppBrowser();

  // Measure gate entry once per open.
  const wasOpenRef = useRef(false);
  useEffect(() => {
    if (open && !wasOpenRef.current) trackEmailGateStep("opened");
    wasOpenRef.current = open;
  }, [open ]);

  // Prefill the email if we restored a mid-OTP session after an app switch.
  useEffect(() => {
    if (otpEmail && !emailInput) setEmailInput(otpEmail);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [otpEmail]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = setTimeout(() => setResendCooldown((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendCooldown]);

  // Auto-submit as soon as 6 digits are in (typed, pasted, or autofilled) —
  // one less tap at the exact moment people abandon.
  useEffect(() => {
    if (!open || !otpEmail || isSubmitting) return;
    if (otpInput.length === 6 && autoSubmittedCodeRef.current !== otpInput) {
      autoSubmittedCodeRef.current = otpInput;
      void verifyEmailOtp(otpInput);
    }
  }, [open, otpEmail, otpInput, isSubmitting, verifyEmailOtp]);

  if (!open) return null;

  const pendingDuration = pendingScript?.durationMode ?? "30s";
  const pendingCostCents =
    pendingDuration === "15s" ? pricing.price15sCents : pricing.price30sCents;
  const welcomeCoversVideo = pricing.welcomeCreditCents >= pendingCostCents;
  const welcomeRemainingCents = Math.max(0, pricing.welcomeCreditCents - pendingCostCents);

  const handleEmailSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await requestEmailUpgrade(emailInput);
    if (ok) {
      trackEmailGateStep("code_sent");
      setOtpInput("");
      autoSubmittedCodeRef.current = null;
      setResentNotice(false);
      setResendCooldown(30);
    }
  };

  const handleResend = async () => {
    if (!otpEmail || resendCooldown > 0) return;
    const ok = await requestEmailUpgrade(otpEmail);
    if (ok) {
      trackEmailGateStep("code_resent");
      setOtpInput("");
      autoSubmittedCodeRef.current = null;
      setResentNotice(true);
      setResendCooldown(30);
    }
  };

  const handleOtpSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await verifyEmailOtp(otpInput);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-upgrade-title"
    >
      <div className="relative w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl shadow-black/30 dark:border-amber-400/25 dark:bg-slate-900 dark:shadow-black/60">
        <button
          type="button"
          onClick={closeUpgradeModal}
          disabled={isSubmitting}
          aria-label="Close"
          className="absolute right-4 top-4 rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="mb-4 flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-full border border-amber-500/30 bg-red-50 text-amber-600 dark:border-amber-400/30 dark:bg-red-950/80 dark:text-amber-300">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <h2 id="auth-upgrade-title" className="text-base font-semibold text-slate-900 dark:text-white">
              Where should Santa send the video?
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {pendingScript
                ? `Filming for ${pendingScript.childName} takes a few minutes.`
                : "Sign in so we can email you when your video is ready."}
            </p>
          </div>
        </div>

        <p className="mb-4 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          {inAppWebView
            ? "You don't need to wait on this page. Enter your email for a quick 6-digit code — we'll start filming right away and email you a link as soon as your video is ready."
            : "You don't need to wait on this page. Add your email or continue with Google — we'll queue the video right away and email you a link as soon as it's ready to watch and download."}
        </p>

        {pendingScript && (
          <div className="mb-5 rounded-xl border border-emerald-500/25 bg-emerald-50/80 px-3.5 py-3 text-xs text-emerald-950 dark:border-emerald-400/20 dark:bg-emerald-500/10 dark:text-emerald-100">
            <div className="flex items-center justify-between gap-2 font-semibold">
              <span className="inline-flex items-center gap-1.5 text-emerald-800 dark:text-emerald-300">
                <Wallet className="h-3.5 w-3.5 shrink-0" />
                {pendingDuration} video: {formatCents(pendingCostCents)} credit
              </span>
              {welcomeCoversVideo && (
                <span className="rounded-full bg-emerald-600/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-400/20 dark:text-emerald-200">
                  No card required
                </span>
              )}
            </div>
            {pendingScript.lines[0] && (
              <p className="mt-1.5 truncate text-[11px] italic leading-snug text-emerald-900/80 dark:text-emerald-200/80">
                &ldquo;{pendingScript.lines[0]}&rdquo;
              </p>
            )}
            <ul className="mt-1.5 space-y-1 text-[11px] leading-snug text-emerald-900/90 dark:text-emerald-200/90">
              {pricing.welcomeCreditCents > 0 ? (
                <li>
                  <strong>New accounts:</strong> Includes{" "}
                  <strong className="font-mono">{formatCents(pricing.welcomeCreditCents)}</strong>{" "}
                  free welcome credit
                  {welcomeCoversVideo ? (
                    <>
                      {" "}
                      (<strong className="font-mono">{formatCents(welcomeRemainingCents)}</strong>{" "}
                      left after this video — $0.00 due today).
                    </>
                  ) : (
                    "."
                  )}
                </li>
              ) : (
                <li>
                  <strong>New accounts:</strong> Add credits or redeem a coupon after signing in to
                  generate this video.
                </li>
              )}
              <li>
                <strong>Returning accounts:</strong> Deducts{" "}
                <strong className="font-mono">{formatCents(pendingCostCents)}</strong> from your
                saved credit balance.
              </li>
            </ul>
          </div>
        )}

        {authError && (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:bg-red-950/60 dark:text-red-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-500 dark:text-red-400" />
            <span>{authError}</span>
          </div>
        )}

        {!otpEmail ? (
          <div className="space-y-4">
            {!inAppWebView && (
              <>
                <button
                  type="button"
                  onClick={() => void continueWithGoogle()}
                  disabled={isSubmitting}
                  className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 shadow-sm transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-white/15 dark:hover:bg-slate-100"
                >
                  {isSubmitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                      />
                    </svg>
                  )}
                  <span>Continue with Google</span>
                </button>

                <div className="flex items-center gap-3 text-xs text-slate-400 dark:text-slate-500">
                  <div className="h-px flex-1 bg-slate-200 dark:bg-white/10" />
                  <span>or use email</span>
                  <div className="h-px flex-1 bg-slate-200 dark:bg-white/10" />
                </div>
              </>
            )}

            <form onSubmit={handleEmailSubmit} className="space-y-3">
              <div>
                <label htmlFor="santa-upgrade-email" className="mb-1.5 block text-xs text-slate-600 dark:text-slate-300">
                  Email address
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="santa-upgrade-email"
                    type="email"
                    required
                    autoFocus
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="parent@example.com"
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-red-500 focus:bg-white focus:outline-none dark:border-white/15 dark:bg-slate-950 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-amber-400 dark:focus:bg-slate-950"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmitting || !emailInput.trim()}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-red-900/30 transition hover:from-red-500 hover:to-rose-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSubmitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Mail className="h-4 w-4" />
                )}
                <span>Email me the code — start filming</span>
              </button>
            </form>

            <p className="text-center text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
              {pendingScript
                ? `${pendingScript.childName}'s script is saved — if you switch apps to get the code, come back to this tab and you'll pick up right here. `
                : ""}
              We only use your email to sign you in and send your video link — never sold or shared
              for marketing.{" "}
              <a
                href="/privacy"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-red-600 underline decoration-red-600/40 underline-offset-2 hover:text-red-500 dark:text-amber-400 dark:decoration-amber-400/40 dark:hover:text-amber-300"
              >
                Privacy Policy
              </a>
              {" · "}
              <a
                href="/terms"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-red-600 underline decoration-red-600/40 underline-offset-2 hover:text-red-500 dark:text-amber-400 dark:decoration-amber-400/40 dark:hover:text-amber-300"
              >
                Terms
              </a>
            </p>
          </div>
        ) : (
          <form onSubmit={handleOtpSubmit} className="space-y-4">
            <div className="rounded-xl border border-amber-500/25 bg-amber-50 px-3.5 py-3 text-xs leading-relaxed text-amber-900 dark:border-amber-400/20 dark:bg-amber-500/10 dark:text-amber-100">
              We sent a 6-digit verification code to{" "}
              <strong className="font-semibold">{otpEmail}</strong>.
              {inAppWebView
                ? " Switch to your email, grab the code, then come back to this tab — your script is saved and this screen will be waiting."
                : " Enter the 6-digit code below (or click the link in your email) to verify and continue."}{" "}
              Don&apos;t see it within a minute? Check your spam or junk folder — it may have
              landed there.
              {resentNotice && (
                <span className="mt-1 block font-semibold">New code sent.</span>
              )}
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label htmlFor="santa-otp-code" className="text-xs text-slate-600 dark:text-slate-300">
                  Verification code
                </label>
                <button
                  type="button"
                  disabled={isSubmitting || resendCooldown > 0}
                  onClick={() => void handleResend()}
                  className="text-[11px] font-medium text-amber-700 hover:underline disabled:opacity-50 dark:text-amber-300"
                >
                  {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : "Resend code"}
                </button>
              </div>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="santa-otp-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  required
                  autoFocus
                  maxLength={6}
                  value={otpInput}
                  onChange={(e) =>
                    setOtpInput(e.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                  placeholder="123456"
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 pl-9 pr-3 font-mono text-sm tracking-widest text-slate-900 placeholder:text-slate-400 focus:border-red-500 focus:bg-white focus:outline-none dark:border-white/15 dark:bg-slate-950 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-amber-400 dark:focus:bg-slate-950"
                />
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={resetOtpStep}
                disabled={isSubmitting}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-slate-100 px-3 py-2.5 text-xs font-medium text-slate-700 transition hover:bg-slate-200 disabled:opacity-50 dark:border-white/15 dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back
              </button>
              <button
                type="submit"
                disabled={isSubmitting || !otpInput.trim()}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-red-900/30 transition hover:from-red-500 hover:to-rose-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                <span>Verify &amp; start filming</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
