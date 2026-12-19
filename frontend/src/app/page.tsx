import Link from "next/link";

export default function HomePage() {
  return (
    <main className="mx-auto max-w-3xl p-8">
      <h1 className="text-3xl font-bold text-stone-900">Dharti MVP</h1>
      <p className="mt-2 text-sm text-stone-600">
        Agri Equipment Rental Management System — Module Portals
      </p>
      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Link
          href="/owner"
          className="rounded-xl border border-emerald-200 bg-white p-5 shadow-sm hover:border-emerald-500"
        >
          <h2 className="font-semibold text-emerald-800">C4: Owner & Finance Portal</h2>
          <p className="mt-1 text-xs text-stone-600">
            Authentication, rate cards, payments, village dues, and machine ROI.
          </p>
        </Link>
        <div className="rounded-xl border border-stone-200 bg-stone-50 p-5 text-stone-500">
          <h2 className="font-semibold">C1 / C2 / C3 Portals</h2>
          <p className="mt-1 text-xs">
            Farmer Intake (/farmer), Dispatch (/dispatch), and Operator (/operator) owned by C1–C3.
          </p>
        </div>
      </div>
    </main>
  );
}
