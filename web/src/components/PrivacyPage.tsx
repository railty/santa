import { ArrowLeft, Moon, ShieldCheck, Sparkles, Sun } from "lucide-react";
import { useUiStore } from "../store/useUiStore";

const EFFECTIVE_DATE = "December 14, 2026";

export function PrivacyPage() {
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
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Privacy Policy
            </h1>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Effective Date: {EFFECTIVE_DATE}
            </p>
          </div>
        </div>

        <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 text-sm leading-relaxed text-slate-700 shadow-2xs sm:p-8 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-300">
          <section className="space-y-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              1. Overview
            </h2>
            <p>
              Santa&apos;s Video Workshop (&ldquo;we,&rdquo; &ldquo;our,&rdquo; or the
              &ldquo;Service&rdquo;) respects your family&apos;s privacy. This Privacy Policy
              explains what information we collect, how we use it, and the choices you have.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              2. How We Use Your Email Address
            </h2>
            <p>
              Your email address is used{" "}
              <strong className="text-slate-900 dark:text-white">
                strictly to operate your account and deliver your videos
              </strong>
              —specifically to send sign-in verification codes, email you a link when your Santa
              video is ready to watch and download, and provide payment receipts or essential
              account notices.
            </p>
            <p>
              We{" "}
              <strong className="text-slate-900 dark:text-white">
                never sell, rent, or share your email address with third parties for marketing or
                advertising
              </strong>
              , and we do not send unsolicited promotional newsletters.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              3. Information We Collect
            </h2>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>
                <strong>Account Information:</strong> Your email address (and basic profile
                information if you sign in with Google) so your Workshop Credits, chats, and
                completed videos stay linked to your account.
              </li>
              <li>
                <strong>Holiday Greeting Prompts &amp; Videos:</strong> The chat messages, scripts,
                and scene selections you submit (which may include a child&apos;s first name, age,
                or holiday details entered by a parent or guardian) along with the videos generated
                from them.
              </li>
              <li>
                <strong>Payment Information:</strong> Credit purchases are processed securely by{" "}
                <strong>Stripe</strong>. We do not collect or store your credit card numbers; we
                only receive transaction metadata (such as credit amount and payment status).
              </li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              4. Essential Service Providers
            </h2>
            <p>
              We do not share your personal information with outside parties except with the
              essential infrastructure providers needed to run the Service (such as authentication
              and database hosting, transactional email delivery, payment processing via Stripe, and
              AI script/video generation). These providers process data solely to perform their
              services on our behalf.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              5. Children&apos;s Privacy
            </h2>
            <p>
              Santa&apos;s Video Workshop is intended for use by parents, legal guardians, and
              adults creating personalized holiday greetings. We do not knowingly collect personal
              information directly from children under 13. Please avoid entering sensitive personal
              details (such as full names, home addresses, or school names) in greeting prompts.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              6. Data Retention &amp; Deletion
            </h2>
            <p>
              We keep your account, chat history, and generated videos so you can revisit and
              download them. You can delete individual chats directly in the app, and you may
              request deletion of your account or generated videos at any time via the{" "}
              <strong>Support &amp; Feedback</strong> option in Settings.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              7. Changes &amp; Contact
            </h2>
            <p>
              We may update this Privacy Policy from time to time by posting the revised version on
              this page with an updated effective date. If you have questions or privacy requests,
              please reach out via the <strong>Support &amp; Feedback</strong> option in Settings.
              You can also review our{" "}
              <a
                href="/terms"
                className="font-medium text-red-600 underline decoration-red-600/40 underline-offset-2 hover:text-red-500 dark:text-amber-400 dark:decoration-amber-400/40 dark:hover:text-amber-300"
              >
                Terms of Service
              </a>
              .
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
