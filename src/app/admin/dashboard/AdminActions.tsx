"use client";

export default function AdminActions() {
  // Refresh Function
  const handleRefresh = () => {
    window.location.reload();
  };

  return (
    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full md:w-auto">
      <button
        onClick={handleRefresh}
        className="bg-white text-slate-600 px-6 py-3 rounded-xl font-bold shadow-sm border border-slate-200 hover:bg-slate-50 transition-all flex justify-center items-center gap-2 active:scale-95 w-full sm:w-auto"
      >
        <span className="material-symbols-outlined text-xl">sync</span>
        Refresh
      </button>
    </div>
  );
}
