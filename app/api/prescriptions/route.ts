import { NextRequest, NextResponse } from "next/server";
import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { prescription, prescriptionItem, patient } from "@/db/schema";
import { getAdmin } from "@/lib/require-admin";
import { serializeRxItemNote } from "@/lib/pms-types";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  if (!(await getAdmin())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const sp = req.nextUrl.searchParams;
  const patientId = Number(sp.get("patientId"));
  if (!Number.isInteger(patientId) || patientId <= 0)
    return NextResponse.json({ error: "patientId required." }, { status: 400 });

  const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
  const page = clamp(Number(sp.get("page")) || 1, 1, 100000);
  const pageSize = clamp(Number(sp.get("pageSize")) || 10, 1, 100);
  const where = eq(prescription.patientId, patientId);

  const [rows, [{ total }]] = await Promise.all([
    db.select({
      id: prescription.id,
      createdAt: prescription.createdAt,
      notes: prescription.notes,
      nextReview: prescription.nextReview,
    })
      .from(prescription)
      .where(where)
      .orderBy(desc(prescription.createdAt), desc(prescription.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ total: sql<number>`count(*)::int` }).from(prescription).where(where),
  ]);

  return NextResponse.json({ prescriptions: rows, total, page, pageSize });
}

export async function POST(req: NextRequest) {
  if (!(await getAdmin())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid request." }, { status: 400 }); }

  const str = (v: unknown) => (v == null ? "" : String(v).trim());
  const eye = (o: unknown) => {
    const e = (o ?? {}) as Record<string, unknown>;
    return { sph: str(e.sph), cyl: str(e.cyl), axis: str(e.axis), va: str(e.va), add: str(e.add) };
  };
  const hasEye = (e: { sph: string; cyl: string; axis: string; va: string; add: string }) => e.sph || e.cyl || e.axis || e.va || e.add;

  const patientId = Number(body.patientId);
  const notes = body.notes ? String(body.notes).trim() : null;
  const nextReview = body.nextReview ? String(body.nextReview).trim() : null;

  // Refraction (eye power) — store only if something was entered.
  let refraction: unknown = null;
  if (body.refraction) {
    const r = body.refraction as Record<string, unknown>;
    const right = eye(r.right), left = eye(r.left), ipd = str(r.ipd), lensType = str(r.lensType), remarks = str(r.remarks);
    if (hasEye(right) || hasEye(left) || ipd || lensType || remarks) {
      refraction = { right, left, ipd, lensType, remarks };
    }
  }
  // Clinical findings — store only if something was entered.
  let findings: unknown = null;
  if (body.findings) {
    const f = body.findings as Record<string, unknown>;
    const pair = (o: unknown) => { const p = (o ?? {}) as Record<string, unknown>; return { right: str(p.right), left: str(p.left) }; };
    const iop = pair(f.iop), slitLamp = pair(f.slitLamp), fundus = pair(f.fundus);
    const history = str(f.history), complaints = str(f.complaints), diagnosis = str(f.diagnosis);

    let visualAcuity: unknown = undefined;
    if (f.visualAcuity && typeof f.visualAcuity === "object") {
      const va = f.visualAcuity as Record<string, unknown>;
      const vaPair = (o: unknown) => {
        const p = (o ?? {}) as Record<string, unknown>;
        return { rightDist: str(p.rightDist), rightNear: str(p.rightNear), leftDist: str(p.leftDist), leftNear: str(p.leftNear) };
      };
      const ucva = vaPair(va.ucva);
      const phRaw = (va.ph ?? {}) as Record<string, unknown>;
      const ph = { rightDist: str(phRaw.rightDist), leftDist: str(phRaw.leftDist) };
      const bcva = vaPair(va.bcva);
      if (
        ucva.rightDist || ucva.rightNear || ucva.leftDist || ucva.leftNear ||
        ph.rightDist || ph.leftDist ||
        bcva.rightDist || bcva.rightNear || bcva.leftDist || bcva.leftNear
      ) {
        visualAcuity = { ucva, ph, bcva };
      }
    }

    if (
      iop.right || iop.left || slitLamp.right || slitLamp.left || fundus.right || fundus.left ||
      history || complaints || diagnosis || visualAcuity
    ) {
      findings = {
        iop,
        slitLamp,
        fundus,
        ...(history ? { history } : {}),
        ...(complaints ? { complaints } : {}),
        ...(diagnosis ? { diagnosis } : {}),
        ...(visualAcuity ? { visualAcuity } : {}),
      };
    }
  }

  const rawItems = Array.isArray(body.items) ? body.items : [];
  const items = rawItems
    .map((it) => {
      const row = (it ?? {}) as Record<string, unknown>;
      return {
        medicineName: str(row.medicineName),
        note: serializeRxItemNote({
          dosage: str(row.dosage),
          duration: str(row.duration),
          eye: str(row.eye),
          note: str(row.note),
        }),
      };
    })
    .filter((it) => it.medicineName);

  if (!Number.isInteger(patientId) || patientId <= 0) return NextResponse.json({ error: "Invalid patient." }, { status: 400 });
  if (items.length === 0 && !notes && !refraction && !findings)
    return NextResponse.json({ error: "Add a medicine, note, or exam entry." }, { status: 400 });

  const [p] = await db.select({ id: patient.id }).from(patient).where(eq(patient.id, patientId)).limit(1);
  if (!p) return NextResponse.json({ error: "Patient not found." }, { status: 404 });

  const [created] = await db.insert(prescription).values({ patientId, notes, nextReview, refraction, findings, createdBy: "admin" }).returning();
  if (items.length) {
    await db.insert(prescriptionItem).values(items.map((it, i) => ({
      prescriptionId: created.id, medicineName: it.medicineName, note: it.note || null, sortOrder: i,
    })));
  }
  return NextResponse.json({ id: created.id }, { status: 201 });
}
