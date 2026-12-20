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
    const totalSeats = successfulOnes.reduce(
      (acc, t) => acc + parseBookingDescription(t.description).seats,
      0,
    );
    const totalCheckouts = filteredStats.length;
    const avgOrderValue = successCount > 0 ? totalRevenue / successCount : 0;

    return { totalRevenue, successCount, totalSeats, totalCheckouts, avgOrderValue };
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
        {/* Revenue Card */}
        <div className="bg-white p-6 md:p-8 rounded-[2rem] border border-slate-100 shadow-sm relative overflow-hidden group hover:shadow-xl hover:shadow-blue-600/5 transition-all">
          <div className="absolute -right-4 -bottom-4 opacity-5 group-hover:scale-150 transition-transform">
            <span className="material-symbols-outlined text-9xl text-[#0047BB]">payments</span>
          </div>
          <p className="text-[10px] md:text-xs font-black text-slate-400 uppercase tracking-widest mb-2">
            Revenue {isAllTime ? "(All Time)" : "(Selected)"}
          </p>
          <div className="flex items-baseline gap-2">
            <h3 className="text-2xl md:text-3xl font-black text-[#0047BB]">
              {formatNaira(stats.totalRevenue)}
            </h3>
          </div>
          <p className="text-[10px] md:text-xs text-slate-400 mt-4 leading-relaxed font-medium">
            From <strong>{stats.successCount}</strong> successful bookings &middot; <strong>{stats.totalSeats}</strong> {stats.totalSeats === 1 ? "seat" : "seats"}.
          </p>
        </div>

        {/* Volume Card */}
        <div className="bg-white p-6 md:p-8 rounded-[2rem] border border-slate-100 shadow-sm relative overflow-hidden group hover:shadow-xl hover:shadow-orange-600/5 transition-all">
          <div className="absolute -right-4 -bottom-4 opacity-5 group-hover:scale-150 transition-transform">
            <span className="material-symbols-outlined text-9xl text-orange-600">bar_chart</span>
          </div>
          <p className="text-[10px] md:text-xs font-black text-slate-400 uppercase tracking-widest mb-2">
            Checkouts {isAllTime ? "(Total)" : "(Selected)"}
          </p>
          <div className="flex items-baseline gap-2">
            <h3 className="text-2xl md:text-3xl font-black text-slate-900">
              {stats.totalCheckouts}
            </h3>
          </div>
          <p className="text-[10px] md:text-xs text-slate-400 mt-4 leading-relaxed font-medium">
            Success Rate: <strong>{stats.totalCheckouts > 0 ? Math.round((stats.successCount / stats.totalCheckouts) * 100) : 0}%</strong>
          </p>
        </div>

        {/* Average Order Value Card */}
        <div className="bg-[#001B44] p-6 md:p-8 rounded-[2rem] border border-slate-800 shadow-2xl relative overflow-hidden group">
          <div className="absolute -right-4 -bottom-4 opacity-10">
            <span className="material-symbols-outlined text-9xl text-white">analytics</span>
          </div>
          <p className="text-[10px] md:text-xs font-black text-slate-500 uppercase tracking-widest mb-2">
            Avg. Size {isAllTime ? "(Overall)" : "(Selected)"}
          </p>
          <div className="flex items-baseline gap-2">
            <h3 className="text-2xl md:text-3xl font-black text-white">
              {formatNaira(stats.avgOrderValue)}
            </h3>
          </div>
          <p className="text-[10px] md:text-xs text-slate-400 mt-4 leading-relaxed">
            Per successful logistics booking.
          </p>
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
