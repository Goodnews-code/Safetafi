import { NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";

// Public endpoint — no auth required. Used by CheckoutPortal on load.
export async function GET() {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("app_settings")
    .select("key, value")
    .in("key", ["trip_date", "trip_dates", "payments_enabled", "service_pricing", "payment_gateway", "trip_direction", "return_pickup_points", "return_pricing"]);

  const defaultPricing = [
    { id: "berger", label: "Berger", amount: 11000, icon: "location_on", enabled: true },
    { id: "oshodi", label: "Oshodi", amount: 12000, icon: "location_on", enabled: true },
    { id: "iyanapaja", label: "Iyanapaja", amount: 12500, icon: "location_on", enabled: true },
    { id: "abeokuta", label: "Abeokuta", amount: 12000, icon: "location_on", enabled: true },
    { id: "ibadan", label: "Ibadan", amount: 5000, icon: "location_on", enabled: true },
    { id: "ikorodu", label: "Ikorodu", amount: 12500, icon: "location_on", enabled: true },
  ];

  const defaultReturnPickupPoints = [
    { id: "campus_gate", label: "Campus Gate", enabled: true },
  ];

  const defaultReturnPricing = [
    { id: "berger", label: "Berger", amount: 11000, icon: "location_on", enabled: true },
    { id: "oshodi", label: "Oshodi", amount: 12000, icon: "location_on", enabled: true },
    { id: "iyanapaja", label: "Iyanapaja", amount: 12500, icon: "location_on", enabled: true },
    { id: "abeokuta", label: "Abeokuta", amount: 12000, icon: "location_on", enabled: true },
    { id: "ibadan", label: "Ibadan", amount: 5000, icon: "location_on", enabled: true },
    { id: "ikorodu", label: "Ikorodu", amount: 12500, icon: "location_on", enabled: true },
  ];

  if (error) {
    // Fallback defaults so checkout never fully breaks
    return NextResponse.json({
      trip_date: "Tuesday, 7th of April, 2026",
      trip_dates: ["Tuesday, 7th of April, 2026"],
      payments_enabled: false,
      payment_gateway: "paystack",
      service_pricing: defaultPricing,
      trip_direction: "to_campus",
      return_pickup_points: defaultReturnPickupPoints,
      return_pricing: defaultReturnPricing,
    });
  }

  const settings: Record<string, string> = {};
  for (const row of data || []) {
    settings[row.key] = row.value;
  }

  // Parse the stored pricing and filter out any location the admin has disabled
  // Ensure amount is always a number (input fields return strings)
  type SettingOption = { enabled?: boolean; amount?: number | string; [key: string]: unknown };
  type PickupOption = { enabled?: boolean; [key: string]: unknown };

  const rawPricing: SettingOption[] = settings.service_pricing ? JSON.parse(settings.service_pricing) : defaultPricing;
  const activePricing = rawPricing
    .filter((p) => p.enabled !== false)
    .map((p) => ({ ...p, amount: Number(p.amount) }));

  const rawReturnPickup: PickupOption[] = settings.return_pickup_points ? JSON.parse(settings.return_pickup_points) : defaultReturnPickupPoints;
  const activeReturnPickup = rawReturnPickup.filter((p) => p.enabled !== false);

  const rawReturnPricing: SettingOption[] = settings.return_pricing ? JSON.parse(settings.return_pricing) : defaultReturnPricing;
  const activeReturnPricing = rawReturnPricing
    .filter((p) => p.enabled !== false)
    .map((p) => ({ ...p, amount: Number(p.amount) }));

  const fallbackTripDate = settings.trip_date ?? "Tuesday, 7th of April, 2026";
  let tripDates: string[] = [fallbackTripDate];
  if (settings.trip_dates) {
    try {
      const parsed = JSON.parse(settings.trip_dates);
      if (Array.isArray(parsed) && parsed.length > 0) {
        tripDates = parsed.map((d) => String(d).trim()).filter(Boolean);
      }
    } catch {
      tripDates = [fallbackTripDate];
    }
  }
  if (tripDates.length === 0) {
    tripDates = [fallbackTripDate];
  }

  return NextResponse.json(
    {
      trip_date: tripDates[0],
      trip_dates: tripDates,
      payments_enabled: settings.payments_enabled === "true",
      payment_gateway: settings.payment_gateway ?? "paystack",
      service_pricing: activePricing,
      trip_direction: (settings.trip_direction ?? "to_campus") as "to_campus" | "from_campus",
      return_pickup_points: activeReturnPickup,
      return_pricing: activeReturnPricing,
    },
    {
      headers: {
        // No caching — price/location changes must reflect immediately
        "Cache-Control": "no-store",
      },
    }
  );
}
