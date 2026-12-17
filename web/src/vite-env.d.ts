/// <reference types="vite/client" />

declare const __APP_VERSION__: string;

interface Window {
  dataLayer?: unknown[];
  gtag?: (...args: unknown[]) => void;
  uetq?: unknown[];
  fbq?: (...args: unknown[]) => void;
}
