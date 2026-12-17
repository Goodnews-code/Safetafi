import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getSupabase } from "@/lib/supabase";
import { getLocalBooking, hasSupabaseConfig } from "@/lib/localBookings";
import {
  clearCheckoutDraft,
  draftToConfirmedInput,
  getMuvmonieCheckoutStatus,
  loadCheckoutDraft,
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

function isSparseSuccess(booking: { customer_name?: string | null; service?: string | null; phone?: string | null } | null) {
  if (!booking) return false;
  return !booking.customer_name || !booking.service || !booking.phone;
}

async function resolveStatus(input: {
  customOrderId: string;
  sessionId?: string;
  booking?: Partial<MuvmonieBooking>;
}) {
  const { customOrderId, booking } = input;
  const draft = await loadCheckoutDraft(customOrderId);
  const sessionId = input.sessionId || draft?.sessionId || "";
  const existing = await loadExistingBooking(customOrderId);

  const merged = draftToConfirmedInput(customOrderId, draft, {
    amount: Number(booking?.amount || draft?.amount || existing?.amount || 0),
    email: booking?.email || draft?.email || existing?.email || null,
    customerName: booking?.name || draft?.name || existing?.customer_name || null,
    phone: booking?.phone || draft?.phone || existing?.phone || null,
    service: booking?.service || draft?.service || existing?.service || null,
    destination: booking?.destination || draft?.destination || existing?.destination || null,
    date: booking?.date || draft?.date || existing?.date || null,
    description: booking?.description || draft?.description || null,
    sessionId: sessionId || null,
  });

  if (existing?.status === "success") {
    if (isSparseSuccess(existing) && merged?.customerName && merged.service) {
      const recorded = await recordConfirmedBooking(merged);
      await clearCheckoutDraft(customOrderId);
      revalidatePath("/admin/dashboard");
      return {
        status: true as const,
        paymentStatus: "confirmed" as const,
        booking: recorded.booking || existing,
      };
    }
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
    const confirmed = draftToConfirmedInput(customOrderId, draft, {
      amount: Number(booking?.amount || draft?.amount || checkout.amount || 0),
      email: booking?.email || draft?.email || checkout.customerEmail || null,
      customerName: booking?.name || draft?.name || null,
      phone: booking?.phone || draft?.phone || null,
      service: booking?.service || draft?.service || null,
      destination: booking?.destination || draft?.destination || null,
      date: booking?.date || draft?.date || null,
      description: booking?.description || draft?.description || null,
      sessionId,
      paidAt: new Date().toISOString(),
    });

    if (!confirmed?.customerName || !confirmed.service) {
      return {
        status: true as const,
        paymentStatus: "confirmed" as const,
        booking: null,
        message: "Payment confirmed, but booking details are missing. Refresh this page from the original checkout tab.",
      };
    }

    const recorded = await recordConfirmedBooking(confirmed);
    await clearCheckoutDraft(customOrderId);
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
