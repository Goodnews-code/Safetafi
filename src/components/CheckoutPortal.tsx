"use client";

import { useState, useEffect, useRef } from "react";
import { usePaystackPayment } from "react-paystack";
import Script from "next/script";
import {
  MAX_SEATS,
  clampSeats,
  formatBookingDescription,
  type CoPassenger,
} from "@/lib/bookingSeats";

interface MonnifyCompleteResponse {
  status: string;
  transactionReference: string;
  message?: string;
}

interface MonnifyInitOptions {
  amount: number;
  currency: string;
  reference: string;
  customerFullName: string;
  customerEmail: string;
  apiKey?: string;
  contractCode?: string;
  paymentDescription: string;
  metadata: Record<string, string>;
  onComplete: (response: MonnifyCompleteResponse) => void;
  onClose: () => void;
}

declare global {
  interface Window {
    MonnifySDK?: {
      initialize: (options: MonnifyInitOptions) => void;
    };
  }
}

// ─── Service Pricing ─────────────────────────────────────────────────────────

interface ServiceOption {
  id: string;
  label: string;
  amount: number;
  icon: string;
  enabled?: boolean;
}

interface PickupPoint {
  id: string;
  label: string;
  enabled?: boolean;
}

const DEFAULT_SERVICE_OPTIONS: ServiceOption[] = [
  { id: "berger", label: "Berger", amount: 11000, icon: "location_on", enabled: true },
  { id: "oshodi", label: "Oshodi", amount: 12000, icon: "location_on", enabled: true },
  { id: "iyanapaja", label: "Iyanapaja", amount: 12500, icon: "location_on", enabled: true },
  { id: "abeokuta", label: "Abeokuta", amount: 12000, icon: "location_on", enabled: true },
  { id: "ibadan", label: "Ibadan", amount: 5000, icon: "location_on", enabled: true },
  { id: "ikorodu", label: "Ikorodu", amount: 12500, icon: "location_on", enabled: true },
];

const DEFAULT_RETURN_PICKUP_POINTS: PickupPoint[] = [
  { id: "campus_gate", label: "Campus Gate", enabled: true },
];

const DEFAULT_RETURN_PRICING: ServiceOption[] = [
  { id: "berger", label: "Berger", amount: 11000, icon: "location_on", enabled: true },
  { id: "oshodi", label: "Oshodi", amount: 12000, icon: "location_on", enabled: true },
  { id: "iyanapaja", label: "Iyanapaja", amount: 12500, icon: "location_on", enabled: true },
  { id: "abeokuta", label: "Abeokuta", amount: 12000, icon: "location_on", enabled: true },
  { id: "ibadan", label: "Ibadan", amount: 5000, icon: "location_on", enabled: true },
  { id: "ikorodu", label: "Ikorodu", amount: 12500, icon: "location_on", enabled: true },
];

function formatNaira(amount: number) {
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    minimumFractionDigits: 0,
  }).format(amount);
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function CheckoutPortal({ onClose }: { onClose?: () => void }) {
  const portalRef = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState<"form" | "paused" | "confirm" | "success" | "failed">("form");
  const [verifying, setVerifying] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [paymentsEnabled, setPaymentsEnabled] = useState(false);
  const [selectedGateway, setSelectedGateway] = useState<"paystack" | "monnify" | "muvmonie" | "both">("paystack");
  const [tripDirection, setTripDirection] = useState<"to_campus" | "from_campus">("to_campus");
  const [tripDates, setTripDates] = useState<string[]>([]);
  const [serviceOptions, setServiceOptions] = useState<ServiceOption[]>(DEFAULT_SERVICE_OPTIONS);
  const [returnPickupOptions, setReturnPickupOptions] = useState<PickupPoint[]>(DEFAULT_RETURN_PICKUP_POINTS);
  const [returnPricingOptions, setReturnPricingOptions] = useState<ServiceOption[]>(DEFAULT_RETURN_PRICING);

  const [details, setDetails] = useState({
    name: "",
    email: "",
    phone: "",
    service: DEFAULT_SERVICE_OPTIONS[0].label,
    amount: DEFAULT_SERVICE_OPTIONS[0].amount,
    date: "",
    description: "",
    destination: "Campus Gate",
  });
  const [seats, setSeats] = useState<number>(1);
  const [coPassengers, setCoPassengers] = useState<CoPassenger[]>([]);

  const handleSeatsChange = (next: number) => {
    const clamped = clampSeats(next);
    setSeats(clamped);
    setCoPassengers((prev) => {
      const needed = Math.max(0, clamped - 1);
      if (prev.length === needed) return prev;
      if (prev.length > needed) return prev.slice(0, needed);
      return [
        ...prev,
        ...Array.from({ length: needed - prev.length }, () => ({ name: "", phone: "" })),
      ];
    });
  };

  const handleCoPassengerChange = (index: number, field: "name" | "phone", value: string) => {
    setCoPassengers((prev) =>
      prev.map((item, i) => (i === index ? { ...item, [field]: value } : item)),
    );
  };

  const totalAmount = (details.amount || 0) * seats;
  const formattedDescription = formatBookingDescription({
    seats,
    coPassengers,
    notes: details.description,
  });

  // Fetch live trip settings on mount
  useEffect(() => {
    fetch("/api/public/settings")
      .then((r) => r.json())
      .then((data) => {
        const livePricing: ServiceOption[] = data.service_pricing || [];
        const dir: "to_campus" | "from_campus" = data.trip_direction || "to_campus";
        const liveReturnPickup: PickupPoint[] = data.return_pickup_points || [];
        const liveReturnPricing: ServiceOption[] = data.return_pricing || [];
        const liveDates: string[] =
          Array.isArray(data.trip_dates) && data.trip_dates.length > 0
            ? data.trip_dates
            : data.trip_date
              ? [data.trip_date]
              : [];

        setPaymentsEnabled(data.payments_enabled ?? false);
        setSelectedGateway(data.payment_gateway || "paystack");
        setTripDirection(dir);
        if (liveDates.length > 0) setTripDates(liveDates);
        if (livePricing.length > 0) setServiceOptions(livePricing);
        if (liveReturnPickup.length > 0) setReturnPickupOptions(liveReturnPickup);
        if (liveReturnPricing.length > 0) setReturnPricingOptions(liveReturnPricing);

        setDetails((prev) => {
          const tripDate = liveDates.includes(prev.date)
            ? prev.date
            : (liveDates[0] ?? data.trip_date ?? prev.date);
          if (dir === "from_campus") {
            const firstPickup = liveReturnPickup[0]?.label || "Campus Gate";
            const matchedPickup = liveReturnPickup.find((p) => p.label === prev.service)?.label || firstPickup;

            const firstDest = liveReturnPricing[0] || DEFAULT_RETURN_PRICING[0];
            const matchedDest = liveReturnPricing.find((p) => p.label === prev.destination) || firstDest;

            return {
              ...prev,
              date: tripDate,
              service: matchedPickup,
              destination: matchedDest.label,
              amount: matchedDest.amount,
            };
          } else {
            const matchedService = livePricing.find((s) => s.label === prev.service);
            const firstActive = livePricing[0] || DEFAULT_SERVICE_OPTIONS[0];
            return {
              ...prev,
              date: tripDate,
              service: matchedService ? matchedService.label : firstActive.label,
              amount: matchedService ? matchedService.amount : firstActive.amount,
              destination: prev.destination || "Campus Gate",
            };
          }
        });
      })
      .catch(() => {
        // Keep defaults if API fails
        const fallback = "Tuesday, 7th of April, 2026";
        setTripDates([fallback]);
        setDetails((prev) => ({ ...prev, date: fallback }));
      })
      .finally(() => setSettingsLoading(false));
  }, []);

  // Scroll to top of portal when step changes to 'paused'
  useEffect(() => {
    if (step === 'paused' && portalRef.current) {
      portalRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [step]);

  // Paystack Config
  const publicKey = process.env.NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY || "";
  const config = {
    reference: `SFTF_${Date.now()}`,
    email: details.email,
    amount: totalAmount * 100,
    currency: "NGN",
    publicKey,
    // Including these outside metadata makes them appear in the Paystack Customer profile
    firstname: details.name,
    phone: details.phone,
    metadata: {
      custom_fields: [
        { display_name: "Customer Name", variable_name: "name", value: details.name },
        { display_name: "Phone", variable_name: "phone", value: details.phone },
        { display_name: "Scheduled Date", variable_name: "date", value: details.date },
        { display_name: tripDirection === "from_campus" ? "Pickup Point" : "Meeting Point", variable_name: "service", value: details.service },
        { display_name: tripDirection === "from_campus" ? "Drop-off Destination" : "Destination", variable_name: "destination", value: details.destination },
        { display_name: "Trip Direction", variable_name: "trip_direction", value: tripDirection },
        { display_name: "Seats", variable_name: "seats", value: String(seats) },
        { display_name: "Additional Info", variable_name: "description", value: formattedDescription },
      ],
    },
  };

  const initializePayment = usePaystackPayment(config);

  const handleVerify = async (ref: string, gateway: "paystack" | "monnify" = "paystack") => {
    setVerifying(true);
    setErrorMessage("");
    try {
      const endpoint = gateway === "monnify" ? "/api/monnify/verify" : "/api/paystack/verify";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reference: ref }),
      });
      const data = await res.json();
      if (data.status) {
        setStep("success");
      } else {
        setErrorMessage(data.message || data.error || "Payment verified but database sync failed.");
        setStep("failed");
      }
    } catch {
      setErrorMessage("Network error during verification.");
      setStep("failed");
    } finally {
      setVerifying(false);
    }
  };

  const handlePaystackPay = () => {
    initializePayment({
      onSuccess: (response: { reference: string }) => handleVerify(response.reference, "paystack"),
      onClose: () => { },
    });
  };

  const handleMonnifyPay = () => {
    if (!window.MonnifySDK) {
      setErrorMessage("Monnify SDK not loaded. Please refresh the page.");
      setStep("failed");
      return;
    }

    window.MonnifySDK.initialize({
      amount: totalAmount,
      currency: "NGN",
      reference: `SFTF_MON_${Date.now()}`,
      customerFullName: details.name,
      customerEmail: details.email,
      apiKey: process.env.NEXT_PUBLIC_MONNIFY_API_KEY,
      contractCode: process.env.NEXT_PUBLIC_MONNIFY_CONTRACT_CODE,
      paymentDescription: `Booking (${seats} ${seats === 1 ? "seat" : "seats"}) for ${details.service} to ${details.destination} - ${details.date}`,
      metadata: {
        name: details.name,
        phone: details.phone,
        service: details.service,
        destination: details.destination,
        trip_direction: tripDirection,
        seats: String(seats),
        date: details.date,
        description: formattedDescription,
      },
      onComplete: function (response: MonnifyCompleteResponse) {
        if (response.status === "SUCCESS") {
          handleVerify(response.transactionReference, "monnify");
        } else {
          setErrorMessage(response.message || "Monnify payment failed.");
          setStep("failed");
        }
      },
      onClose: function () {
        // Modal closed
      }
    });
  };


  const handleMuvmoniePay = async () => {
    setVerifying(true);
    setErrorMessage("");
    // Open the checkout tab during the click so the browser does not block it.
    const checkoutTab = window.open("about:blank", "_blank");
    try {
      const res = await fetch("/api/muvmonie/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...details,
          seats,
          coPassengers,
          description: formattedDescription,
          trip_direction: tripDirection,
        }),
      });
      const data = await res.json();
      if (!data.status || !data.checkoutUrl || !data.customOrderId) {
        checkoutTab?.close();
        setErrorMessage(data.message || "Could not start MuvMonie checkout.");
        setStep("failed");
        return;
      }
      sessionStorage.setItem(`muvmonie.checkoutUrl.${data.customOrderId}`, data.checkoutUrl);
      sessionStorage.setItem(`muvmonie.sessionId.${data.customOrderId}`, data.sessionId || "");
      sessionStorage.setItem(
        `muvmonie.booking.${data.customOrderId}`,
        JSON.stringify(data.booking || { ...details, amount: data.amount, trip_direction: tripDirection }),
      );
      if (checkoutTab) {
        checkoutTab.location.href = data.checkoutUrl;
      }
      // Stay on Safetafi so confirmation can finish even if checkout cannot redirect back.
      window.location.href = `/pay/return?order=${encodeURIComponent(data.customOrderId)}`;
    } catch {
      checkoutTab?.close();
      setErrorMessage("Network error starting MuvMonie checkout.");
      setStep("failed");
    } finally {
      setVerifying(false);
    }
  };

  const handlePay = () => {
    if (selectedGateway === "monnify") {
      handleMonnifyPay();
    } else if (selectedGateway === "muvmonie") {
      handleMuvmoniePay();
    } else {
      handlePaystackPay();
    }
  };

  const payButtonLabel =
    selectedGateway === "monnify"
      ? "via Monnify"
      : selectedGateway === "muvmonie"
        ? "via MuvMonie"
        : "via Paystack";

  return (
    <>
      {(selectedGateway === "monnify" || selectedGateway === "both") && (
        <Script src="https://sdk.monnify.com/plugin/monnify.js" strategy="lazyOnload" />
      )}
      <div ref={portalRef} className="w-full max-w-xl mx-auto scroll-mt-24 relative">
      <div className="bg-white/95 rounded-[3rem] shadow-2xl shadow-blue-900/10 border border-white/50 overflow-hidden relative group">
        
        {onClose && (
          <button 
            onClick={onClose}
            className="absolute top-6 right-6 w-10 h-10 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-full flex items-center justify-center transition-colors z-20"
          >
            <span className="material-symbols-outlined">close</span>
          </button>
        )}

        <div className="absolute top-0 inset-x-0 h-1.5 flex gap-1 px-1 py-1">
          <div className={`h-full rounded-full transition-all duration-700 ${step === 'form' ? 'w-1/4 bg-[#100287]' :
              step === 'paused' ? 'w-2/4 bg-amber-400' :
                step === 'confirm' ? 'w-3/4 bg-[#100287]' :
                  step === 'success' ? 'w-full bg-green-500' : 'w-full bg-red-500'}`} />
        </div>

        <div className={`p-8 md:p-10 ${step === 'paused' ? 'pt-2 pb-2' : 'pt-10 md:pt-12'}`}>

          <div className={`${step === 'paused' ? 'mb-2' : 'mb-8'} text-center`}>
            <img src="/logo.svg" alt="Safetafi" className="h-10 mx-auto mb-4" />
            <h2 className="text-3xl font-black text-slate-900 tracking-tight">
              {step === 'form' && (tripDirection === "from_campus" ? "Book Your Return Trip" : "Book Your Express Service")}
              {step === 'paused' && "We\'ll Be Right Back"}
              {step === 'confirm' && "Review & Pay"}
              {step === 'success' && "Transaction Complete"}
              {step === 'failed' && "Payment Error"}
            </h2>
          </div>

          {step === 'form' && (
            <form onSubmit={(e) => { e.preventDefault(); setStep(paymentsEnabled ? 'confirm' : 'paused'); }} className="space-y-6">

              {/* Trip Direction Badge */}
              <div className="flex justify-center">
                {tripDirection === "from_campus" ? (
                  <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-blue-50 text-[#100287] rounded-full text-[10px] font-black uppercase tracking-wider border border-blue-200 shadow-sm">
                    <span className="material-symbols-outlined text-xs text-[#100287]">home</span>
                    Returning Home Trip
                  </div>
                ) : (
                  <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-blue-50 text-[#100287] rounded-full text-[10px] font-black uppercase tracking-wider border border-blue-100 shadow-sm">
                    <span className="material-symbols-outlined text-xs">school</span>
                    Going to Campus Trip
                  </div>
                )}
              </div>

              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 ml-1">Full Name</label>
                  <input
                    required
                    type="text"
                    placeholder="Enter Full Name"
                    value={details.name}
                    onChange={(e) => setDetails({ ...details, name: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-100 px-6 py-4 rounded-2xl outline-none focus:ring-4 focus:ring-blue-100 focus:border-[#100287] transition-all font-bold text-slate-700"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 ml-1">Phone Number</label>
                  <input
                    required
                    type="tel"
                    placeholder="+234..."
                    value={details.phone}
                    onChange={(e) => setDetails({ ...details, phone: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-100 px-6 py-4 rounded-2xl outline-none focus:ring-4 focus:ring-blue-100 focus:border-[#100287] transition-all font-bold text-slate-700"
                  />
                </div>
              </div>

              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 ml-1">Email Address</label>
                  <input
                    required
                    type="email"
                    placeholder="Email for receipt"
                    value={details.email}
                    onChange={(e) => setDetails({ ...details, email: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-100 px-6 py-4 rounded-2xl outline-none focus:ring-4 focus:ring-blue-100 focus:border-[#100287] transition-all font-bold text-slate-700"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 ml-1">Schedule Date</label>
                  <div className="relative w-full bg-slate-50 border border-slate-100 rounded-2xl flex items-center">
                    <span className="material-symbols-outlined text-[#E7B036] text-sm pl-5 pointer-events-none">calendar_today</span>
                    {settingsLoading ? (
                      <span className="px-3 py-4 text-slate-300 animate-pulse text-sm font-bold">Loading...</span>
                    ) : (
                      <>
                        <select
                          required
                          value={details.date}
                          onChange={(e) => setDetails({ ...details, date: e.target.value })}
                          className="w-full bg-transparent pl-3 pr-10 py-4 rounded-2xl outline-none focus:ring-4 focus:ring-blue-100 focus:border-[#100287] transition-all font-bold text-slate-700 appearance-none cursor-pointer"
                        >
                          {(tripDates.length > 0 ? tripDates : [details.date].filter(Boolean)).map((d) => (
                            <option key={d} value={d}>
                              {d}
                            </option>
                          ))}
                        </select>
                        <span className="material-symbols-outlined text-slate-400 text-lg pr-4 pointer-events-none absolute right-0">
                          expand_more
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {tripDirection === "from_campus" ? (
                <>
                  {/* Return Trip: Pickup Point (no price) */}
                  <div>
                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 ml-1">
                      Pickup Point (On Campus) *
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {returnPickupOptions.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setDetails({ ...details, service: item.label })}
                          className={`flex items-center gap-3 p-4 rounded-2xl border-2 transition-all text-left ${
                            details.service === item.label
                              ? "border-[#100287] bg-blue-50/70"
                              : "border-slate-100 bg-white hover:border-slate-200"
                          }`}
                        >
                          <span className={`material-symbols-outlined text-sm ${details.service === item.label ? "text-[#100287]" : "text-slate-400"}`}>
                            pin_drop
                          </span>
                          <span className={`text-[11px] font-black uppercase tracking-tight ${details.service === item.label ? "text-slate-900" : "text-slate-600"}`}>
                            {item.label}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Return Trip: Drop-off Destination & Price */}
                  <div>
                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 ml-1">
                      Select Drop-off Destination *
                    </label>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {returnPricingOptions.map((svc) => (
                        <button
                          key={svc.id}
                          type="button"
                          onClick={() => setDetails({ ...details, destination: svc.label, amount: svc.amount })}
                          className={`flex items-center justify-between p-4 rounded-2xl border-2 transition-all text-left ${
                            details.destination === svc.label
                              ? "border-[#100287] bg-blue-50"
                              : "border-slate-100 bg-white hover:border-slate-200"
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <span className={`material-symbols-outlined text-sm ${details.destination === svc.label ? "text-[#100287]" : "text-[#100287]/60"}`}>
                              {svc.icon || "location_on"}
                            </span>
                            <span className={`text-[11px] font-black uppercase tracking-tight ${details.destination === svc.label ? "text-[#100287]" : "text-slate-600"}`}>
                              {svc.label}
                            </span>
                          </div>
                          {svc.amount > 0 && (
                            <span className="text-[10px] font-black text-slate-400">
                              {formatNaira(svc.amount)}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                <>
                  {/* Outgoing Trip: Destination */}
                  <div className="grid md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 ml-1">Destination *</label>
                      <select
                        required
                        value={details.destination}
                        onChange={(e) => setDetails({ ...details, destination: e.target.value })}
                        className="w-full bg-slate-50 border border-slate-100 px-6 py-4 rounded-2xl outline-none focus:ring-4 focus:ring-blue-100 focus:border-[#100287] transition-all font-bold text-slate-700 cursor-pointer appearance-none"
                      >
                        <option value="Campus Gate">Campus Gate</option>
                        <option value="Hostels on Campus">Hostels on Campus</option>
                      </select>
                    </div>
                  </div>

                  {/* Outgoing Trip: Meeting Point & Price */}
                  <div>
                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 ml-1">Select Meeting Point</label>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {serviceOptions.map((svc) => (
                        <button
                          key={svc.id}
                          type="button"
                          onClick={() => setDetails({ ...details, service: svc.label, amount: svc.amount })}
                          className={`flex items-center justify-between p-4 rounded-2xl border-2 transition-all text-left ${details.service === svc.label ? 'border-[#100287] bg-blue-50' : 'border-slate-100 bg-white hover:border-slate-200'}`}
                        >
                          <div className="flex items-center gap-3">
                            <span className={`material-symbols-outlined text-sm ${details.service === svc.label ? 'text-[#100287]' : 'text-[#E7B036]'}`}>{svc.icon}</span>
                            <span className={`text-[11px] font-black uppercase tracking-tight ${details.service === svc.label ? 'text-[#100287]' : 'text-slate-600'}`}>{svc.label}</span>
                          </div>
                          {svc.amount > 0 && <span className="text-[10px] font-black text-slate-400">{formatNaira(svc.amount)}</span>}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}



              {/* Number of Seats (1 - 5) & Optional Co-Passengers */}
              <div className="bg-slate-50 border border-slate-100 rounded-2xl p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest">
                      Number of Seats (Max {MAX_SEATS})
                    </label>
                    <p className="text-xs font-bold text-slate-600 mt-1">
                      {seats} {seats === 1 ? "seat" : "seats"} &times; {formatNaira(details.amount)} ={" "}
                      <span className="text-[#100287] font-black">{formatNaira(totalAmount)}</span>
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleSeatsChange(seats - 1)}
                      disabled={seats <= 1}
                      aria-label="Decrease seats"
                      className="w-11 h-11 rounded-xl bg-white border border-slate-200 font-black text-lg text-slate-700 hover:border-[#100287] hover:text-[#100287] transition-all disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center"
                    >
                      &minus;
                    </button>
                    <div className="w-14 h-11 rounded-xl bg-white border-2 border-[#100287] font-black text-base text-[#100287] flex items-center justify-center">
                      {seats}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSeatsChange(seats + 1)}
                      disabled={seats >= MAX_SEATS}
                      aria-label="Increase seats"
                      className="w-11 h-11 rounded-xl bg-white border border-slate-200 font-black text-lg text-slate-700 hover:border-[#100287] hover:text-[#100287] transition-all disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center"
                    >
                      +
                    </button>
                  </div>
                </div>

                {seats > 1 && (
                  <div className="pt-4 border-t border-slate-200/80 space-y-3">
                    <div className="space-y-1">
                      <span className="block text-[10px] font-black text-slate-500 uppercase tracking-widest">
                        Co-Passenger Details (Optional)
                      </span>
                      <p className="text-[11px] font-bold text-slate-500 leading-relaxed">
                        If this extra seat is for <span className="text-slate-700">luggage</span>, you can leave this empty. If it is for <span className="text-[#100287]">another passenger</span>, please make sure you fill in their correct name and phone number.
                      </p>
                    </div>
                    <div className="space-y-2.5">
                      {coPassengers.map((cp, idx) => (
                        <div key={idx} className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <input
                            type="text"
                            placeholder={`Passenger ${idx + 2} Name (optional)`}
                            value={cp.name}
                            onChange={(e) => handleCoPassengerChange(idx, "name", e.target.value)}
                            className="w-full bg-white border border-slate-200 px-4 py-3 rounded-xl outline-none focus:ring-4 focus:ring-blue-100 focus:border-[#100287] transition-all font-bold text-slate-700 text-xs"
                          />
                          <input
                            type="tel"
                            placeholder={`Passenger ${idx + 2} Phone (optional)`}
                            value={cp.phone || ""}
                            onChange={(e) => handleCoPassengerChange(idx, "phone", e.target.value)}
                            className="w-full bg-white border border-slate-200 px-4 py-3 rounded-xl outline-none focus:ring-4 focus:ring-blue-100 focus:border-[#100287] transition-all font-bold text-slate-700 text-xs"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <button type="submit" className="w-full bg-[#100287] text-white py-5 rounded-2xl font-black text-lg hover:bg-[#030301] transition-all shadow-xl shadow-blue-600/25 flex items-center justify-center gap-3 group">
                Review Booking
                <span className="material-symbols-outlined group-hover:translate-x-1 transition-transform">arrow_forward</span>
              </button>
            </form>
          )}

          {step === 'paused' && (
            <div className="space-y-5 animate-in fade-in zoom-in duration-500">
              {/* Pulsing icon */}
              <div className="flex justify-center mt-8">
                <div className="relative">
                  <div className="w-16 h-16 rounded-full bg-amber-50 flex items-center justify-center shadow-inner">
                    <span className="material-symbols-outlined text-3xl text-amber-500">calendar_clock</span>
                  </div>
                  <div className="absolute -top-1 -right-1 w-6 h-6 bg-amber-400 rounded-full flex items-center justify-center shadow-md animate-bounce">
                    <span className="material-symbols-outlined text-white text-[10px]">priority_high</span>
                  </div>
                </div>
              </div>

              {/* Message */}
              <div className="text-center space-y-3">
                <p className="text-[10px] font-black text-amber-500 uppercase tracking-[0.25em]">Notice</p>
                {/* Headline removed here to avoid duplication with the main portal header */}
                <p className="text-slate-500 text-sm font-medium leading-relaxed px-2">
                  We&apos;re sorry &mdash; we are not accepting payments for the
                  <strong className="text-slate-700"> {details.date}</strong> trip at this time.
                  Please check back for the <strong className="text-slate-700">next available trip</strong>.
                </p>
              </div>

              {/* Info card */}
              <div className="bg-amber-50 border border-amber-100 rounded-3xl px-7 py-5 flex items-start gap-4">
                <span className="material-symbols-outlined text-amber-400 mt-0.5 shrink-0">info</span>
                <p className="text-[11px] text-amber-700 font-bold leading-relaxed">
                  Booking slots open again once a new trip is announced.
                  Follow our WhatsApp channel or check this page again soon.
                </p>
              </div>

              {/* Actions */}
              <div className="flex flex-col gap-3">
                <a
                  href="https://wa.me/2347070855579"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full bg-[#1FB34F] text-white py-5 rounded-2xl font-black hover:bg-[#19B14B] transition-all flex items-center justify-center gap-2 shadow-lg shadow-green-500/10"
                >
                  <span className="material-symbols-outlined">chat</span>
                  WhatsApp Inquiries
                </a>
                <button
                  onClick={() => setStep('form')}
                  className="w-full border-2 border-slate-100 text-slate-500 py-4 rounded-2xl font-black hover:bg-slate-50 transition-all uppercase text-[10px] tracking-widest"
                >
                  ← Go Back
                </button>
              </div>
            </div>
          )}

          {step === 'confirm' && (
            <div className="space-y-8 animate-in fade-in zoom-in duration-500">
              <div className="bg-[#F4F7FA] rounded-3xl p-8 border border-slate-200 relative overflow-hidden">
                <div className="space-y-4 relative z-10">
                  <div className="flex flex-col md:flex-row md:items-center justify-between border-b border-slate-200 pb-4 gap-1 md:gap-0">
                    <span className="text-xs font-black text-slate-400 uppercase tracking-widest">Client</span>
                    <span className="text-sm font-black text-slate-900 md:text-right w-full md:w-auto">{details.name}</span>
                  </div>
                  <div className="flex flex-col md:flex-row md:items-center justify-between border-b border-slate-200 pb-4 gap-1 md:gap-0">
                    <span className="text-xs font-black text-slate-400 uppercase tracking-widest">
                      {tripDirection === "from_campus" ? "Pickup Point" : "Meeting Point"}
                    </span>
                    <span className="text-sm font-black text-slate-900 md:text-right w-full md:w-auto">{details.service}</span>
                  </div>
                  <div className="flex flex-col md:flex-row md:items-center justify-between border-b border-slate-200 pb-4 gap-1 md:gap-0">
                    <span className="text-xs font-black text-slate-400 uppercase tracking-widest">
                      {tripDirection === "from_campus" ? "Drop-off Destination" : "Destination"}
                    </span>
                    <span className="text-sm font-black text-slate-900 md:text-right w-full md:w-auto">{details.destination}</span>
                  </div>
                  <div className="flex flex-col md:flex-row md:items-center justify-between border-b border-slate-200 pb-4 gap-1 md:gap-0">
                    <span className="text-xs font-black text-slate-400 uppercase tracking-widest">Scheduled</span>
                    <span className="text-sm font-black text-[#E7B036] md:text-right w-full md:w-auto">{details.date}</span>
                  </div>
                  <div className="flex flex-col md:flex-row md:items-center justify-between border-b border-slate-200 pb-4 gap-1 md:gap-0">
                    <span className="text-xs font-black text-slate-400 uppercase tracking-widest">Seats</span>
                    <span className="text-sm font-black text-slate-900 md:text-right w-full md:w-auto">
                      {seats} {seats === 1 ? "Seat" : "Seats"} ({formatNaira(details.amount)} each)
                    </span>
                  </div>
                  {seats > 1 && coPassengers.some((cp) => cp.name.trim() || cp.phone?.trim()) && (
                    <div className="flex flex-col md:flex-row md:items-start justify-between border-b border-slate-200 pb-4 gap-1 md:gap-4">
                      <span className="text-xs font-black text-slate-400 uppercase tracking-widest">Co-Passengers</span>
                      <span className="text-xs font-bold text-slate-700 md:text-right w-full md:w-auto">
                        {coPassengers
                          .map((cp) => [cp.name.trim(), cp.phone?.trim()].filter(Boolean).join(" — "))
                          .filter(Boolean)
                          .join(", ")}
                      </span>
                    </div>
                  )}
                  <div className="flex flex-col md:flex-row md:items-center justify-between pt-2 gap-1 md:gap-0">
                    <span className="text-lg font-black text-slate-900">Total Price</span>
                    <span className="text-2xl font-black text-[#100287] md:text-right w-full md:w-auto">{formatNaira(totalAmount)}</span>
                  </div>
                  {selectedGateway === "muvmonie" && (
                    <p className="text-[11px] font-bold text-slate-500 leading-relaxed">
                      MuvMonie adds a checkout fee between ₦50.00 and ₦50.50. You will transfer the exact amount shown on the next page.
                    </p>
                  )}
                </div>
              </div>

              {verifying ? (
                <div className="flex flex-col items-center justify-center gap-4 py-6">
                  <div className="w-10 h-10 border-4 border-[#100287] border-t-transparent rounded-full animate-spin" />
                  <p className="text-slate-600 font-black animate-pulse uppercase text-xs tracking-widest">Syncing Ledger...</p>
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row gap-3">
                  <button
                    onClick={() => setStep('form')}
                    className="flex-1 border-2 border-slate-100 text-slate-500 py-5 rounded-2xl font-black hover:bg-slate-50 transition-all uppercase text-[10px] tracking-widest"
                  >
                    Back
                  </button>
                  {!publicKey && selectedGateway === "paystack" ? (
                    <div className="flex-1 bg-amber-50 border border-amber-200 p-4 rounded-2xl flex flex-col items-center gap-2 text-center animate-pulse">
                      <span className="material-symbols-outlined text-amber-600">settings_suggest</span>
                      <p className="text-[10px] font-black text-amber-700 uppercase tracking-widest">Configuration Error: PAYSTACK_PUBLIC_KEY Missing</p>
                    </div>
                  ) : !process.env.NEXT_PUBLIC_MONNIFY_API_KEY && selectedGateway === "monnify" ? (
                    <div className="flex-1 bg-amber-50 border border-amber-200 p-4 rounded-2xl flex flex-col items-center gap-2 text-center animate-pulse">
                      <span className="material-symbols-outlined text-amber-600">settings_suggest</span>
                      <p className="text-[10px] font-black text-amber-700 uppercase tracking-widest">Configuration Error: MONNIFY_API_KEY Missing</p>
                    </div>
                  ) : (
                    <button
                      onClick={handlePay}
                      className="flex-[2] bg-[#100287] text-white py-5 rounded-2xl font-black text-lg hover:bg-[#030301] transition-all shadow-xl shadow-blue-600/30 flex items-center justify-center gap-3"
                    >
                      <span className="material-symbols-outlined">lock</span>
                      Pay Securely {payButtonLabel}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {step === 'success' && (
            <div className="text-center space-y-8 animate-in slide-in-from-bottom duration-500">
              <div className="w-20 h-20 bg-green-50 rounded-full flex items-center justify-center mx-auto shadow-inner">
                <span className="material-symbols-outlined text-5xl text-green-500">check_circle</span>
              </div>
              <div>
                <h3 className="text-2xl font-black text-slate-900 uppercase tracking-tighter">Verified</h3>
                <p className="text-slate-500 mt-2 font-medium">Order confirmed for <strong>{details.date}</strong>.</p>
              </div>

              <div className="flex flex-col gap-2">
                <a
                  href="tel:+2347070855579"
                  className="w-full bg-[#0047BB] text-white py-5 rounded-2xl font-black hover:bg-[#001B44] transition-all flex items-center justify-center gap-2"
                >
                  <span className="material-symbols-outlined">call</span>
                  Support: +234 707 085 5579
                </a>
                <button
                  onClick={() => window.location.reload()}
                  className="w-full bg-slate-900/5 text-slate-500 py-4 rounded-2xl font-black hover:bg-slate-100 transition-all border border-slate-100"
                >
                  Done
                </button>
              </div>
            </div>
          )}

          {step === 'failed' && (
            <div className="text-center space-y-8 animate-in shake duration-500">
              <div className="w-20 h-20 bg-red-50 rounded-full flex items-center justify-center mx-auto">
                <span className="material-symbols-outlined text-5xl text-red-500">warning</span>
              </div>
              <div>
                <h3 className="text-2xl font-black text-slate-900">Verification Error</h3>
                <p className="text-red-500 text-sm font-bold mt-2 px-4 py-3 bg-red-50 rounded-xl border border-red-100 leading-relaxed">
                  {errorMessage}
                </p>
              </div>
              <div className="flex gap-4">
                <button onClick={() => setStep('confirm')} className="flex-1 bg-[#100287] text-white py-5 rounded-2xl font-black">Retry</button>
                <button onClick={() => setStep('form')} className="flex-1 border-2 border-slate-100 text-slate-500 py-5 rounded-2xl font-black">Edit</button>
              </div>
            </div>
          )}

        </div>

        <div className="bg-slate-50/50 px-10 py-5 border-t border-slate-100 text-center">
          <p className="text-[9px] font-black text-slate-400 uppercase tracking-[0.3em]">
            Official Safetafi Logistics Terminal
          </p>
        </div>
      </div>
    </div>
    </>
  );
}
