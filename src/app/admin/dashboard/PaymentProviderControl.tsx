"use client";

import { useState, useEffect } from "react";

type Gateway = "paystack" | "monnify" | "muvmonie";

const GATEWAYS: {
  id: Gateway;
  name: string;
  icon: string;
  description: string;
}[] = [
  {
    id: "paystack",
    name: "Paystack",
    icon: "bolt",
    description: "Card, bank transfer & USSD checkout via Paystack.",
  },
  {
    id: "monnify",
    name: "Monnify",
    icon: "account_balance_wallet",
    description: "Monnify virtual account & card checkout.",
  },
  {
    id: "muvmonie",
    name: "MuvMonie",
    icon: "account_balance",
    description: "Hosted MuvMonie transfer checkout with automatic status verification.",
  },
];

export default function PaymentProviderControl() {
  const [activeGateway, setActiveGateway] = useState<Gateway>("paystack");
  const [pendingGateway, setPendingGateway] = useState<Gateway | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ type: "success" | "error"; msg: string } | null>(null);

  useEffect(() => {
    fetch("/api/admin/settings")
      .then((r) => r.json())
      .then((data) => {
        setActiveGateway((data.payment_gateway as Gateway) ?? "paystack");
      })
      .catch(() => showToast("error", "Could not load payment provider settings."))
      .finally(() => setLoading(false));
  }, []);

  function showToast(type: "success" | "error", msg: string) {
    setToast({ type, msg });
    setTimeout(() => setToast(null), 4500);
  }

  function startSwitch(gateway: Gateway) {
    if (gateway === activeGateway) return;
    setPendingGateway(gateway);
    setAcknowledged(false);
    setConfirmText("");
  }

  function cancelSwitch() {
    setPendingGateway(null);
    setAcknowledged(false);
    setConfirmText("");
  }

  async function confirmSwitch() {
    if (!pendingGateway) return;
    if (!acknowledged || confirmText.trim().toUpperCase() !== pendingGateway.toUpperCase()) {
      showToast("error", `Please check the confirmation box and type ${pendingGateway.toUpperCase()}.`);
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payment_gateway: pendingGateway }),
      });
      const data = await res.json();
      if (data.status) {
        setActiveGateway(pendingGateway);
        showToast("success", `Live payment provider switched to ${pendingGateway.toUpperCase()}.`);
        cancelSwitch();
      } else {
        showToast("error", data.error || "Failed to switch payment provider.");
      }
    } catch {
      showToast("error", "Network error while switching payment provider.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Strict Production Warning Banner */}
      <div className="bg-red-50 border-2 border-red-300 rounded-[2rem] p-6 md:p-7 flex items-start gap-4 shadow-sm">
        <div className="w-12 h-12 rounded-2xl bg-red-600 text-white flex items-center justify-center flex-shrink-0 shadow-md shadow-red-600/20">
          <span className="material-symbols-outlined text-2xl">warning</span>
        </div>
        <div className="space-y-1.5">
          <p className="text-xs font-black uppercase tracking-widest text-red-700">
            Strict Production Warning — Live Checkout Control
          </p>
          <p className="text-sm font-bold text-red-900 leading-relaxed">
            Changing the active payment provider takes effect immediately for every customer on the live portal.
            Do NOT switch providers while trips are open unless authorized or resolving an active gateway outage.
          </p>
        </div>
      </div>

      {/* Main Provider Card */}
      <div className="bg-white rounded-[2rem] border border-slate-100 shadow-sm p-6 md:p-8 relative overflow-hidden">
        {toast && (
          <div
            className={`mb-6 px-5 py-3.5 rounded-2xl text-xs font-black tracking-wide shadow-md ${
              toast.type === "success" ? "bg-green-500 text-white" : "bg-red-600 text-white"
            }`}
          >
            {toast.msg}
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6 pb-6 border-b border-slate-100">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-[#100287]/10 rounded-2xl flex items-center justify-center">
              <span className="material-symbols-outlined text-[#100287] text-xl">payments</span>
            </div>
            <div>
              <h3 className="text-base font-black text-slate-900 tracking-tight">Active Payment Gateway</h3>
              <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">
                Protected from accidental edits
              </p>
            </div>
          </div>

          {!loading && (
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-green-50 border border-green-200 text-green-700 text-xs font-black uppercase tracking-wider">
              <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />
              Live: {activeGateway}
            </div>
          )}
        </div>

        {loading ? (
          <div className="flex items-center gap-3 py-6">
            <div className="w-5 h-5 border-2 border-[#100287] border-t-transparent rounded-full animate-spin" />
            <span className="text-xs text-slate-400 font-bold uppercase tracking-widest">Loading provider...</span>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {GATEWAYS.map((gw) => {
              const isCurrent = activeGateway === gw.id;
              const isSelectedForSwitch = pendingGateway === gw.id;
              return (
                <button
                  key={gw.id}
                  type="button"
                  disabled={isCurrent || saving}
                  onClick={() => startSwitch(gw.id)}
                  className={`text-left p-5 rounded-2xl border-2 transition-all flex flex-col justify-between gap-4 ${
                    isCurrent
                      ? "border-green-500 bg-green-50/60 cursor-default"
                      : isSelectedForSwitch
                        ? "border-red-500 bg-red-50/50 ring-4 ring-red-100"
                        : "border-slate-200 bg-slate-50/50 hover:border-slate-300 hover:bg-white cursor-pointer"
                  }`}
                >
                  <div className="flex items-center justify-between w-full">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                        isCurrent
                          ? "bg-green-600 text-white"
                          : isSelectedForSwitch
                            ? "bg-red-600 text-white"
                            : "bg-white border border-slate-200 text-slate-600"
                      }`}
                    >
                      <span className="material-symbols-outlined text-xl">{gw.icon}</span>
                    </div>
                    {isCurrent ? (
                      <span className="text-[10px] font-black uppercase tracking-widest bg-green-600 text-white px-2.5 py-1 rounded-lg">
                        Active
                      </span>
                    ) : (
                      <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                        Select to switch
                      </span>
                    )}
                  </div>

                  <div>
                    <p className="font-black text-slate-900 text-base">{gw.name}</p>
                    <p className="text-xs text-slate-500 font-medium mt-1 leading-relaxed">{gw.description}</p>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Strict Confirmation Gate */}
        {pendingGateway && (
          <div className="mt-6 p-6 rounded-2xl bg-red-50 border-2 border-red-300 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-black uppercase tracking-widest text-red-700">
                  Confirm Provider Switch: {activeGateway.toUpperCase()} &rarr; {pendingGateway.toUpperCase()}
                </p>
                <p className="text-sm font-semibold text-red-900 mt-1">
                  To prevent accidental production changes, complete both verification steps below.
                </p>
              </div>
              <button
                type="button"
                onClick={cancelSwitch}
                className="text-xs font-black uppercase tracking-wider text-red-700 hover:text-red-900 px-3 py-1.5 rounded-lg bg-white border border-red-200"
              >
                Cancel
              </button>
            </div>

            <label className="flex items-start gap-3 cursor-pointer bg-white p-4 rounded-xl border border-red-200">
              <input
                type="checkbox"
                checked={acknowledged}
                onChange={(e) => setAcknowledged(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-red-600"
              />
              <span className="text-xs font-bold text-slate-800 leading-relaxed">
                I understand that switching to <span className="uppercase font-black text-red-700">{pendingGateway}</span> immediately changes the live payment gateway for all Safetafi customers.
              </span>
            </label>

            <div className="space-y-1.5">
              <label className="block text-[10px] font-black uppercase tracking-widest text-red-800">
                Type <span className="bg-white px-2 py-0.5 rounded border border-red-200">{pendingGateway.toUpperCase()}</span> to confirm
              </label>
              <input
                type="text"
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder={pendingGateway.toUpperCase()}
                className="w-full bg-white border border-red-300 px-4 py-3 rounded-xl outline-none focus:ring-4 focus:ring-red-100 focus:border-red-600 font-black text-sm text-slate-900 uppercase"
              />
            </div>

            <div className="flex justify-end gap-3 pt-1">
              <button
                type="button"
                onClick={cancelSwitch}
                className="px-5 py-3 rounded-xl font-bold text-xs text-slate-600 bg-white border border-slate-200 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmSwitch}
                disabled={
                  saving ||
                  !acknowledged ||
                  confirmText.trim().toUpperCase() !== pendingGateway.toUpperCase()
                }
                className="px-6 py-3 rounded-xl font-black text-xs uppercase tracking-wider bg-red-600 text-white shadow-lg shadow-red-600/20 hover:bg-red-700 transition-all disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-2"
              >
                <span className={`material-symbols-outlined text-base ${saving ? "animate-spin" : ""}`}>
                  {saving ? "progress_activity" : "shield_lock"}
                </span>
                {saving ? "Switching..." : `Confirm Switch to ${pendingGateway.toUpperCase()}`}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
