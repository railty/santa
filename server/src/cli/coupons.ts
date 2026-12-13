/**
 * Santa's Video Workshop — Coupon Management CLI
 *
 * Usage (from `server/`):
 *   npm run coupons:create -- --amount 25 --count 5 [--max-uses 1] [--note "beta"] [--code HOHOHO] [--expires 2027-01-01]
 *   npm run coupons:list
 *   npm run coupons:disable -- --code ABCDEF
 *   npm run coupons:enable -- --code ABCDEF
 */
import crypto from "node:crypto";
import { supabaseAdmin } from "../services/supabase.js";

const ALLOWED_DOLLARS = new Set([10, 25, 50, 100]);
// Excludes ambiguous letters I and O for easier reading/typing
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";

function generate6LetterCode(): string {
  const bytes = crypto.randomBytes(6);
  let out = "";
  for (let i = 0; i < 6; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

function parseFlags(argv: string[]): Record<string, string> {
  const flags: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith("--")) continue;
    const key = token.slice(2);
    const eqIdx = key.indexOf("=");
    if (eqIdx !== -1) {
      flags[key.slice(0, eqIdx)] = key.slice(eqIdx + 1);
    } else {
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        flags[key] = next;
        i += 1;
      } else {
        flags[key] = "true";
      }
    }
  }
  return flags;
}

function formatDollars(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function printUsage(): void {
  console.log(`
Santa's Video Workshop — Coupon CLI

Commands:
  create   Generate one or more 6-letter coupon codes ($10, $25, $50, or $100)
           Options:
             --amount <10|25|50|100>   Dollar value (required)
             --count <N>               Number of random codes to generate (default: 1)
             --code <ABCDEF>           Custom 6-letter code (overrides --count to 1)
             --max-uses <N>            Max total redemptions per code (default: 1)
             --note <text>             Optional admin label/note
             --expires <ISO-date>      Optional expiration timestamp (e.g. 2027-01-01)

  list     List recent coupon codes and redemption counts
           Options:
             --limit <N>               Max rows to display (default: 50)

  disable  Deactivate a coupon code
           Options:
             --code <ABCDEF>           Coupon code to disable (required)

  enable   Re-activate a coupon code
           Options:
             --code <ABCDEF>           Coupon code to enable (required)
`);
}

async function cmdCreate(flags: Record<string, string>): Promise<void> {
  if (!supabaseAdmin) {
    console.error("Error: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in .env");
    process.exit(1);
  }

  const amountDollars = Number(flags.amount);
  if (!ALLOWED_DOLLARS.has(amountDollars)) {
    console.error("Error: --amount must be one of 10, 25, 50, or 100 (dollars).");
    process.exit(1);
  }
  const amountCents = amountDollars * 100;

  const customCode = flags.code ? flags.code.trim().toUpperCase() : null;
  if (customCode && !/^[A-Z]{6}$/.test(customCode)) {
    console.error("Error: --code must be exactly 6 letters (A-Z).");
    process.exit(1);
  }

  const count = customCode ? 1 : Math.max(1, Math.min(100, Number(flags.count || 1)));
  if (!Number.isFinite(count) || count < 1) {
    console.error("Error: --count must be a positive integer (1-100).");
    process.exit(1);
  }

  const maxUses = Math.max(1, Number(flags["max-uses"] || 1));
  if (!Number.isFinite(maxUses) || maxUses < 1) {
    console.error("Error: --max-uses must be a positive integer.");
    process.exit(1);
  }

  const note = flags.note?.trim() || null;
  let expiresAt: string | null = null;
  if (flags.expires) {
    const parsed = new Date(flags.expires);
    if (Number.isNaN(parsed.getTime())) {
      console.error(`Error: invalid --expires date "${flags.expires}".`);
      process.exit(1);
    }
    expiresAt = parsed.toISOString();
  }

  const created: Array<{
    code: string;
    amount_cents: number;
    max_redemptions: number;
    note: string | null;
    expires_at: string | null;
  }> = [];

  for (let i = 0; i < count; i++) {
    let inserted = false;
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = customCode ?? generate6LetterCode();
      const { data, error } = await supabaseAdmin
        .from("santa_coupons")
        .insert({
          code,
          amount_cents: amountCents,
          max_redemptions: maxUses,
          note,
          expires_at: expiresAt,
        })
        .select("code, amount_cents, max_redemptions, note, expires_at")
        .single();

      if (!error && data) {
        created.push(data);
        inserted = true;
        break;
      }

      // Retry on duplicate code collision unless customCode was specified
      if (error?.code === "23505" && !customCode) {
        continue;
      }

      console.error(`Error creating coupon ${code}: ${error?.message || "unknown error"}`);
      process.exit(1);
    }

    if (!inserted) {
      console.error("Error: could not generate a unique 6-letter coupon code after 5 attempts.");
      process.exit(1);
    }
  }

  console.log(`\nCreated ${created.length} coupon code(s):\n`);
  console.table(
    created.map((c) => ({
      Code: c.code,
      Amount: formatDollars(c.amount_cents),
      MaxUses: c.max_redemptions,
      Expires: c.expires_at ? c.expires_at.slice(0, 10) : "Never",
      Note: c.note ?? "",
    })),
  );
}

async function cmdList(flags: Record<string, string>): Promise<void> {
  if (!supabaseAdmin) {
    console.error("Error: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in .env");
    process.exit(1);
  }

  const limit = Math.max(1, Math.min(200, Number(flags.limit || 50)));
  const { data, error } = await supabaseAdmin
    .from("santa_coupons")
    .select("code, amount_cents, redemption_count, max_redemptions, is_active, expires_at, note, created_at")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    console.error(`Error listing coupons: ${error.message}`);
    process.exit(1);
  }

  if (!data || data.length === 0) {
    console.log("No coupons found.");
    return;
  }

  console.table(
    data.map((c) => ({
      Code: c.code,
      Amount: formatDollars(c.amount_cents),
      Uses: `${c.redemption_count}/${c.max_redemptions}`,
      Active: c.is_active ? "Yes" : "No",
      Expires: c.expires_at ? String(c.expires_at).slice(0, 10) : "Never",
      Note: c.note ?? "",
      Created: String(c.created_at).slice(0, 10),
    })),
  );
}

async function cmdSetActive(flags: Record<string, string>, isActive: boolean): Promise<void> {
  if (!supabaseAdmin) {
    console.error("Error: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in .env");
    process.exit(1);
  }

  const code = flags.code?.trim().toUpperCase();
  if (!code || !/^[A-Z]{6}$/.test(code)) {
    console.error("Error: --code must be a 6-letter coupon code (A-Z).");
    process.exit(1);
  }

  const { data, error } = await supabaseAdmin
    .from("santa_coupons")
    .update({ is_active: isActive })
    .eq("code", code)
    .select("code, amount_cents, is_active")
    .maybeSingle();

  if (error) {
    console.error(`Error updating coupon ${code}: ${error.message}`);
    process.exit(1);
  }

  if (!data) {
    console.error(`Coupon ${code} not found.`);
    process.exit(1);
  }

  console.log(
    `Coupon ${data.code} (${formatDollars(data.amount_cents)}) is now ${data.is_active ? "ACTIVE" : "DISABLED"}.`,
  );
}

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2);
  const flags = parseFlags(rest);

  switch (command) {
    case "create":
      await cmdCreate(flags);
      break;
    case "list":
      await cmdList(flags);
      break;
    case "disable":
      await cmdSetActive(flags, false);
      break;
    case "enable":
      await cmdSetActive(flags, true);
      break;
    default:
      printUsage();
      process.exit(command ? 1 : 0);
  }
}

void main();
