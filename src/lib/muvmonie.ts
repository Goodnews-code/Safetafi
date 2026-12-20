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

/** True when calling Supabase functions directly instead of api.muvmonie.com. */
function usesDirectFunctions() {
  return /supabase\.co\/functions\/v1$/i.test(apiBase());
}

function checkoutCreateUrl() {
  const base = apiBase();
  return usesDirectFunctions() ? `${base}/create-checkout` : `${base}/v1/checkout`;
}

function checkoutStatusUrl(sessionId: string) {
  const base = apiBase();
  const q = `sessionId=${encodeURIComponent(sessionId)}`;
  return usesDirectFunctions()
    ? `${base}/checkout-status?${q}`
    : `${base}/v1/checkout/status?${q}`;
}

export function muvmonieConfigured() {
  return Boolean(process.env.MUVMONIE_API_KEY);
}

function muvmonieHeaders(extra: Record<string, string> = {}) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
    // Cloudflare Browser Integrity Check on api.muvmonie.com blocks some
    // server/default clients with HTTP 403 (error 1010) without a UA.
    "User-Agent": "Safetafi-Server/1.0",
    "X-API-Key": process.env.MUVMONIE_API_KEY || "",
    ...extra,
  };

  // Direct function calls need the public anon key when verify_jwt is on
  // (checkout-status). Create-checkout itself allows the merchant API key alone.
  const anon = (process.env.MUVMONIE_ANON_KEY || "").trim();
  if (usesDirectFunctions() && anon) {
    headers.apikey = anon;
    headers.Authorization = `Bearer ${anon}`;
  }

  return headers;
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

export type MuvmonieLineItem = {
  name: string;
  quantity: number;
  unitPrice: number;
  sku?: string;
  category?: string;
};

export type MuvmonieCheckoutMetadata = {
  description?: string;
  lineItems?: MuvmonieLineItem[];
  booking?: {
    date?: string;
    time?: string;
    duration?: number;
    location?: string;
    staffName?: string;
    notes?: string;
  };
  [key: string]: unknown;
};

export async function createMuvmonieCheckout(input: {
  amount: number;
  customOrderId: string;
  customerEmail: string;
  customerName?: string;
  currency?: "NGN";
  redirectUrl: string;
  metadata?: MuvmonieCheckoutMetadata;
}) {
  const payload = {
    ...input,
    currency: input.currency || "NGN",
    ...(input.customerName ? { customerName: input.customerName.slice(0, 100) } : {}),
  };
  const res = await fetch(checkoutCreateUrl(), {
    method: "POST",
    headers: muvmonieHeaders(),
    body: JSON.stringify(payload),
  });
  const raw = await res.text();
  let data: CheckoutSessionResponse | null = null;
  try {
    data = JSON.parse(raw) as CheckoutSessionResponse;
  } catch {
    data = null;
  }
  if (!res.ok || !data?.ok || !data.sessionId || !data.checkoutUrl) {
    if (data?.error || data?.message) {
      throw new Error(data.error || data.message);
    }
    if (/1010/.test(raw)) {
      throw new Error(
        "MuvMonie gateway blocked this server request (Cloudflare 1010). " +
          "Set MUVMONIE_API_BASE to the Supabase functions URL to bypass it.",
      );
    }
    throw new Error(raw?.slice(0, 180) || `MuvMonie checkout failed (HTTP ${res.status})`);
  }
  return data;
}

export async function getMuvmonieCheckoutStatus(sessionId: string) {
  const res = await fetch(checkoutStatusUrl(sessionId), {
    headers: muvmonieHeaders(),
  });
  const raw = await res.text();
  let data: CheckoutStatusResponse | null = null;
  try {
    data = JSON.parse(raw) as CheckoutStatusResponse;
  } catch {
    data = null;
  }
  if (!res.ok || !data?.ok) {
    if (data?.error) throw new Error(data.error);
    if (/1010/.test(raw)) {
      throw new Error(
        "MuvMonie gateway blocked this server request (Cloudflare 1010). " +
          "Set MUVMONIE_API_BASE to the Supabase functions URL to bypass it.",
      );
    }
    throw new Error(raw?.slice(0, 180) || `MuvMonie status failed (HTTP ${res.status})`);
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

export type ConfirmedBookingInput = {
  customOrderId: string;
  amount: number;
  email?: string | null;
  paidAt?: string | null;
  transactionId?: string | null;
  customerName?: string | null;
  phone?: string | null;
  service?: string | null;
  destination?: string | null;
  date?: string | null;
  description?: string | null;
  sessionId?: string | null;
};

export type CheckoutDraft = {
  sessionId: string;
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

function draftSettingsKey(customOrderId: string) {
  return `muvmonie_draft:${customOrderId}`;
}

/** Store booking details off the ledger until payment succeeds. */
export async function saveCheckoutDraft(customOrderId: string, draft: CheckoutDraft) {
  if (!hasSupabaseConfig()) {
    // Local/dev fallback: keep draft beside local bookings file.
    saveLocalBooking({
      reference: `draft:${customOrderId}`,
      amount: draft.amount,
      currency: "NGN",
      email: draft.email,
      phone: draft.phone,
      customer_name: draft.name,
      service: draft.service,
      destination: draft.destination,
      date: draft.date,
      description: JSON.stringify({ ...draft, sessionId: draft.sessionId }),
      status: "draft",
      paid_at: null,
    });
    return;
  }

  const supabase = getSupabase();
  const { error } = await supabase.from("app_settings").upsert(
    [{ key: draftSettingsKey(customOrderId), value: JSON.stringify(draft) }],
    { onConflict: "key" },
  );
  if (error) throw new Error(error.message);
}

export async function loadCheckoutDraft(customOrderId: string): Promise<CheckoutDraft | null> {
  if (!hasSupabaseConfig()) {
    const row = getLocalBooking(`draft:${customOrderId}`);
    if (!row || row.status !== "draft") return null;
    try {
      return JSON.parse(row.description) as CheckoutDraft;
    } catch {
      return {
        sessionId: "",
        name: row.customer_name,
        email: row.email,
        phone: row.phone,
        service: row.service,
        destination: row.destination,
        date: row.date,
        description: "",
        amount: row.amount,
      };
    }
  }

  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("app_settings")
    .select("value")
    .eq("key", draftSettingsKey(customOrderId))
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data?.value) return null;
  try {
    return JSON.parse(data.value) as CheckoutDraft;
  } catch {
    return null;
  }
}

export async function clearCheckoutDraft(customOrderId: string) {
  if (!hasSupabaseConfig()) {
    updateLocalBooking(`draft:${customOrderId}`, { status: "cleared" });
    return;
  }
  const supabase = getSupabase();
  await supabase.from("app_settings").delete().eq("key", draftSettingsKey(customOrderId));
}

export function draftToConfirmedInput(
  customOrderId: string,
  draft: CheckoutDraft | null | undefined,
  extras?: Partial<ConfirmedBookingInput>,
): ConfirmedBookingInput | null {
  const name = extras?.customerName || draft?.name || "";
  const amount = Number(extras?.amount || draft?.amount || 0);
  if (!customOrderId || !amount) return null;

  return {
    customOrderId,
    amount,
    email: extras?.email || draft?.email || null,
    paidAt: extras?.paidAt || null,
    transactionId: extras?.transactionId || null,
    customerName: name || null,
    phone: extras?.phone || draft?.phone || null,
    service: extras?.service || draft?.service || null,
    destination: extras?.destination || draft?.destination || null,
    date: extras?.date || draft?.date || null,
    description: extras?.description || draft?.description || null,
    sessionId: extras?.sessionId || draft?.sessionId || null,
  };
}

function buildSuccessRow(input: ConfirmedBookingInput, paidAt: string) {
  const descriptionParts = [
    input.sessionId ? `[muvmonie:${input.sessionId}]` : "",
    input.description || "",
    input.transactionId ? `MuvMonie ${input.transactionId}` : "",
  ]
    .map((part) => String(part || "").trim())
    .filter(Boolean);

  return {
    reference: input.customOrderId,
    amount: input.amount,
    currency: "NGN",
    email: input.email || "",
    phone: input.phone || "",
    customer_name: input.customerName || "",
    service: input.service || "",
    destination: input.destination || "",
    date: input.date || "",
    description: descriptionParts.join(" ") || "MuvMonie payment",
    status: "success",
    paid_at: paidAt,
  };
}

/**
 * Insert/update a Safetafi transaction only after MuvMonie has confirmed payment.
 * Idempotent on `reference` so webhook + return-page can both call it safely.
 */
export async function recordConfirmedBooking(input: ConfirmedBookingInput) {
  const paidAt = input.paidAt || new Date().toISOString();
  const row = buildSuccessRow(input, paidAt);

  if (!hasSupabaseConfig()) {
    const existing = getLocalBooking(input.customOrderId);
    if (existing?.status === "success") {
      const booking = updateLocalBooking(input.customOrderId, {
        ...row,
        email: row.email || existing.email,
        phone: row.phone || existing.phone,
        customer_name: row.customer_name || existing.customer_name,
        service: row.service || existing.service,
        destination: row.destination || existing.destination,
        date: row.date || existing.date,
        description: row.description || existing.description,
        amount: existing.amount || row.amount,
        paid_at: existing.paid_at || paidAt,
      });
      return { alreadyRecorded: true, booking };
    }
    const booking = saveLocalBooking(row);
    return { alreadyRecorded: false, booking };
  }

  const supabase = getSupabase();
  const { data: existing } = await supabase
    .from("transactions")
    .select("*")
    .eq("reference", input.customOrderId)
    .maybeSingle();

  if (existing?.status === "success") {
    // Enrich a sparse webhook row with full customer details from the return page/draft.
    // Prefer the fuller booking amount/details when the first write was anonymous.
    const patch = {
      email: row.email || existing.email,
      phone: row.phone || existing.phone,
      customer_name: row.customer_name || existing.customer_name,
      service: row.service || existing.service,
      destination: row.destination || existing.destination,
      date: row.date || existing.date,
      description: row.description || existing.description,
      amount: row.customer_name || row.service ? (row.amount || existing.amount) : (existing.amount || row.amount),
      paid_at: existing.paid_at || paidAt,
      status: "success",
    };
    const { data, error } = await supabase
      .from("transactions")
      .update(patch)
      .eq("reference", input.customOrderId)
      .select("*")
      .maybeSingle();
    if (error) throw new Error(error.message);
    return { alreadyRecorded: true, booking: data || { ...existing, ...patch } };
  }

  if (existing) {
    // Replace any legacy pending row with the paid booking.
    const { data, error } = await supabase
      .from("transactions")
      .update(row)
      .eq("reference", input.customOrderId)
      .select("*")
      .maybeSingle();
    if (error) throw new Error(error.message);
    return { alreadyRecorded: false, booking: data };
  }

  const { data, error } = await supabase.from("transactions").insert([row]).select("*").maybeSingle();
  if (error) throw new Error(error.message);
  return { alreadyRecorded: false, booking: data };
}
