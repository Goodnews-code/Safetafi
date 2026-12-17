import crypto from "crypto";
import { getSupabase } from "@/lib/supabase";
import {
  getLocalBooking,
  hasSupabaseConfig,
  saveLocalBooking,
  updateLocalBooking,
} from "@/lib/localBookings";

export const MUVMONIE_FEE_NGN = 50;

export type MuvmonieBooking = {
  name: string;
  email: string;
  phone: string;
  service: string;
  destination: string;
  date: string;
  description: string;
  amount: number;
  tripDirection?: "to_campus" | "from_campus";
};

type CheckoutSessionResponse = {
  ok?: boolean;
  sessionId?: string;
  checkoutUrl?: string;
  amount?: number;
  feeAmount?: number;
  payableAmount?: number;
  error?: string;
  message?: string;
};

type CheckoutStatusResponse = {
  ok?: boolean;
  sessionId?: string;
  status?: string;
  amount?: number;
  payableAmount?: number;
  customOrderId?: string | null;
  customerEmail?: string | null;
  error?: string;
};

type PricingRow = { label: string; amount: number; enabled?: boolean };

function apiBase() {
  return (process.env.MUVMONIE_API_BASE || "https://api.muvmonie.com").replace(/\/+$/, "");
}

export function muvmonieConfigured() {
  return Boolean(process.env.MUVMONIE_API_KEY);
}

function muvmonieHeaders(extra: Record<string, string> = {}) {
  return {
    "Content-Type": "application/json",
    "X-API-Key": process.env.MUVMONIE_API_KEY || "",
    ...extra,
  };
}

export function siteOrigin(req: Request) {
  const configured = (process.env.NEXT_PUBLIC_SITE_URL || "").replace(/\/+$/, "");
  if (configured) return configured;
  const url = new URL(req.url);
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || url.host;
  const proto = req.headers.get("x-forwarded-proto") || url.protocol.replace(":", "");
  return `${proto}://${host}`;
}

export function encodePendingDescription(sessionId: string, description: string) {
  return `[muvmonie:${sessionId}] ${description || ""}`.trim();
}

export function parseSessionId(description: string | null | undefined) {
  const match = String(description || "").match(/^\[muvmonie:([^\]]+)\]/);
  return match?.[1] || "";
}

export function verifyMuvmonieSignature(rawBody: string, signature: string, secret: string) {
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  const sig = signature.trim();
  if (!sig || sig.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

export async function createMuvmonieCheckout(input: {
  amount: number;
  customOrderId: string;
  customerEmail: string;
  redirectUrl: string;
}) {
  const res = await fetch(`${apiBase()}/v1/checkout`, {
    method: "POST",
    headers: muvmonieHeaders(),
    body: JSON.stringify(input),
  });
  const data = (await res.json().catch(() => null)) as CheckoutSessionResponse | null;
  if (!res.ok || !data?.ok || !data.sessionId || !data.checkoutUrl) {
    throw new Error(data?.error || data?.message || `MuvMonie checkout failed (HTTP ${res.status})`);
  }
  return data;
}

export async function getMuvmonieCheckoutStatus(sessionId: string) {
  const res = await fetch(
    `${apiBase()}/v1/checkout/status?sessionId=${encodeURIComponent(sessionId)}`,
  );
  const data = (await res.json().catch(() => null)) as CheckoutStatusResponse | null;
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `MuvMonie status failed (HTTP ${res.status})`);
  }
  return data;
}

async function loadSettingsMap(keys: string[]) {
  const map: Record<string, string> = {};
  if (!hasSupabaseConfig()) return map;
  const supabase = getSupabase();
  const { data } = await supabase.from("app_settings").select("key, value").in("key", keys);
  for (const row of data || []) {
    map[row.key] = row.value;
  }
  return map;
}

function parsePricing(raw: string | undefined, fallback: PricingRow[]) {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as PricingRow[];
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

/**
 * Resolve the live fare for a booking.
 * To-campus trips price by meeting point (service).
 * From-campus (return) trips price by drop-off destination.
 */
export async function resolveLiveServiceAmount(
  serviceLabel: string,
  options?: { destination?: string; tripDirection?: "to_campus" | "from_campus" },
) {
  const fallback: PricingRow[] = [
    { label: "Berger", amount: 11000, enabled: true },
    { label: "Oshodi", amount: 12000, enabled: true },
    { label: "Iyanapaja", amount: 12500, enabled: true },
    { label: "Abeokuta", amount: 12000, enabled: true },
    { label: "Ibadan", amount: 5000, enabled: true },
    { label: "Ikorodu", amount: 12500, enabled: true },
  ];

  const settings = await loadSettingsMap(["trip_direction", "service_pricing", "return_pricing"]);
  const tripDirection =
    options?.tripDirection ||
    ((settings.trip_direction as "to_campus" | "from_campus" | undefined) ?? "to_campus");

  const outbound = parsePricing(settings.service_pricing, fallback);
  const returning = parsePricing(settings.return_pricing, fallback);

  if (tripDirection === "from_campus") {
    const label = options?.destination || serviceLabel;
    const match = returning.find((item) => item.label === label && item.enabled !== false);
    return match ? Number(match.amount) : null;
  }

  const match = outbound.find((item) => item.label === serviceLabel && item.enabled !== false);
  return match ? Number(match.amount) : null;
}

export async function recordConfirmedBooking(input: {
  customOrderId: string;
  amount: number;
  email?: string | null;
  paidAt?: string | null;
  transactionId?: string | null;
}) {
  if (!hasSupabaseConfig()) {
    const existing = getLocalBooking(input.customOrderId);
    if (existing?.status === "success") {
      return { alreadyRecorded: true, booking: existing };
    }
    const paidAt = input.paidAt || new Date().toISOString();
    if (existing) {
      const booking = updateLocalBooking(input.customOrderId, {
        status: "success",
        paid_at: paidAt,
        email: input.email || existing.email,
      });
      return { alreadyRecorded: false, booking };
    }
    const booking = saveLocalBooking({
      reference: input.customOrderId,
      amount: input.amount,
      currency: "NGN",
      email: input.email || "",
      phone: "",
      customer_name: "",
      service: "",
      destination: "",
      date: "",
      description: input.transactionId ? `MuvMonie ${input.transactionId}` : "MuvMonie payment",
      status: "success",
      paid_at: paidAt,
    });
    return { alreadyRecorded: false, booking };
  }

  const supabase = getSupabase();
  const { data: existing } = await supabase
    .from("transactions")
    .select("reference, status, email, amount")
    .eq("reference", input.customOrderId)
    .maybeSingle();

  if (existing?.status === "success") {
    return { alreadyRecorded: true, booking: existing };
  }

  const paidAt = input.paidAt || new Date().toISOString();
  if (existing) {
    const { error } = await supabase
      .from("transactions")
      .update({
        status: "success",
        paid_at: paidAt,
        amount: existing.amount || input.amount,
        email: input.email || existing.email,
      })
      .eq("reference", input.customOrderId);
    if (error) throw new Error(error.message);
    return { alreadyRecorded: false, booking: existing };
  }

  const { error } = await supabase.from("transactions").insert([
    {
      reference: input.customOrderId,
      amount: input.amount,
      currency: "NGN",
      email: input.email || "",
      phone: "",
      customer_name: "",
      service: "",
      destination: "",
      date: "",
      description: input.transactionId ? `MuvMonie ${input.transactionId}` : "MuvMonie payment",
      status: "success",
      paid_at: paidAt,
    },
  ]);
  if (error) throw new Error(error.message);
  return { alreadyRecorded: false, booking: null };
}
