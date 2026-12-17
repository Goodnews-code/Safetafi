import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getSupabase } from "@/lib/supabase";
import { getLocalBooking, hasSupabaseConfig } from "@/lib/localBookings";
import {
  getMuvmonieCheckoutStatus,
  recordConfirmedBooking,
  type MuvmonieBooking,
} from "@/lib/muvmonie";

type StatusBody = {
  order?: string;
  sessionId?: string;
  booking?: Partial<MuvmonieBooking>;
};

async function loadExistingBooking(customOrderId: string) {
  if (!hasSupabaseConfig()) {
    return getLocalBooking(customOrderId);
  }
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("transactions")
    .select("*")
    .eq("reference", customOrderId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

async function resolveStatus(input: {
  customOrderId: string;
  sessionId?: string;
  booking?: Partial<MuvmonieBooking>;
}) {
  const { customOrderId, sessionId, booking } = input;
  const existing = await loadExistingBooking(customOrderId);

  if (existing?.status === "success") {
    return {
      status: true as const,
      paymentStatus: "confirmed" as const,
      booking: existing,
    };
  }

  if (!sessionId) {
    return {
      status: true as const,
      paymentStatus: "pending" as const,
      booking: null,
    };
  }

  const checkout = await getMuvmonieCheckoutStatus(sessionId);
  if (checkout.status === "confirmed") {
    const amount = Number(booking?.amount || checkout.amount || 0);
    const recorded = await recordConfirmedBooking({
      customOrderId,
      amount,
      email: booking?.email || checkout.customerEmail,
      paidAt: new Date().toISOString(),
      customerName: booking?.name,
      phone: booking?.phone,
      service: booking?.service,
      destination: booking?.destination,
      date: booking?.date,
      description: booking?.description,
      sessionId,
    });
    revalidatePath("/admin/dashboard");
    return {
      status: true as const,
      paymentStatus: "confirmed" as const,
      booking: recorded.booking || existing,
    };
  }

  return {
    status: true as const,
    paymentStatus: (checkout.status || "pending") as string,
    booking: null,
  };
}

export async function GET(req: NextRequest) {
  try {
    const customOrderId = req.nextUrl.searchParams.get("order") || "";
    const sessionId = req.nextUrl.searchParams.get("sessionId") || "";
    if (!customOrderId) {
      return NextResponse.json({ status: false, message: "Order reference is required." }, { status: 400 });
    }

    const result = await resolveStatus({ customOrderId, sessionId: sessionId || undefined });
    return NextResponse.json(result);
  } catch (error) {
    console.error("MuvMonie status error:", error);
    return NextResponse.json(
      { status: false, message: error instanceof Error ? error.message : "Could not check payment status." },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as StatusBody;
    const customOrderId = String(body.order || "").trim();
    const sessionId = String(body.sessionId || "").trim();
    if (!customOrderId) {
      return NextResponse.json({ status: false, message: "Order reference is required." }, { status: 400 });
    }

    const result = await resolveStatus({
      customOrderId,
      sessionId: sessionId || undefined,
      booking: body.booking,
    });
    return NextResponse.json(result);
  } catch (error) {
    console.error("MuvMonie status error:", error);
    return NextResponse.json(
      { status: false, message: error instanceof Error ? error.message : "Could not check payment status." },
      { status: 500 },
    );
  }
}
