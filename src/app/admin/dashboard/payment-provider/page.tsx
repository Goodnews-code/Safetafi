import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import Sidebar from "../Sidebar";
import PaymentProviderControl from "../PaymentProviderControl";

export default async function PaymentProviderPage() {
  const cookieStore = await cookies();
  const session = cookieStore.get("admin_session");

  if (session?.value !== "authenticated") {
    redirect("/admin");
  }

  async function handleLogout() {
    "use server";
    const cookieStore = await cookies();
    cookieStore.delete("admin_session");
    redirect("/admin");
  }

  return (
    <div className="min-h-screen bg-[#F4F7FA] flex font-sans overflow-x-hidden">
      <Sidebar handleLogout={handleLogout} />

      <main className="flex-1 min-w-0 md:ml-64 p-4 sm:p-6 md:p-10 max-w-4xl w-full">
        <header className="mb-10">
          <div>
            <h2 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">
              Payment Provider
            </h2>
            <p className="text-slate-500 font-medium text-sm md:text-base mt-1">
              Isolated production control for switching the active checkout gateway.
            </p>
          </div>
        </header>

        <PaymentProviderControl />
      </main>
    </div>
  );
}
