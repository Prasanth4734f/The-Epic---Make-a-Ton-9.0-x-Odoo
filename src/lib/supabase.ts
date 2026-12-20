import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export interface SyncEventPayload {
  entity_table: string;
  action: "INSERT" | "UPDATE" | "DELETE" | "UPSERT";
  record_id: string | null;
  payload: Record<string, unknown>;
}

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

let cachedClient: SupabaseClient | null = null;
const pendingSyncs = new Set<Promise<void>>();

export function isSupabaseConfigured(): boolean {
  return Boolean(supabaseUrl && supabaseAnonKey);
}

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (!cachedClient) {
    cachedClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false },
    });
  }
  return cachedClient;
}

export function pushSyncEvents(events: SyncEventPayload[]): void {
  if (!isSupabaseConfigured() || events.length === 0) return;

  const task = (async () => {
    try {
      const res = await fetch(`${supabaseUrl}/functions/v1/dharti-sync`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${supabaseAnonKey}`,
          apikey: supabaseAnonKey,
        },
        body: JSON.stringify({ events }),
        cache: "no-store",
      });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        console.error(`[supabase-sync] HTTP ${res.status}: ${text}`);
      }
    } catch (err) {
      console.error("[supabase-sync] Failed to sync events:", err);
    }
  })();

  pendingSyncs.add(task);
  task.finally(() => {
    pendingSyncs.delete(task);
  });
}

export async function pushSyncEventsAwait(events: SyncEventPayload[]): Promise<{ synced: number }> {
  if (!isSupabaseConfigured() || events.length === 0) return { synced: 0 };

  const res = await fetch(`${supabaseUrl}/functions/v1/dharti-sync`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${supabaseAnonKey}`,
      apikey: supabaseAnonKey,
    },
    body: JSON.stringify({ events }),
    cache: "no-store",
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Supabase sync failed (${res.status}): ${text}`);
  }
  const data = await res.json();
  return { synced: Number(data?.result?.synced ?? events.length) };
}

export async function flushPendingSyncs(): Promise<void> {
  if (pendingSyncs.size === 0) return;
  await Promise.allSettled(Array.from(pendingSyncs));
}

export async function getSupabaseStats(): Promise<{
  ok: boolean;
  stats?: { records: number; events: number; by_table: Record<string, number> };
  error?: string;
}> {
  if (!isSupabaseConfigured()) {
    return { ok: false, error: "Supabase environment variables are not configured" };
  }
  try {
    const res = await fetch(`${supabaseUrl}/functions/v1/dharti-sync`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${supabaseAnonKey}`,
        apikey: supabaseAnonKey,
      },
      cache: "no-store",
    });
    const data = await res.json();
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error || `HTTP ${res.status}` };
    }
    return { ok: true, stats: data.stats };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
