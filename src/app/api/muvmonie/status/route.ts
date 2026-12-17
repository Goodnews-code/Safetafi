import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getSupabase } from "@/lib/supabase";
import { getLocalBooking, hasSupabaseConfig } from "@/lib/localBookings";
import {
  getMuvmonieCheckoutStatus,
  parseSessionId,
  recordConfirmedBooking,
} from "@/lib/muvmonie";

export async function GET(req: NextRequest) {
  try {
    const customOrderId = req.nextUrl.searchParams.get("order") || "";
    if (!customOrderId) {
      return NextResponse.json({ status: false, message: "Order reference is required." }, { status: 400 });
    }

    let booking: {
      status?: string;
      description?: string;
      amount?: number;
      email?: string;
    } | null = null;
    if (!hasSupabaseConfig()) {
      booking = getLocalBooking(customOrderId);
    } else {
      const supabase = getSupabase();
      const { data, error } = await supabase
        .from("transactions")
        .select("*")
        .eq("reference", customOrderId)
        .maybeSingle();

      if (error) {
        return NextResponse.json({ status: false, message: error.message }, { status: 500 });
      }
      booking = data;
    }
    if (!booking) {
      return NextResponse.json({ status: false, message: "Booking not found." }, { status: 404 });
    }

    if (booking.status === "success") {
      return NextResponse.json({
        status: true,
        paymentStatus: "confirmed",
        booking,
      });
    }

    const sessionId = parseSessionId(booking.description);
    if (!sessionId) {
      return NextResponse.json({
        status: true,
        paymentStatus: booking.status || "pending",
        booking,
      });
    }

    const checkout = await getMuvmonieCheckoutStatus(sessionId);
    if (checkout.status === "confirmed") {
      const recorded = await recordConfirmedBooking({
        customOrderId,
        amount: Number(booking.amount),
        email: checkout.customerEmail || booking.email,
        paidAt: new Date().toISOString(),
      });
      revalidatePath("/admin/dashboard");
      return NextResponse.json({
        status: true,
        paymentStatus: "confirmed",
        booking: recorded.booking || { ...booking, status: "success" },
      });
    }

    return NextResponse.json({
      status: true,
      paymentStatus: checkout.status || "pending",
      booking,
    });
  } catch (error) {
    console.error("MuvMonie status error:", error);
    return NextResponse.json(
      { status: false, message: error instanceof Error ? error.message : "Could not check payment status." },
      { status: 500 },
    );
  }
}
