"use client";

import { useEffect, useState } from "react";

export default function MuvmonieReturnPage() {
  const [message, setMessage] = useState("Waiting for your MuvMonie payment...");
  const [ok, setOk] = useState<boolean | null>(null);
  const [checkoutUrl, setCheckoutUrl] = useState("");
  const [orderId, setOrderId] = useState("");

  useEffect(() => {
    const order = new URLSearchParams(window.location.search).get("order") || "";
    setOrderId(order);
    if (!order) {
      setOk(false);
      setMessage("Missing booking reference.");
      return;
    }

    const storedCheckoutUrl = sessionStorage.getItem(`muvmonie.checkoutUrl.${order}`) || "";
    setCheckoutUrl(storedCheckoutUrl);

    let active = true;
    let attempts = 0;
    const maxAttempts = 200;

    async function check() {
      attempts += 1;
      try {
        const res = await fetch(`/api/muvmonie/status?order=${encodeURIComponent(order)}`);
        const data = await res.json();
        if (!active) return;

        if (data.status && data.paymentStatus === "confirmed") {
          setOk(true);
          setMessage("Payment confirmed. Your Safetafi booking is now recorded.");
          sessionStorage.removeItem(`muvmonie.checkoutUrl.${order}`);
          return;
        }

        if (data.paymentStatus === "expired") {
          setOk(false);
          setMessage("This payment session expired. Please start the booking again.");
          return;
        }

        setOk(null);
        setMessage("Complete the transfer on the MuvMonie checkout tab. This page will confirm automatically.");

        if (attempts < maxAttempts) {
          setTimeout(check, 3000);
          return;
        }

        setOk(false);
        setMessage("Payment is not confirmed yet. Keep this page open, or contact support with your booking reference.");
      } catch {
        if (!active) return;
        if (attempts < maxAttempts) {
          setTimeout(check, 3000);
          return;
        }
        setOk(false);
        setMessage("Could not confirm the payment. Please try again.");
      }
    }

    check();
    return () => {
      active = false;
    };
  }, []);

  return (
    <main className="min-h-screen bg-[#F4F7FA] flex items-center justify-center p-6">
      <div className="w-full max-w-lg bg-white rounded-[2rem] shadow-xl border border-slate-100 p-10 text-center space-y-5">
        <img src="/logo.svg" alt="Safetafi" className="h-10 mx-auto" />
        <h1 className="text-2xl font-black text-slate-900">
          {ok === true ? "Booking Confirmed" : ok === false ? "Payment Pending" : "Waiting for Payment"}
        </h1>
        <p className="text-slate-500 font-medium">{message}</p>
        {orderId ? (
          <p className="text-[11px] font-black uppercase tracking-widest text-slate-400">{orderId}</p>
        ) : null}
        {ok !== true && checkoutUrl ? (
          <a
            href={checkoutUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center justify-center w-full bg-[#100287] text-white py-4 rounded-2xl font-black"
          >
            Open MuvMonie Checkout
          </a>
        ) : null}
        <a
          href="/"
          className="inline-flex items-center justify-center w-full bg-slate-100 text-slate-700 py-4 rounded-2xl font-black"
        >
          Back to Safetafi
        </a>
      </div>
    </main>
  );
}
