import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { recordConfirmedBooking, verifyMuvmonieSignature } from "@/lib/muvmonie";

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
    };

    if (event.result !== "verified" || !event.customOrderId) {
      return NextResponse.json({ status: true, message: "Ignored" });
    }

    // Write to transactions only on verified payment — never for unpaid checkouts.
    const amount = Number(event.orderAmount || event.amount || 0);
    await recordConfirmedBooking({
      customOrderId: event.customOrderId,
      amount,
      paidAt: event.matchedAt || new Date().toISOString(),
      transactionId: event.transactionId,
    });

    revalidatePath("/admin/dashboard");
    return NextResponse.json({ status: true });
  } catch (error) {
    console.error("MuvMonie webhook error:", error);
    return NextResponse.json({ status: false, message: "Webhook processing failed." }, { status: 500 });
  }
}
