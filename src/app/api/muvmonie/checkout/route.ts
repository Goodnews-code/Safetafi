import { NextRequest, NextResponse } from "next/server";
import {
  clampSeats,
  formatBookingDescription,
  parseBookingDescription,
  type CoPassenger,
} from "@/lib/bookingSeats";
import {
  createMuvmonieCheckout,
  muvmonieConfigured,
  resolveLiveServiceAmount,
  saveCheckoutDraft,
  siteOrigin,
  type MuvmonieBooking,
} from "@/lib/muvmonie";

function toIsoDate(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;

  const cleaned = trimmed
    .replace(/^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),?\s*/i, "")
    .replace(/\b(\d{1,2})(st|nd|rd|th)\b/gi, "$1")
    .replace(/\bof\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  const hasYear = /\b(19|20)\d{2}\b/.test(cleaned);
  const withYear = hasYear ? cleaned : `${cleaned} ${new Date().getFullYear()}`;
  const parsed = new Date(withYear);
  if (isNaN(parsed.getTime())) return undefined;

  const yyyy = parsed.getFullYear();
  const mm = String(parsed.getMonth() + 1).padStart(2, "0");
  const dd = String(parsed.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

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
      seats?: number;
      coPassengers?: CoPassenger[];
    };
    const tripDirection =
      body.tripDirection === "from_campus" || body.trip_direction === "from_campus"
        ? "from_campus"
        : body.tripDirection === "to_campus" || body.trip_direction === "to_campus"
          ? "to_campus"
          : undefined;
    const seats = clampSeats(body.seats);
    const coPassengers = Array.isArray(body.coPassengers)
      ? body.coPassengers.slice(0, Math.max(0, seats - 1))
      : [];
    const parsedNotes = parseBookingDescription(body.description).notes;
    const authoritativeDescription = formatBookingDescription({
      seats,
      coPassengers,
      notes: parsedNotes,
    });

    const booking: MuvmonieBooking = {
      name: String(body.name || "").trim(),
      email: String(body.email || "").trim(),
      phone: String(body.phone || "").trim(),
      service: String(body.service || "").trim(),
      destination: String(body.destination || "").trim(),
      date: String(body.date || "").trim(),
      description: authoritativeDescription,
      amount: Number(body.amount),
      tripDirection,
    };

    if (!booking.name || !booking.email || !booking.phone || !booking.service) {
      return NextResponse.json(
        { status: false, message: "Name, email, phone, and meeting point are required." },
        { status: 400 },
      );
    }

    const liveUnitAmount = await resolveLiveServiceAmount(booking.service, {
      destination: booking.destination,
      tripDirection: booking.tripDirection,
    });
    if (!liveUnitAmount || liveUnitAmount <= 0) {
      return NextResponse.json(
        { status: false, message: "Selected meeting point is not available." },
        { status: 400 },
      );
    }

    const totalAmount = liveUnitAmount * seats;
    const routeLabel = booking.destination
      ? `${booking.service} -> ${booking.destination}`
      : booking.service;
    const summaryParts = [
      `${seats} ${seats === 1 ? "Seat" : "Seats"}: ${routeLabel}`,
      booking.date ? `(${booking.date})` : "",
      booking.description || "",
    ].filter(Boolean);
    const metadataDescription = summaryParts.join(" ").slice(0, 500);

    // Keep customer details in an off-ledger draft only. The admin transactions
    // table is written after MuvMonie confirms payment.
    const customOrderId = `SFTF_MUV_${Date.now()}`;
    const redirectUrl = `${siteOrigin(req)}/pay/return?order=${encodeURIComponent(customOrderId)}`;
    const session = await createMuvmonieCheckout({
      amount: totalAmount,
      customOrderId,
      customerEmail: booking.email,
      customerName: booking.name,
      currency: "NGN",
      redirectUrl,
      metadata: {
        description: metadataDescription,
        lineItems: [
          {
            name: routeLabel,
            quantity: seats,
            unitPrice: liveUnitAmount,
            category: "transport",
          },
        ],
        booking: {
          date: toIsoDate(booking.date),
          location: routeLabel,
          notes: booking.description || undefined,
        },
        tripDate: booking.date || undefined,
        phone: booking.phone,
        seats,
        tripDirection: booking.tripDirection || "to_campus",
        coPassengers,
      },
    });

    await saveCheckoutDraft(customOrderId, {
      sessionId: session.sessionId || "",
      name: booking.name,
      email: booking.email,
      phone: booking.phone,
      service: booking.service,
      destination: booking.destination,
      date: booking.date,
      description: booking.description,
      amount: totalAmount,
      tripDirection: booking.tripDirection,
    });

    return NextResponse.json({
      status: true,
      customOrderId,
      sessionId: session.sessionId,
      checkoutUrl: session.checkoutUrl,
      amount: session.amount ?? totalAmount,
      feeAmount: session.feeAmount ?? 50,
      payableAmount: session.payableAmount ?? totalAmount + 50,
      booking: {
        name: booking.name,
        email: booking.email,
        phone: booking.phone,
        service: booking.service,
        destination: booking.destination,
        date: booking.date,
        description: booking.description,
        amount: totalAmount,
        seats,
        tripDirection: booking.tripDirection,
      },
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
