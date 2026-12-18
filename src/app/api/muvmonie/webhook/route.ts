import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import {
  clearCheckoutDraft,
  draftToConfirmedInput,
  loadCheckoutDraft,
  recordConfirmedBooking,
  verifyMuvmonieSignature,
} from "@/lib/muvmonie";

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    const secret = process.env.MUVMONIE_WEBHOOK_SECRET || "";
    const signature = req.headers.get("x-muvmonie-signature") || "";

    if (!secret) {
      return NextResponse.json({ status: false, message: "Webhook secret is not configured." }, { status: 500 });
    }

    if (!verifyMuvmonieSignature(rawBody, signature, secret)) {
      return new NextResponse("Invalid signature", { status: 401 });
    }

    const event = JSON.parse(rawBody) as {
      result?: string;
      customOrderId?: string | null;
      transactionId?: string | null;
      amount?: number;
      orderAmount?: number;
      matchedAt?: string;
      customerEmail?: string | null;
    };

    if (event.result !== "verified" || !event.customOrderId) {
      return NextResponse.json({ status: true, message: "Ignored" });
    }

    const draft = await loadCheckoutDraft(event.customOrderId);
    const confirmed = draftToConfirmedInput(event.customOrderId, draft, {
      amount: Number(event.orderAmount || draft?.amount || event.amount || 0),
      email: draft?.email || event.customerEmail || null,
      paidAt: event.matchedAt || new Date().toISOString(),
      transactionId: event.transactionId,
      sessionId: draft?.sessionId || null,
    });

    // Never write an anonymous ledger row. If the draft is missing, wait for the
    // return-page confirm path which still has the booking in sessionStorage.
    if (!confirmed?.customerName || !confirmed.service) {
      console.warn(
        "MuvMonie webhook verified but checkout draft is incomplete; deferring ledger write:",
        event.customOrderId,
      );
      return NextResponse.json({ status: true, message: "Deferred until booking details are available" });
    }

    await recordConfirmedBooking(confirmed);
    await clearCheckoutDraft(event.customOrderId);
    revalidatePath("/admin/dashboard");
    return NextResponse.json({ status: true });
  } catch (error) {
    console.error("MuvMonie webhook error:", error);
    return NextResponse.json({ status: false, message: "Webhook processing failed." }, { status: 500 });
  }
}
