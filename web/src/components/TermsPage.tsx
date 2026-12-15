import { ArrowLeft, FileText, Moon, Sparkles, Sun } from "lucide-react";
import { useUiStore } from "../store/useUiStore";

const EFFECTIVE_DATE = "December 14, 2026";

export function TermsPage() {
  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);

  return (
    <div className="flex min-h-dvh flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/90 backdrop-blur-md dark:border-white/10 dark:bg-slate-950/85">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-3 sm:px-6">
          <a
            href="/"
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 transition hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Santa&apos;s Video Workshop</span>
          </a>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-slate-100 text-slate-600 transition hover:bg-slate-200 dark:border-white/10 dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10"
            >
              {theme === "dark" ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>
            <Sparkles className="h-4 w-4 text-amber-500 dark:text-amber-400" />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
        <div className="mb-8 flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-red-600/12 text-red-600 dark:bg-red-500/20 dark:text-red-300">
            <FileText className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Terms of Service
            </h1>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Effective Date: {EFFECTIVE_DATE}
            </p>
          </div>
        </div>

        <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 text-sm leading-relaxed text-slate-700 shadow-2xs sm:p-8 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-300">
          <section className="space-y-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              1. Acceptance of Terms
            </h2>
            <p>
              By accessing or using Santa&apos;s Video Workshop (the &ldquo;Service&rdquo;), you
              agree to be bound by these Terms of Service. If you do not agree to these terms,
              please do not use the Service.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              2. Description of the Service
            </h2>
            <p>
              Santa&apos;s Video Workshop lets you draft personalized holiday greeting scripts and
              generate short AI-powered Santa Claus videos for personal, family, and non-commercial
              use. Video generation is queued and processed asynchronously, and delivery times may
              vary based on demand.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              3. Accounts &amp; Guest Sessions
            </h2>
            <p>
              You may browse and draft scripts in a guest session, but redeeming coupon codes and
              generating videos requires signing in with a valid email address or Google account so
              your Workshop Credits and completed videos remain linked to your account. You are
              responsible for maintaining the security of your account credentials. For details on
              how we handle your email and data, see our{" "}
              <a
                href="/privacy"
                className="font-medium text-red-600 underline decoration-red-600/40 underline-offset-2 hover:text-red-500 dark:text-amber-400 dark:decoration-amber-400/40 dark:hover:text-amber-300"
              >
                Privacy Policy
              </a>
              .
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              4. Workshop Credits, Coupon Codes &amp; Refund Policy
            </h2>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>
                <strong>Workshop Credits:</strong> Credits in your wallet may only be used to
                generate videos within Santa&apos;s Video Workshop.
              </li>
              <li>
                <strong>Currency &amp; Taxes:</strong> All prices and Workshop Credits are in{" "}
                <strong className="text-slate-900 dark:text-white">US Dollars (USD)</strong>.
                Applicable sales tax, VAT, or GST is calculated and collected separately at checkout
                by our payment processor (Stripe) based on your billing location. The amount added
                to your Workshop Credit balance reflects the pre-tax credit amount you selected
                (for example, a $10.00 credit top-up adds $10.00 in Workshop Credits, plus any
                applicable taxes charged at checkout).
              </li>
              <li>
                <strong>No Cash Value / Non-Refundable Coupons:</strong> Promotional credits,
                welcome bonuses, and any credits added via coupon codes have{" "}
                <strong className="text-slate-900 dark:text-white">no cash value</strong>, are{" "}
                <strong className="text-slate-900 dark:text-white">non-transferable</strong>, and{" "}
                <strong className="text-slate-900 dark:text-white">
                  cannot be refunded, exchanged, or redeemed for cash
                </strong>
                .
              </li>
              <li>
                <strong>Coupon Expiration &amp; Limits:</strong> Coupon codes may have an expiration
                date and a maximum number of redemptions. Expired, disabled, or fully redeemed
                coupons cannot be used or reissued.
              </li>
              <li>
                <strong>Failed Video Generations:</strong> If a video generation job fails due to a
                system error, the credits deducted for that job are automatically returned to your
                Workshop Credit balance (not refunded as cash).
              </li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              5. Acceptable Use
            </h2>
            <p>
              You agree to use the Service only for lawful, family-friendly holiday greetings. You
              may not submit scripts or prompts that are abusive, hateful, harassing, sexually
              explicit, defamatory, or infringe on others&apos; rights, nor attempt to abuse coupon
              codes, automate bulk redemptions, or interfere with the Service&apos;s operation. We
              reserve the right to disable coupon codes or suspend accounts that violate these
              terms.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              6. AI-Generated Content
            </h2>
            <p>
              Scripts and videos are generated using artificial intelligence models. Because AI
              outputs can vary in pronunciation, visuals, or timing, we do not guarantee that every
              generated video will be error-free. You are responsible for reviewing generated videos
              before sharing them with children or others.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              7. Disclaimer &amp; Limitation of Liability
            </h2>
            <p>
              The Service is provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo; without
              warranties of any kind, express or implied. To the fullest extent permitted by law,
              Santa&apos;s Video Workshop and its operators shall not be liable for any indirect,
              incidental, special, or consequential damages arising from your use of the Service.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              8. Changes &amp; Contact
            </h2>
            <p>
              We may update these Terms of Service from time to time by posting the revised version
              on this page with an updated effective date. Continued use of the Service after
              changes take effect constitutes acceptance of the updated terms. If you have
              questions, please reach out via the <strong>Support &amp; Feedback</strong> option in
              Settings.
            </p>
          </section>
        </div>

        <div className="mt-6 text-center">
          <a
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 transition hover:text-red-500 dark:text-amber-400 dark:hover:text-amber-300"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Santa&apos;s Video Workshop
          </a>
        </div>
      </main>
    </div>
  );
}
