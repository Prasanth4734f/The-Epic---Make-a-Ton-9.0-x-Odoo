import { NextResponse } from "next/server";
import { syncAllTablesToSupabase } from "@/lib/db";
import { flushPendingSyncs, getSupabaseStats, isSupabaseConfigured } from "@/lib/supabase";

export async function GET() {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ configured: false, ok: false, error: "Not configured" }, { status: 503 });
  }
  await flushPendingSyncs();
  const res = await getSupabaseStats();
  return NextResponse.json({
    configured: true,
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    ...res,
  });
}

export async function POST() {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ configured: false, ok: false, error: "Not configured" }, { status: 503 });
  }
  try {
    const syncRes = await syncAllTablesToSupabase();
    const statsRes = await getSupabaseStats();
    return NextResponse.json({
      configured: true,
      ok: true,
      synced: syncRes.synced,
      stats: statsRes.stats,
    });
  } catch (err) {
    return NextResponse.json(
      { configured: true, ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
