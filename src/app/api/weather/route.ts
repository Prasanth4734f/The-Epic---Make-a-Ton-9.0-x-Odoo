import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireRole } from "@/lib/auth";

const INDORE_LAT = 22.7196;
const INDORE_LON = 75.8577;

export interface WeatherForecastDay {
  date: string;
  tempMin: number;
  tempMax: number;
  rainMm: number;
  condition: string;
}

export async function GET(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER", "FARMER", "OPERATOR"]);
  if (auth instanceof NextResponse) return auth;

  const { searchParams } = new URL(req.url);
  const city = searchParams.get("city") || "Indore";

  const db = getDb();
  const thresholdRow = db.prepare("SELECT value FROM system_settings WHERE key = 'rainfall_threshold_mm'").get() as { value: string } | undefined;
  const thresholdMm = Number(thresholdRow?.value || 100);
  const cumulativeMm = (db.prepare("SELECT COALESCE(SUM(rainfall_mm), 0) as s FROM rainfall_records").get() as { s: number }).s;

  const apiKey = process.env.OPENWEATHER_API_KEY?.trim();

  // 1. Primary: OpenWeatherMap when OPENWEATHER_API_KEY is configured
  if (apiKey) {
    try {
      const [curRes, fcRes] = await Promise.all([
        fetch(`https://api.openweathermap.org/data/2.5/weather?q=${encodeURIComponent(city)},IN&units=metric&appid=${encodeURIComponent(apiKey)}`, {
          next: { revalidate: 600 },
        }),
        fetch(`https://api.openweathermap.org/data/2.5/forecast?q=${encodeURIComponent(city)},IN&units=metric&appid=${encodeURIComponent(apiKey)}`, {
          next: { revalidate: 600 },
        }),
      ]);

      if (curRes.ok && fcRes.ok) {
        const cur = await curRes.json();
        const fc = await fcRes.json();

        const dayMap = new Map<string, WeatherForecastDay>();
        for (const item of fc.list || []) {
          const date = String(item.dt_txt || "").slice(0, 10);
          if (!date) continue;
          const prev = dayMap.get(date);
          const tMin = Number(item.main?.temp_min ?? 0);
          const tMax = Number(item.main?.temp_max ?? 0);
          const rain = Number(item.rain?.["3h"] ?? 0);
          const cond = String(item.weather?.[0]?.main || "Clear");
          if (!prev) {
            dayMap.set(date, { date, tempMin: tMin, tempMax: tMax, rainMm: rain, condition: cond });
          } else {
            prev.tempMin = Math.min(prev.tempMin, tMin);
            prev.tempMax = Math.max(prev.tempMax, tMax);
            prev.rainMm = Number((prev.rainMm + rain).toFixed(1));
          }
        }

        return NextResponse.json({
          source: "openweathermap",
          hasApiKey: true,
          location: `${cur.name || city}, MP`,
          current: {
            temp: Math.round(Number(cur.main?.temp ?? 0)),
            feelsLike: Math.round(Number(cur.main?.feels_like ?? 0)),
            humidity: Number(cur.main?.humidity ?? 0),
            windKmh: Math.round(Number(cur.wind?.speed ?? 0) * 3.6),
            rainMm: Number(cur.rain?.["1h"] ?? cur.rain?.["3h"] ?? 0),
            condition: String(cur.weather?.[0]?.description || "Clear"),
          },
          forecast: Array.from(dayMap.values()).slice(0, 5),
          thresholdMm,
          cumulativeMm,
          thresholdReached: cumulativeMm >= thresholdMm,
        });
      }
    } catch {
      // Fall through cleanly to Open-Meteo fallback
    }
  }

  // 2. Zero-key live fallback: Open-Meteo (Indore coordinates)
  try {
    const omRes = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${INDORE_LAT}&longitude=${INDORE_LON}&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,wind_speed_10m,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,weather_code&timezone=Asia%2FKolkata&forecast_days=5`,
      { next: { revalidate: 600 } }
    );
    if (omRes.ok) {
      const om = await omRes.json();
      const wmoLabel = (code: number) => {
        if (code === 0) return "Clear sky";
        if (code <= 3) return "Partly cloudy";
        if (code <= 48) return "Fog / Haze";
        if (code <= 67) return "Rain";
        if (code <= 77) return "Drizzle";
        if (code <= 82) return "Showers";
        return "Thunderstorm";
      };

      const forecast: WeatherForecastDay[] = (om.daily?.time || []).map((date: string, i: number) => ({
        date,
        tempMin: Math.round(Number(om.daily?.temperature_2m_min?.[i] ?? 0)),
        tempMax: Math.round(Number(om.daily?.temperature_2m_max?.[i] ?? 0)),
        rainMm: Number(om.daily?.precipitation_sum?.[i] ?? 0),
        condition: wmoLabel(Number(om.daily?.weather_code?.[i] ?? 0)),
      }));

      return NextResponse.json({
        source: "open-meteo",
        hasApiKey: Boolean(apiKey),
        location: `${city}, MP (Live)`,
        current: {
          temp: Math.round(Number(om.current?.temperature_2m ?? 0)),
          feelsLike: Math.round(Number(om.current?.apparent_temperature ?? 0)),
          humidity: Number(om.current?.relative_humidity_2m ?? 0),
          windKmh: Math.round(Number(om.current?.wind_speed_10m ?? 0)),
          rainMm: Number(om.current?.precipitation ?? 0),
          condition: wmoLabel(Number(om.current?.weather_code ?? 0)),
        },
        forecast,
        thresholdMm,
        cumulativeMm,
        thresholdReached: cumulativeMm >= thresholdMm,
      });
    }
  } catch {
    // Graceful offline response
  }

  return NextResponse.json({
    source: "offline",
    hasApiKey: Boolean(apiKey),
    location: `${city}, MP`,
    current: null,
    forecast: [],
    thresholdMm,
    cumulativeMm,
    thresholdReached: cumulativeMm >= thresholdMm,
  });
}
