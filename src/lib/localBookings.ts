import fs from "fs";
import path from "path";

export type LocalBooking = {
  reference: string;
  amount: number;
  currency: string;
  email: string;
  phone: string;
  customer_name: string;
  service: string;
  destination: string;
  date: string;
  description: string;
  status: string;
  paid_at: string | null;
};

const DATA_DIR = path.join(process.cwd(), ".data");
const DATA_FILE = path.join(DATA_DIR, "muvmonie-bookings.json");

export function hasSupabaseConfig() {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY),
  );
}

export function isLocalTestMode() {
  return process.env.SAFETAFI_LOCAL_TEST === "true" || process.env.NODE_ENV === "development";
}

function readAll(): Record<string, LocalBooking> {
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, "utf8")) as Record<string, LocalBooking>;
  } catch {
    return {};
  }
}

function writeAll(rows: Record<string, LocalBooking>) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify(rows, null, 2));
}

export function saveLocalBooking(booking: LocalBooking) {
  const rows = readAll();
  rows[booking.reference] = booking;
  writeAll(rows);
  return booking;
}

export function getLocalBooking(reference: string) {
  return readAll()[reference] || null;
}

export function updateLocalBooking(reference: string, patch: Partial<LocalBooking>) {
  const rows = readAll();
  const current = rows[reference];
  if (!current) return null;
  rows[reference] = { ...current, ...patch };
  writeAll(rows);
  return rows[reference];
}
