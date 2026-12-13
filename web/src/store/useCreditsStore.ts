import { create } from "zustand";
import { fetchCredits, redeemCouponCode } from "../api/client";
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
  hasWallet: boolean;
  pricing: CreditPricing;
  ledger: CreditLedgerItem[];
  loading: boolean;
  loaded: boolean;

  modalOpen: boolean;
  insufficientContext: InsufficientCreditContext | null;
  redeeming: boolean;
  redeemError: string | null;
  redeemSuccess: { code: string; amountCents: number } | null;

  loadCredits: () => Promise<void>;
  setBalanceCents: (cents: number) => void;
  getPriceForDuration: (mode: DurationMode) => number;
  openCreditsModal: (insufficient?: InsufficientCreditContext | null) => void;
  closeCreditsModal: () => void;
  clearRedeemFeedback: () => void;
  redeemCoupon: (code: string) => Promise<boolean>;
}

export const useCreditsStore = create<CreditsState>((set, get) => ({
  balanceCents: DEFAULT_PRICING.welcomeCreditCents,
  hasWallet: false,
  pricing: DEFAULT_PRICING,
  ledger: [],
  loading: false,
  loaded: false,

  modalOpen: false,
  insufficientContext: null,
  redeeming: false,
  redeemError: null,
  redeemSuccess: null,

  loadCredits: async () => {
    set({ loading: true });
    try {
      const summary = await fetchCredits();
      set({
        balanceCents: summary.balanceCents,
        hasWallet: summary.hasWallet,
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
    }),

  closeCreditsModal: () =>
    set({
      modalOpen: false,
      insufficientContext: null,
      redeemError: null,
      redeemSuccess: null,
    }),

  clearRedeemFeedback: () => set({ redeemError: null, redeemSuccess: null }),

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
      // Refresh full ledger in background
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
}));
