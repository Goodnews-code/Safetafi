"use client";

import { useMemo, useState, useCallback } from "react";
import TransactionTable from "./TransactionTable";
import { parseBookingDescription } from "@/lib/bookingSeats";

interface Transaction {
  id: string;
  reference: string;
  amount: number;
  currency: string;
  email: string;
  phone: string;
  customer_name: string;
  service: string;
  destination: string;
  date: string;
  description: string;
  status: string;
  paid_at: string;
  created_at: string;
}

interface StatTransaction {
  id: string;
  amount: number;
  status: string;
  service?: string;
  destination: string;
  date: string;
  description?: string;
}

interface TransactionLedgerProps {
  allTransactions: StatTransaction[];
  recentTransactions: Transaction[];
  currentTripDate: string;
}

export default function TransactionLedger({
  allTransactions,
  recentTransactions,
}: TransactionLedgerProps) {
  const [filteredStats, setFilteredStats] = useState<StatTransaction[] | Transaction[]>(allTransactions);
  const [isAllTime, setIsAllTime] = useState(true);
  const [visibleTransactions, setVisibleTransactions] = useState<Transaction[]>(recentTransactions);
  const [exporting, setExporting] = useState(false);

  const handleFilteredChange = useCallback((transactions: Transaction[], isAll: boolean) => {
    setIsAllTime(isAll);
    setVisibleTransactions(transactions);
    if (isAll) {
      setFilteredStats(allTransactions);
    } else {
      setFilteredStats(transactions);
    }
  }, [allTransactions]);

  const handleExport = useCallback(() => {
    if (!visibleTransactions || visibleTransactions.length === 0) {
      alert("No data to export.");
      return;
    }
    setExporting(true);
    try {
      const headers = ["Customer", "Phone", "Email", "Seats", "Co-Passengers", "Meeting Point", "Destination", "Schedule", "Amount (NGN)", "Status", "Reference", "Transaction Date"];
      const rows = visibleTransactions.map((tr) => {
        const parsed = parseBookingDescription(tr.description);
        return [
          `"${tr.customer_name || 'Anonymous'}"`,
          `"${tr.phone || 'N/A'}"`,
          `"${tr.email || 'N/A'}"`,
          parsed.seats,
          `"${parsed.coPassengers.join("; ")}"`,
          `"${tr.service || 'Logistics'}"`,
          `"${tr.destination || 'N/A'}"`,
          `"${tr.date || 'N/A'}"`,
          tr.amount || 0,
          tr.status?.toUpperCase() || 'UNKNOWN',
          `"${tr.reference}"`,
          `"${new Date(tr.created_at || tr.paid_at).toLocaleString()}"`
        ];
      });
      const csvContent = [headers.join(","), ...rows.map((row) => row.join(","))].join("\n");
      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.setAttribute("href", url);
      const label = isAllTime ? "all" : "filtered";
      link.setAttribute("download", `safetafi_ledger_${label}_${new Date().toISOString().split('T')[0]}.csv`);
      link.style.visibility = "hidden";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error("Export failed:", err);
      alert("Failed to export data.");
    } finally {
      setExporting(false);
    }
  }, [visibleTransactions, isAllTime]);

  // Calculate Global or Filtered Stats
  const stats = useMemo(() => {
    const successfulOnes = filteredStats.filter(
      (t) => t.status === "success" || t.status === "test_success"
    );
    const totalRevenue = successfulOnes.reduce((acc, t) => acc + (t.amount || 0), 0);
    const successCount = successfulOnes.length;

    let totalSeats = 0;
    let namedSeats = 0;
    let extraLuggageSeats = 0;

    for (const t of successfulOnes) {
      const parsed = parseBookingDescription(t.description);
      totalSeats += parsed.seats;
      const namedInBooking = 1 + parsed.coPassengers.length;
      namedSeats += Math.min(parsed.seats, namedInBooking);
      extraLuggageSeats += Math.max(0, parsed.seats - namedInBooking);
    }

    const totalCheckouts = filteredStats.length;
    const successRate =
      totalCheckouts > 0 ? Math.round((successCount / totalCheckouts) * 100) : 0;
    const avgOrderValue = successCount > 0 ? totalRevenue / successCount : 0;

    return {
      totalRevenue,
      successCount,
      totalSeats,
      namedSeats,
      extraLuggageSeats,
      totalCheckouts,
      successRate,
      avgOrderValue,
    };
  }, [filteredStats]);

  const formatNaira = (amt: number) =>
    new Intl.NumberFormat("en-NG", {
      style: "currency",
      currency: "NGN",
      minimumFractionDigits: 0,
    }).format(amt);

  return (
    <div className="space-y-8">
      {/* Export Bar */}
      <div className="flex items-center justify-between">
        <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
          {isAllTime
            ? `All ${visibleTransactions.length} transactions`
            : `${visibleTransactions.length} filtered transaction${visibleTransactions.length !== 1 ? 's' : ''}`}
        </p>
        <button
          onClick={handleExport}
          disabled={exporting || visibleTransactions.length === 0}
          className="bg-[#0047BB] text-white px-5 py-2.5 rounded-xl text-xs font-black shadow-lg shadow-blue-600/20 hover:bg-[#001B44] transition-all flex items-center gap-2 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <span className={`material-symbols-outlined text-base ${exporting ? 'animate-spin' : ''}`}>
            {exporting ? 'progress_activity' : 'download'}
          </span>
          {exporting ? 'Preparing...' : `Export ${isAllTime ? 'All' : 'Filtered'} CSV`}
        </button>
      </div>

      {/* Statistics Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6">
        {/* Column 1: Total Payments In (Revenue) */}
        <div className="bg-white p-6 md:p-7 rounded-[2rem] border border-slate-100 shadow-sm relative overflow-hidden group hover:shadow-xl hover:shadow-blue-600/5 transition-all">
          <div className="absolute -right-4 -bottom-4 opacity-5 group-hover:scale-150 transition-transform">
            <span className="material-symbols-outlined text-9xl text-[#0047BB]">payments</span>
          </div>
          <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">
            Payments In {isAllTime ? "(All Time)" : "(Selected)"}
          </p>
          <div className="flex items-baseline gap-2">
            <h3 className="text-2xl md:text-3xl font-black text-[#0047BB]">
              {formatNaira(stats.totalRevenue)}
            </h3>
          </div>
          <p className="text-[11px] text-slate-500 mt-4 leading-relaxed font-medium">
            From <strong>{stats.successCount}</strong> verified {stats.successCount === 1 ? "payment" : "payments"} &middot; Avg{" "}
            <strong>{formatNaira(stats.avgOrderValue)}</strong>
          </p>
        </div>

        {/* Column 2: Total Seats Booked */}
        <div className="bg-white p-6 md:p-7 rounded-[2rem] border border-slate-100 shadow-sm relative overflow-hidden group hover:shadow-xl hover:shadow-indigo-600/5 transition-all">
          <div className="absolute -right-4 -bottom-4 opacity-5 group-hover:scale-150 transition-transform">
            <span className="material-symbols-outlined text-9xl text-[#100287]">airline_seat_recline_extra</span>
          </div>
          <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">
            Total Seats {isAllTime ? "(All Time)" : "(Selected)"}
          </p>
          <div className="flex items-baseline gap-2">
            <h3 className="text-2xl md:text-3xl font-black text-slate-900">
              {stats.totalSeats}
            </h3>
            <span className="text-xs font-black text-[#100287] uppercase tracking-wider">
              {stats.totalSeats === 1 ? "Seat" : "Seats"}
            </span>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-1.5 text-[10px] font-black">
            <span className="bg-blue-50 text-[#100287] px-2.5 py-1 rounded-lg border border-blue-100">
              {stats.namedSeats} Named
            </span>
            {stats.extraLuggageSeats > 0 && (
              <span className="bg-amber-50 text-amber-700 px-2.5 py-1 rounded-lg border border-amber-100">
                {stats.extraLuggageSeats} Extra / Luggage
              </span>
            )}
          </div>
        </div>

        {/* Column 3: Checkouts & Success Rate */}
        <div className="bg-white p-6 md:p-7 rounded-[2rem] border border-slate-100 shadow-sm relative overflow-hidden group hover:shadow-xl hover:shadow-orange-600/5 transition-all">
          <div className="absolute -right-4 -bottom-4 opacity-5 group-hover:scale-150 transition-transform">
            <span className="material-symbols-outlined text-9xl text-orange-600">bar_chart</span>
          </div>
          <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">
            Checkouts {isAllTime ? "(Total)" : "(Selected)"}
          </p>
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-2xl md:text-3xl font-black text-slate-900">
              {stats.totalCheckouts}
            </h3>
            <span className="text-xs font-black text-green-600 bg-green-50 px-2.5 py-1 rounded-lg border border-green-100">
              {stats.successRate}% Verified
            </span>
          </div>
          <div className="mt-4 space-y-1.5">
            <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-green-500 rounded-full transition-all duration-500"
                style={{ width: `${stats.successRate}%` }}
              />
            </div>
            <p className="text-[10px] text-slate-400 font-medium">
              {stats.successCount} paid of {stats.totalCheckouts} attempts
            </p>
          </div>
        </div>
      </div>

      {/* Transaction Table */}
      <TransactionTable 
        transactions={recentTransactions} 
        title="All Orders" 
        onFilteredTransactionsChange={handleFilteredChange}
      />
    </div>
  );
}
