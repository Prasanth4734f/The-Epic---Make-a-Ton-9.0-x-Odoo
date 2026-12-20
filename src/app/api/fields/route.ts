import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, logAudit } from "@/lib/db";
import { requireRole } from "@/lib/auth";

export async function GET(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER", "FARMER", "OPERATOR"]);
  if (auth instanceof NextResponse) return auth;

  const { searchParams } = new URL(req.url);
  const farmerIdParam = searchParams.get("farmer_id");
  const db = getDb();

  let sql = `
    SELECT fl.*, f.name as farmer_name, f.farmer_code, v.name as village_name,
           v.bigha_to_acre_factor, c.name as crop_name, c.name_hi as crop_name_hi
    FROM fields fl
    JOIN farmers f ON f.id = fl.farmer_id
    JOIN villages v ON v.id = fl.village_id
    LEFT JOIN crops c ON c.id = fl.crop_id
  `;
  const params: (string | number)[] = [];

  if (auth.role === "FARMER" && auth.farmerId) {
    sql += " WHERE fl.farmer_id = ?";
    params.push(auth.farmerId);
  } else if (farmerIdParam) {
    sql += " WHERE fl.farmer_id = ?";
    params.push(Number(farmerIdParam));
  }

  sql += " ORDER BY fl.created_at DESC";
  const fields = db.prepare(sql).all(...params);
  return NextResponse.json({ fields });
}

const createFieldSchema = z.object({
  farmer_id: z.coerce.number().int().positive().optional(),
  field_name: z.string().min(2),
  village_id: z.coerce.number().int().positive(),
  crop_id: z.coerce.number().int().positive().optional().nullable(),
  area_value: z.coerce.number().positive(),
  input_unit: z.enum(["ACRE", "BIGHA"]).default("ACRE"),
  custom_bigha_factor: z.coerce.number().positive().optional(),
  survey_number: z.string().optional(),
  soil_type: z.string().optional(),
  location_notes: z.string().optional(),
  gps_lat: z.coerce.number().optional().nullable(),
  gps_lng: z.coerce.number().optional().nullable(),
});

export async function POST(req: Request) {
  const auth = await requireRole(["OWNER", "MANAGER", "FARMER"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const parsed = createFieldSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid field data" }, { status: 400 });
    }
    const d = parsed.data;
    const farmerId = auth.role === "FARMER" ? auth.farmerId : d.farmer_id;
    if (!farmerId) {
      return NextResponse.json({ error: "Farmer is required" }, { status: 400 });
    }

    const db = getDb();
    const village = db.prepare("SELECT id, bigha_to_acre_factor FROM villages WHERE id = ?").get(d.village_id) as {
      id: number;
      bigha_to_acre_factor: number;
    } | undefined;
    if (!village) {
      return NextResponse.json({ error: "Invalid village selected" }, { status: 400 });
    }

    const factorUsed = d.input_unit === "BIGHA"
      ? (d.custom_bigha_factor && d.custom_bigha_factor > 0 ? d.custom_bigha_factor : village.bigha_to_acre_factor)
      : 1;
    const areaAcres = Number((d.area_value * factorUsed).toFixed(3));

    const res = db.prepare(`
      INSERT INTO fields (
        farmer_id, field_name, village_id, crop_id, area_acres, input_unit,
        original_input_value, bigha_factor_used, survey_number, soil_type,
        location_notes, gps_lat, gps_lng
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      farmerId,
      d.field_name.trim(),
      d.village_id,
      d.crop_id || null,
      areaAcres,
      d.input_unit,
      d.area_value,
      factorUsed,
      d.survey_number || null,
      d.soil_type || "Black Cotton",
      d.location_notes || null,
      d.gps_lat ?? null,
      d.gps_lng ?? null
    );

    const fieldId = Number(res.lastInsertRowid);
    logAudit(db, auth.userId, "CREATE_FIELD", "fields", fieldId, { areaAcres, input_unit: d.input_unit, original: d.area_value, factorUsed });

    const field = db.prepare(`
      SELECT fl.*, v.name as village_name, c.name as crop_name
      FROM fields fl
      JOIN villages v ON v.id = fl.village_id
      LEFT JOIN crops c ON c.id = fl.crop_id
      WHERE fl.id = ?
    `).get(fieldId);

    return NextResponse.json({ field }, { status: 201 });
  } catch (err) {
    console.error("Create field error:", err);
    return NextResponse.json({ error: "Failed to save field" }, { status: 500 });
  }
}
