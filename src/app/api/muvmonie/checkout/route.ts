import { NextRequest, NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { hasSupabaseConfig, saveLocalBooking } from "@/lib/localBookings";
import {
  createMuvmonieCheckout,
  encodePendingDescription,
  muvmonieConfigured,
  resolveLiveServiceAmount,
  siteOrigin,
  type MuvmonieBooking,
} from "@/lib/muvmonie";

export async function POST(req: NextRequest) {
  try {
    if (!muvmonieConfigured()) {
      return NextResponse.json(
        { status: false, message: "MuvMonie is not configured on the server." },
        { status: 500 },
      );
    }

    const body = (await req.json()) as Partial<MuvmonieBooking> & {
      trip_direction?: "to_campus" | "from_campus";
    };
    const tripDirection =
      body.tripDirection === "from_campus" || body.trip_direction === "from_campus"
        ? "from_campus"
        : body.tripDirection === "to_campus" || body.trip_direction === "to_campus"
          ? "to_campus"
          : undefined;
    const booking: MuvmonieBooking = {
      name: String(body.name || "").trim(),
      email: String(body.email || "").trim(),
      phone: String(body.phone || "").trim(),
      service: String(body.service || "").trim(),
      destination: String(body.destination || "").trim(),
      date: String(body.date || "").trim(),
      description: String(body.description || "").trim(),
      amount: Number(body.amount),
      tripDirection,
    };

    if (!booking.name || !booking.email || !booking.phone || !booking.service) {
      return NextResponse.json(
        { status: false, message: "Name, email, phone, and meeting point are required." },
        { status: 400 },
      );
    }

    const liveAmount = await resolveLiveServiceAmount(booking.service, {
      destination: booking.destination,
      tripDirection: booking.tripDirection,
    });
    if (!liveAmount || liveAmount <= 0) {
      return NextResponse.json(
        { status: false, message: "Selected meeting point is not available." },
        { status: 400 },
      );
    }

    const customOrderId = `SFTF_MUV_${Date.now()}`;
    const redirectUrl = `${siteOrigin(req)}/pay/return?order=${encodeURIComponent(customOrderId)}`;
    const session = await createMuvmonieCheckout({
      amount: liveAmount,
      customOrderId,
      customerEmail: booking.email,
      redirectUrl,
    });

    const pendingBooking = {
      reference: customOrderId,
      amount: liveAmount,
      currency: "NGN",
      email: booking.email,
      phone: booking.phone,
      customer_name: booking.name,
      service: booking.service,
      destination: booking.destination,
      date: booking.date,
      description: encodePendingDescription(session.sessionId!, booking.description),
      status: "pending",
      paid_at: null,
    };

    if (!hasSupabaseConfig()) {
      saveLocalBooking(pendingBooking);
    } else {
      const supabase = getSupabase();
      const { error } = await supabase.from("transactions").insert([pendingBooking]);
      if (error) {
        console.error("Failed to store pending MuvMonie booking:", error);
        return NextResponse.json(
          { status: false, message: "Could not start this booking. Please try again." },
          { status: 500 },
        );
      }
    }

    return NextResponse.json({
      status: true,
      customOrderId,
      sessionId: session.sessionId,
      checkoutUrl: session.checkoutUrl,
      amount: session.amount ?? liveAmount,
      feeAmount: session.feeAmount ?? 50,
      payableAmount: session.payableAmount ?? liveAmount + 50,
    });
  } catch (error) {
    console.error("MuvMonie checkout error:", error);
    return NextResponse.json(
      {
        status: false,
        message: error instanceof Error ? error.message : "Could not start MuvMonie checkout.",
      },
      { status: 500 },
    );
  }
}
