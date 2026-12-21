import { create } from "zustand";
import {
  confirmStripeTopup,
  createStripeCheckout,
  fetchCredits,
  redeemCouponCode,
} from "../api/client";
import { trackInitiateCheckout } from "../lib/analytics";
import type { CreditLedgerItem, CreditPricing, DurationMode, SantaScriptDraft } from "../types";

export interface InsufficientCreditContext {
  neededCents: number;
  durationMode: DurationMode;
  script?: SantaScriptDraft | null;
}

const DEFAULT_PRICING: CreditPricing = {
  welcomeCreditCents: 1000,
  price15sCents: 499,
  price30sCents: 899,
  allowedTopupCents: [1000, 2500, 5000, 10000],
};

export function formatCents(cents: number): string {
  const abs = Math.abs(cents);
  const formatted = `$${(abs / 100).toFixed(2)}`;
  return cents < 0 ? `-${formatted}` : formatted;
}

interface CreditsState {
  balanceCents: number;
  paidBalanceCents: number;
  promoBalanceCents: number;
  hasWallet: boolean;
  stripeEnabled: boolean;
  pricing: CreditPricing;
  ledger: CreditLedgerItem[];
  loading: boolean;
  loaded: boolean;

  modalOpen: boolean;
  insufficientContext: InsufficientCreditContext | null;
  redeeming: boolean;
  redeemError: string | null;
  redeemSuccess: { code: string; amountCents: number } | null;

  topupLoadingCents: number | null;
  topupError: string | null;
  topupSuccess: { amountCents: number } | null;

  loadCredits: () => Promise<void>;
  setBalanceCents: (cents: number) => void;
  getPriceForDuration: (mode: DurationMode) => number;
  openCreditsModal: (insufficient?: InsufficientCreditContext | null) => void;
  closeCreditsModal: () => void;
  clearRedeemFeedback: () => void;
  redeemCoupon: (code: string) => Promise<boolean>;
  startStripeTopup: (amountCents: number) => Promise<void>;
  confirmStripeTopupSession: (sessionId: string) => Promise<boolean>;
}

export const useCreditsStore = create<CreditsState>((set, get) => ({
  balanceCents: DEFAULT_PRICING.welcomeCreditCents,
  paidBalanceCents: 0,
  promoBalanceCents: DEFAULT_PRICING.welcomeCreditCents,
  hasWallet: false,
  stripeEnabled: false,
  pricing: DEFAULT_PRICING,
  ledger: [],
  loading: false,
  loaded: false,

  modalOpen: false,
  insufficientContext: null,
  redeeming: false,
  redeemError: null,
  redeemSuccess: null,

  topupLoadingCents: null,
  topupError: null,
  topupSuccess: null,

  loadCredits: async () => {
    set({ loading: true });
    try {
      const summary = await fetchCredits();
      const paid = summary.paidBalanceCents ?? 0;
      const promo = summary.promoBalanceCents ?? Math.max(0, summary.balanceCents - paid);
      set({
        balanceCents: summary.balanceCents,
        paidBalanceCents: paid,
        promoBalanceCents: promo,
        hasWallet: summary.hasWallet,
        stripeEnabled: Boolean(summary.stripeEnabled),
        pricing: summary.pricing ?? DEFAULT_PRICING,
        ledger: summary.ledger ?? [],
        loading: false,
        loaded: true,
      });
    } catch {
      set({ loading: false });
    }
  },

  setBalanceCents: (cents) => set({ balanceCents: Math.max(0, cents) }),

  getPriceForDuration: (mode) => {
    const { pricing } = get();
    return mode === "15s" ? pricing.price15sCents : pricing.price30sCents;
  },

  openCreditsModal: (insufficient = null) =>
    set({
      modalOpen: true,
      insufficientContext: insufficient,
      redeemError: null,
      redeemSuccess: null,
      topupError: null,
    }),

  closeCreditsModal: () =>
    set({
      modalOpen: false,
      insufficientContext: null,
      redeemError: null,
      redeemSuccess: null,
      topupError: null,
      topupSuccess: null,
    }),

  clearRedeemFeedback: () =>
    set({ redeemError: null, redeemSuccess: null, topupError: null, topupSuccess: null }),

  redeemCoupon: async (rawCode) => {
    const code = rawCode.trim().toUpperCase();
    if (!/^[A-Z]{6}$/.test(code)) {
      set({
        redeemError: "Please enter a valid 6-letter coupon code (A–Z).",
        redeemSuccess: null,
      });
      return false;
    }

    set({ redeeming: true, redeemError: null, redeemSuccess: null });
    try {
      const result = await redeemCouponCode(code);
      set({
        balanceCents: result.balanceCents,
        hasWallet: true,
        redeeming: false,
        redeemSuccess: { code: result.code, amountCents: result.amountCents },
      });
      // Refresh full ledger & split in background
      void get().loadCredits();
      return true;
    } catch (err) {
      set({
        redeeming: false,
        redeemError: err instanceof Error ? err.message : "Failed to redeem coupon code",
        redeemSuccess: null,
      });
      return false;
    }
  },

  startStripeTopup: async (amountCents) => {
    set({ topupLoadingCents: amountCents, topupError: null, topupSuccess: null });
    trackInitiateCheckout({
      contentName: "Workshop Credits Top-Up",
      contentCategory: "credits_topup",
      valueCents: amountCents,
    });
    try {
      const { url } = await createStripeCheckout(amountCents);
      window.location.assign(url);
    } catch (err) {
      set({
        topupLoadingCents: null,
        topupError: err instanceof Error ? err.message : "Failed to start Stripe Checkout",
      });
    }
  },

  confirmStripeTopupSession: async (sessionId) => {
    set({ topupError: null, topupSuccess: null, modalOpen: true });
    try {
      const res = await confirmStripeTopup(sessionId);
      if (!res.alreadyRecorded && typeof window !== "undefined") {
        const valueUsd = Number((res.amountCents / 100).toFixed(2));
        if (typeof window.gtag === "function") {
          window.gtag("event", "conversion", {
            send_to: "AW-18637816360/htlhCJeQtc0dEKiEmrdF",
            value: valueUsd,
            currency: "USD",
            transaction_id: sessionId,
          });
        }
        window.uetq = window.uetq || [];
        window.uetq.push("event", "purchase", {
          revenue_value: valueUsd,
          currency: "USD",
        });
        if (typeof window.fbq === "function") {
          window.fbq(
            "track",
            "Purchase",
            {
              value: valueUsd,
              currency: "USD",
            },
            { eventID: sessionId },
          );
        }
      }
      const paid = res.paidBalanceCents ?? get().paidBalanceCents;
      set({
        balanceCents: res.balanceCents,
        paidBalanceCents: paid,
        promoBalanceCents: Math.max(0, res.balanceCents - paid),
        hasWallet: true,
        topupSuccess: { amountCents: res.amountCents },
      });
      void get().loadCredits();
      return true;
    } catch (err) {
      set({
        topupError: err instanceof Error ? err.message : "Could not verify card payment yet",
      });
      return false;
    }
  },
}));
