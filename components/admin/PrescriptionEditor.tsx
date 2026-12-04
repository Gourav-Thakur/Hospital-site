"use client";

import { useEffect, useState } from "react";
import {
  ageFromDob, longDate, type Medicine, type RxLine, type EyeSelection,
  type EyeRx, type VisualAcuity, emptyRefraction, emptyFindings, emptyVisualAcuity,
  refractionHasData, findingsHasData, LENS_TYPES,
  CLINIC_NAME, CLINIC_SUBTITLE, DOCTOR_NAME, DOCTOR_QUALIFICATION, DOCTOR_REG_NO,
  CLINIC_ADDRESS_LINE1, CLINIC_ADDRESS_LINE2, CLINIC_PHONE, CLINIC_WEBSITE,
} from "@/lib/pms-types";

type P = {
  id: number;
  name: string;
  dob: string | null;
  sex: string | null;
  patientNo: string;
  phone: string;
  email: string | null;
  address: string | null;
  allergies: string | null;
};

const ACCENT = "#1d7098";
const BORDER = "#cbd5e1";
const HEAD_BG = "#f1f5f9";
const todayISO = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

function prescriptionFilename(patientName: string, now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);

  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  const datePart = `${get("day")}${get("month")}${get("year")}`;
  const timePart = `${get("hour")}${get("minute")}`;
  const safeName = patientName.trim().replace(/\s+/g, "_").replace(/[^a-zA-Z0-9_-]/g, "") || "Patient";
  return `${datePart}_${safeName}_${timePart}`;
}

async function readApiResponse(res: Response): Promise<unknown> {
  const body = await res.text();
  let data: unknown;

  if (body) {
    try {
      data = JSON.parse(body);
    } catch {
      throw new Error("The server returned an invalid response.");
    }
  } else if (!res.ok) {
    throw new Error(`Request failed (${res.status}).`);
  } else {
    throw new Error("The server returned an empty response.");
  }

  if (!res.ok) {
    const message =
      typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
        ? data.error
        : `Request failed (${res.status}).`;
    throw new Error(message);
  }

  return data;
}

function isMedicine(value: unknown): value is Medicine {
  return typeof value === "object" && value !== null
    && "id" in value && typeof value.id === "number"
    && "name" in value && typeof value.name === "string"
    && "active" in value && typeof value.active === "boolean";
}

export default function PrescriptionEditor({ patient, letterhead }: { patient: P; letterhead: string | null }) {
  const [notes, setNotes] = useState("");
  const [nextReview, setNextReview] = useState("");
  const [lines, setLines] = useState<RxLine[]>([]);
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<Medicine[]>([]);
  const [searchError, setSearchError] = useState("");

  const [showVisualAcuity, setShowVisualAcuity] = useState(false);
  const [showRefraction, setShowRefraction] = useState(false);
  const [refraction, setRefraction] = useState(emptyRefraction());
  const [showFindings, setShowFindings] = useState(false);
  const [findings, setFindings] = useState(emptyFindings());

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const today = todayISO();

  useEffect(() => {
    const q = search.trim();
    setSearchError("");
    if (!q) { setResults([]); return; }
    const controller = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch("/api/medicines?pageSize=8&q=" + encodeURIComponent(q), { signal: controller.signal });
        const data = await readApiResponse(res);
        if (typeof data !== "object" || data === null || !("medicines" in data)
          || !Array.isArray(data.medicines) || !data.medicines.every(isMedicine)) {
          throw new Error("The server returned an invalid medicine list.");
        }
        setResults(data.medicines);
      } catch (err) {
        if (controller.signal.aborted) return;
        setResults([]);
        setSearchError(err instanceof Error ? err.message : "Could not search medicines.");
      }
    }, 180);
    return () => {
      clearTimeout(t);
      controller.abort();
    };
  }, [search]);

  const addLine = (name: string) => {
    setLines((p) => [...p, { medicineName: name, dosage: "", duration: "", eye: "" }]);
    setSearch("");
    setResults([]);
  };

  const addNew = async () => {
    const name = search.trim();
    if (!name) return;
    setSearchError("");
    try {
      const res = await fetch("/api/medicines", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      await readApiResponse(res);
      addLine(name);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : "Could not add this medicine.");
    }
  };

  const updateLine = (i: number, patch: Partial<RxLine>) => {
    setLines((p) => p.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));
  };
  const removeLine = (i: number) => setLines((p) => p.filter((_, idx) => idx !== i));

  const setEye = (side: "right" | "left", field: keyof EyeRx, val: string) => {
    setRefraction((p) => ({ ...p, [side]: { ...p[side], [field]: val } }));
  };

  const setFinding = (row: "iop" | "slitLamp" | "fundus", side: "right" | "left", val: string) => {
    setFindings((p) => ({ ...p, [row]: { ...p[row], [side]: val } }));
  };

  const va: VisualAcuity = findings.visualAcuity ?? emptyVisualAcuity();
  const setVa = <K extends keyof VisualAcuity>(
    row: K,
    field: keyof VisualAcuity[K],
    val: string
  ) => {
    setFindings((p) => {
      const current = p.visualAcuity ?? emptyVisualAcuity();
      return {
        ...p,
        visualAcuity: {
          ...current,
          [row]: { ...current[row], [field]: val },
        },
      };
    });
  };

  async function saveAndPrint() {
    if (lines.length === 0 && !notes.trim() && !refractionHasData(refraction) && !findingsHasData(findings)) {
      setError("Add a medicine, note, diagnosis, or exam entry.");
      return;
    }
    setError("");
    setSaving(true);
    try {
      const res = await fetch("/api/prescriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patientId: patient.id,
          notes,
          nextReview,
          items: lines,
          refraction: refractionHasData(refraction) ? refraction : null,
          findings: findingsHasData(findings) ? findings : null,
        }),
      });
      const d = await res.json();
      if (!res.ok) { setError(d.error || "Failed to save."); return; }
      const prevTitle = document.title;
      document.title = prescriptionFilename(patient.name);
      const restoreTitle = () => {
        document.title = prevTitle;
        window.removeEventListener("afterprint", restoreTitle);
      };
      window.addEventListener("afterprint", restoreTitle);
      setTimeout(() => window.print(), 100);
    } finally {
      setSaving(false);
    }
  }

  const exactMatch = results.some((m) => m.name.toLowerCase() === search.trim().toLowerCase());
  const inp = "px-3 py-2 rounded-lg border border-app bg-surface outline-none focus:ring-2 focus:ring-medical-deepteal text-sm";

  // Print sheet cell styles
  const cell = { border: `1px solid ${BORDER}`, padding: "3.5px 6px", fontSize: "10.5px", lineHeight: 1.3 } as const;
  const headCell = { ...cell, background: HEAD_BG, color: "#1e293b", fontWeight: 700, textAlign: "center" } as const;
  const secTitle = { fontSize: "10px", fontWeight: 800, color: ACCENT, letterSpacing: "0.04em", textTransform: "uppercase", margin: "8px 0 3px" } as const;

  const displayLines: (RxLine | null)[] = lines.length >= 2
    ? lines
    : [...lines, ...Array(2 - lines.length).fill(null)];

  return (
    <div className="min-h-screen bg-app text-app">
      <style>{`
        @media print {
          @page { size: A4; margin: 10mm 12mm; }
          body * { visibility: hidden !important; }
          #rx-sheet, #rx-sheet * { visibility: visible !important; }
          #rx-sheet {
            position: absolute;
            left: 0;
            top: 0;
            width: 100%;
            min-height: 277mm !important;
            padding: 0 !important;
            box-shadow: none !important;
          }
          .no-print { display: none !important; }
        }
      `}</style>

      <div className="no-print sticky top-0 z-10 bg-surface/95 backdrop-blur border-b border-app">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
          <a href={`/admin/patients/${patient.id}`} className="text-sm font-semibold text-medical-deepteal hover:underline">← {patient.name}</a>
          <button onClick={saveAndPrint} disabled={saving} className="px-5 py-2.5 rounded-xl bg-medical-deepteal hover:bg-teal-800 disabled:opacity-60 text-white font-bold">
            {saving ? "Saving…" : "Save & Print"}
          </button>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 py-6 grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] gap-6 items-start">
        {/* ---------- Editor ---------- */}
        <div className="no-print space-y-4">
          <h1 className="text-2xl font-extrabold">New Prescription</h1>
          {patient.allergies && (
            <div className="rounded-xl border border-red-300 bg-red-50 dark:bg-red-950/40 p-3 text-sm font-bold text-red-700 dark:text-red-400">
              ⚠ Allergies: {patient.allergies}
            </div>
          )}

          {/* Ocular & Medical History / Chief Complaints */}
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wide text-muted mb-1">Ocular & Medical History</label>
              <textarea
                value={findings.history ?? ""}
                onChange={(e) => setFindings((p) => ({ ...p, history: e.target.value }))}
                rows={2}
                placeholder="DM, HTN, prior surgery, glasses…"
                className={`${inp} w-full`}
              />
            </div>
            <div>
              <label className="block text-xs font-bold uppercase tracking-wide text-muted mb-1">Chief Complaints</label>
              <textarea
                value={findings.complaints ?? ""}
                onChange={(e) => setFindings((p) => ({ ...p, complaints: e.target.value }))}
                rows={2}
                placeholder="Blurred vision, watering, pain…"
                className={`${inp} w-full`}
              />
            </div>
          </div>

          {/* Visual Acuity Assessment */}
          <Section title="Visual Acuity Assessment" on={showVisualAcuity} toggle={() => setShowVisualAcuity((v) => !v)}>
            <div className="overflow-x-auto">
              <table className="text-xs w-full">
                <thead>
                  <tr className="text-muted uppercase">
                    <th className="text-left font-bold py-1 pr-2">Parameter</th>
                    <th className="font-bold px-1 text-center" colSpan={2}>Right Eye (OD)</th>
                    <th className="font-bold px-1 text-center" colSpan={2}>Left Eye (OS)</th>
                  </tr>
                  <tr className="text-muted text-[11px]">
                    <th />
                    <th className="px-1 font-semibold">Dist</th>
                    <th className="px-1 font-semibold">Near</th>
                    <th className="px-1 font-semibold">Dist</th>
                    <th className="px-1 font-semibold">Near</th>
                  </tr>
                </thead>
                <tbody className="space-y-1">
                  <tr>
                    <td className="py-1 pr-2 font-semibold whitespace-nowrap">Unaided (UCVA)</td>
                    <td className="px-0.5"><input value={va.ucva.rightDist} onChange={(e) => setVa("ucva", "rightDist", e.target.value)} placeholder="6/6" className={`${inp} w-full px-2 py-1 text-xs`} /></td>
                    <td className="px-0.5"><input value={va.ucva.rightNear} onChange={(e) => setVa("ucva", "rightNear", e.target.value)} placeholder="N6" className={`${inp} w-full px-2 py-1 text-xs`} /></td>
                    <td className="px-0.5"><input value={va.ucva.leftDist} onChange={(e) => setVa("ucva", "leftDist", e.target.value)} placeholder="6/6" className={`${inp} w-full px-2 py-1 text-xs`} /></td>
                    <td className="px-0.5"><input value={va.ucva.leftNear} onChange={(e) => setVa("ucva", "leftNear", e.target.value)} placeholder="N6" className={`${inp} w-full px-2 py-1 text-xs`} /></td>
                  </tr>
                  <tr>
                    <td className="py-1 pr-2 font-semibold whitespace-nowrap">Pinhole (PH)</td>
                    <td className="px-0.5"><input value={va.ph.rightDist} onChange={(e) => setVa("ph", "rightDist", e.target.value)} placeholder="6/6" className={`${inp} w-full px-2 py-1 text-xs`} /></td>
                    <td className="px-0.5 text-center text-muted">—</td>
                    <td className="px-0.5"><input value={va.ph.leftDist} onChange={(e) => setVa("ph", "leftDist", e.target.value)} placeholder="6/6" className={`${inp} w-full px-2 py-1 text-xs`} /></td>
                    <td className="px-0.5 text-center text-muted">—</td>
                  </tr>
                  <tr>
                    <td className="py-1 pr-2 font-semibold whitespace-nowrap">Best Corrected (BCVA)</td>
                    <td className="px-0.5"><input value={va.bcva.rightDist} onChange={(e) => setVa("bcva", "rightDist", e.target.value)} placeholder="6/6" className={`${inp} w-full px-2 py-1 text-xs`} /></td>
                    <td className="px-0.5"><input value={va.bcva.rightNear} onChange={(e) => setVa("bcva", "rightNear", e.target.value)} placeholder="N6" className={`${inp} w-full px-2 py-1 text-xs`} /></td>
                    <td className="px-0.5"><input value={va.bcva.leftDist} onChange={(e) => setVa("bcva", "leftDist", e.target.value)} placeholder="6/6" className={`${inp} w-full px-2 py-1 text-xs`} /></td>
                    <td className="px-0.5"><input value={va.bcva.leftNear} onChange={(e) => setVa("bcva", "leftNear", e.target.value)} placeholder="N6" className={`${inp} w-full px-2 py-1 text-xs`} /></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Section>

          {/* Refraction / Acceptance */}
          <Section title="Refraction / Acceptance" on={showRefraction} toggle={() => setShowRefraction((v) => !v)}>
            <div className="overflow-x-auto">
              <table className="text-sm w-full">
                <thead>
                  <tr className="text-muted text-xs uppercase">
                    <th className="text-left font-bold py-1">Eye</th>
                    {["Sph (DS)", "Cyl (DC)", "Axis", "V/A", "Add"].map((h) => (
                      <th key={h} className="font-bold px-1">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(["right", "left"] as const).map((side) => (
                    <tr key={side}>
                      <td className="py-1 pr-2 font-semibold whitespace-nowrap">{side === "right" ? "OD (Right)" : "OS (Left)"}</td>
                      {(["sph", "cyl", "axis", "va", "add"] as const).map((f) => (
                        <td key={f} className="px-0.5">
                          <input value={refraction[side][f]} onChange={(e) => setEye(side, f, e.target.value)} className={`${inp} w-full px-2 py-1.5`} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="grid sm:grid-cols-2 gap-2 mt-3">
              <input value={refraction.ipd} onChange={(e) => setRefraction((p) => ({ ...p, ipd: e.target.value }))} placeholder="IPD (mm)" className={inp} />
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs font-bold uppercase text-muted mr-1">Lens:</span>
                {LENS_TYPES.map((lt) => {
                  const active = refraction.lensType === lt;
                  return (
                    <button
                      key={lt}
                      type="button"
                      onClick={() => setRefraction((p) => ({ ...p, lensType: active ? "" : lt }))}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                        active ? "bg-medical-deepteal text-white border-medical-deepteal" : "border-app bg-surface text-muted hover:text-app"
                      }`}
                    >
                      {lt}
                    </button>
                  );
                })}
              </div>
            </div>
            <input
              value={refraction.remarks}
              onChange={(e) => setRefraction((p) => ({ ...p, remarks: e.target.value }))}
              placeholder="Remarks (e.g. constant wear, anti-glare)"
              className={`${inp} w-full mt-2`}
            />
          </Section>

          {/* Clinical Examination & Evaluation */}
          <Section title="Clinical Examination & Evaluation" on={showFindings} toggle={() => setShowFindings((v) => !v)}>
            <div className="space-y-2.5">
              {([
                ["iop", "Intraocular Pressure (IOP) — mmHg"],
                ["slitLamp", "Slit Lamp / Anterior Segment"],
                ["fundus", "Fundus / Posterior Segment"],
              ] as const).map(([key, label]) => (
                <div key={key} className="grid grid-cols-2 gap-2 items-center">
                  <div className="col-span-2 text-xs font-bold uppercase text-muted">{label}</div>
                  <input value={findings[key].right} onChange={(e) => setFinding(key, "right", e.target.value)} placeholder="Right Eye (OD)" className={inp} />
                  <input value={findings[key].left} onChange={(e) => setFinding(key, "left", e.target.value)} placeholder="Left Eye (OS)" className={inp} />
                </div>
              ))}
            </div>
          </Section>

          {/* Diagnosis */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wide text-muted mb-1">Diagnosis</label>
            <textarea
              value={findings.diagnosis ?? ""}
              onChange={(e) => setFindings((p) => ({ ...p, diagnosis: e.target.value }))}
              rows={2}
              placeholder="Primary & secondary diagnosis…"
              className={`${inp} w-full`}
            />
          </div>

          {/* Medicines */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wide text-muted mb-1.5">℞ Medication & Treatment Plan</label>
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Type a medicine name…" className={`${inp} w-full px-4 py-2.5`} />
            {search.trim() && (
              <div className="mt-1 border border-app rounded-xl overflow-hidden divide-y divide-[color:var(--border)]">
                {results.map((m) => (
                  <button key={m.id} onClick={() => addLine(m.name)} className="w-full text-left px-4 py-2.5 hover:bg-app font-medium">{m.name}</button>
                ))}
                {!exactMatch && (
                  <button onClick={addNew} className="w-full text-left px-4 py-2.5 hover:bg-app text-medical-deepteal font-semibold">
                    ➕ Add “{search.trim()}” to the list
                  </button>
                )}
              </div>
            )}
            {searchError && <p className="mt-2 text-sm text-red-600">{searchError}</p>}
          </div>

          <div className="space-y-2">
            {lines.length === 0 ? (
              <p className="text-muted text-sm">No medicines added yet.</p>
            ) : (
              lines.map((l, i) => (
                <div key={i} className="bg-surface border border-app rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sm">#{i + 1} · {l.medicineName}</span>
                    <button onClick={() => removeLine(i)} aria-label="Remove" className="text-muted hover:text-red-600 px-2 text-lg leading-none">×</button>
                  </div>
                  <div className="grid sm:grid-cols-[1fr_110px_auto] gap-2 items-center">
                    <input
                      value={l.dosage}
                      onChange={(e) => updateLine(i, { dosage: e.target.value })}
                      placeholder="Dosage & Frequency (e.g. 1 drop QID)"
                      className={`${inp} px-2.5 py-1.5`}
                    />
                    <input
                      value={l.duration}
                      onChange={(e) => updateLine(i, { duration: e.target.value })}
                      placeholder="Duration"
                      className={`${inp} px-2.5 py-1.5`}
                    />
                    <div className="flex items-center gap-1">
                      {(["OD", "OS", "OU"] as const).map((eyeOpt) => {
                        const active = l.eye === eyeOpt;
                        return (
                          <button
                            key={eyeOpt}
                            type="button"
                            onClick={() => updateLine(i, { eye: (active ? "" : eyeOpt) as EyeSelection })}
                            className={`px-2 py-1 rounded-md text-xs font-bold border ${
                              active ? "bg-medical-deepteal text-white border-medical-deepteal" : "border-app text-muted hover:text-app"
                            }`}
                          >
                            {eyeOpt}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wide text-muted mb-1.5">Advice & Instructions</label>
              <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} className={`${inp} w-full`} />
            </div>
            <div>
              <label className="block text-xs font-bold uppercase tracking-wide text-muted mb-1.5">Next Review Visit</label>
              <textarea value={nextReview} onChange={(e) => setNextReview(e.target.value)} rows={3} placeholder="e.g. after 2 weeks / 2026-12-20" className={`${inp} w-full`} />
            </div>
          </div>

          {error && <p className="text-sm text-red-600">{error}</p>}
        </div>

        {/* ---------- A4 preview ---------- */}
        <div>
          <p className="no-print text-xs font-bold uppercase tracking-wide text-muted mb-2">Preview</p>
          <div
            id="rx-sheet"
            className="bg-white text-[#0f172a] shadow-lg mx-auto"
            style={{
              width: "100%",
              maxWidth: "210mm",
              minHeight: "297mm",
              padding: "10mm 12mm",
              boxSizing: "border-box",
              fontFamily: "'Helvetica Neue', Arial, sans-serif",
              display: "flex",
              flexDirection: "column",
            }}
          >
            {/* Header */}
            {letterhead ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={letterhead}
                alt="Letterhead"
                style={{ width: "100%", height: "auto", maxHeight: "55mm", objectFit: "contain", display: "block", marginBottom: "8px" }}
              />
            ) : (
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  borderBottom: `2px solid ${ACCENT}`,
                  paddingBottom: "7px",
                  marginBottom: "8px",
                }}
              >
                <div>
                  <div style={{ fontSize: "20px", fontWeight: 800, color: ACCENT, letterSpacing: "0.02em", lineHeight: 1.1 }}>
                    {CLINIC_NAME}
                  </div>
                  <div style={{ fontSize: "10.5px", color: "#475569", marginTop: "2px" }}>
                    {CLINIC_SUBTITLE}
                  </div>
                  <div style={{ fontSize: "12.5px", fontWeight: 700, color: "#0f172a", marginTop: "4px" }}>
                    {DOCTOR_NAME}, {DOCTOR_QUALIFICATION}
                  </div>
                  <div style={{ fontSize: "10.5px", color: "#475569" }}>
                    Reg. No: {DOCTOR_REG_NO}
                  </div>
                </div>
                <div style={{ textAlign: "right", fontSize: "10.5px", color: "#334155", lineHeight: 1.45 }}>
                  <div>{CLINIC_ADDRESS_LINE1}</div>
                  <div>{CLINIC_ADDRESS_LINE2}</div>
                  <div>Phone: {CLINIC_PHONE}</div>
                  <div>Website: {CLINIC_WEBSITE}</div>
                </div>
              </div>
            )}

            {/* Patient bar */}
            <div
              style={{
                border: `1px solid ${BORDER}`,
                background: "#f8fafc",
                borderRadius: "4px",
                padding: "6px 10px",
                fontSize: "11px",
                marginBottom: "7px",
                display: "flex",
                flexDirection: "column",
                gap: "4px",
              }}
            >
              <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1.1fr", gap: "10px" }}>
                <div style={{ display: "flex", gap: "4px" }}>
                  <span style={{ fontWeight: 600, color: "#334155", whiteSpace: "nowrap" }}>Patient Name:</span>
                  <span style={{ flex: 1, borderBottom: "1px dotted #94a3b8", fontWeight: 600 }}>{patient.name}</span>
                </div>
                <div style={{ display: "flex", gap: "4px" }}>
                  <span style={{ fontWeight: 600, color: "#334155", whiteSpace: "nowrap" }}>Age / Sex:</span>
                  <span style={{ flex: 1, borderBottom: "1px dotted #94a3b8" }}>
                    {ageFromDob(patient.dob) || "—"}{patient.sex ? ` / ${patient.sex[0].toUpperCase()}` : ""}
                  </span>
                </div>
                <div style={{ display: "flex", gap: "4px" }}>
                  <span style={{ fontWeight: 600, color: "#334155", whiteSpace: "nowrap" }}>Date:</span>
                  <span style={{ flex: 1, borderBottom: "1px dotted #94a3b8" }}>{longDate(today)}</span>
                </div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1.7fr", gap: "10px" }}>
                <div style={{ display: "flex", gap: "4px" }}>
                  <span style={{ fontWeight: 600, color: "#334155", whiteSpace: "nowrap" }}>Contact:</span>
                  <span style={{ flex: 1, borderBottom: "1px dotted #94a3b8" }}>{patient.phone}</span>
                </div>
                <div style={{ display: "flex", gap: "4px" }}>
                  <span style={{ fontWeight: 600, color: "#334155", whiteSpace: "nowrap" }}>Address:</span>
                  <span style={{ flex: 1, borderBottom: "1px dotted #94a3b8", overflowWrap: "anywhere" }}>{patient.address || ""}</span>
                </div>
              </div>
            </div>

            {patient.allergies && (
              <div style={{ color: "#b91c1c", fontWeight: 700, fontSize: "10.5px", marginBottom: "6px" }}>
                Allergies: {patient.allergies}
              </div>
            )}

            {/* Ocular & Medical History | Chief Complaints */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px", marginBottom: "4px" }}>
              <div style={{ border: `1px solid ${BORDER}`, borderRadius: "4px", padding: "5px 8px", minHeight: "40px" }}>
                <div style={{ fontSize: "9.5px", fontWeight: 800, color: ACCENT, textTransform: "uppercase", marginBottom: "3px" }}>
                  Ocular & Medical History
                </div>
                <div style={{ fontSize: "10.5px", whiteSpace: "pre-wrap", color: "#0f172a" }}>
                  {findings.history?.trim() || ""}
                </div>
              </div>
              <div style={{ border: `1px solid ${BORDER}`, borderRadius: "4px", padding: "5px 8px", minHeight: "40px" }}>
                <div style={{ fontSize: "9.5px", fontWeight: 800, color: ACCENT, textTransform: "uppercase", marginBottom: "3px" }}>
                  Chief Complaints
                </div>
                <div style={{ fontSize: "10.5px", whiteSpace: "pre-wrap", color: "#0f172a" }}>
                  {findings.complaints?.trim() || ""}
                </div>
              </div>
            </div>

            {/* Visual Acuity Assessment */}
            <div style={secTitle}>Visual Acuity Assessment</div>
            <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed" }}>
              <thead>
                <tr>
                  <th rowSpan={2} style={{ ...headCell, width: "26%" }}>Testing Parameter</th>
                  <th colSpan={2} style={headCell}>Right Eye (OD / RE)</th>
                  <th colSpan={2} style={headCell}>Left Eye (OS / LE)</th>
                </tr>
                <tr>
                  <th style={headCell}>Distance</th>
                  <th style={headCell}>Near</th>
                  <th style={headCell}>Distance</th>
                  <th style={headCell}>Near</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style={{ ...cell, fontWeight: 600 }}>Unaided (UCVA)</td>
                  <td style={{ ...cell, textAlign: "center" }}>{va.ucva.rightDist}</td>
                  <td style={{ ...cell, textAlign: "center" }}>{va.ucva.rightNear}</td>
                  <td style={{ ...cell, textAlign: "center" }}>{va.ucva.leftDist}</td>
                  <td style={{ ...cell, textAlign: "center" }}>{va.ucva.leftNear}</td>
                </tr>
                <tr>
                  <td style={{ ...cell, fontWeight: 600 }}>Pinhole (PH)</td>
                  <td style={{ ...cell, textAlign: "center" }}>{va.ph.rightDist}</td>
                  <td style={{ ...cell, textAlign: "center", color: "#64748b" }}>—</td>
                  <td style={{ ...cell, textAlign: "center" }}>{va.ph.leftDist}</td>
                  <td style={{ ...cell, textAlign: "center", color: "#64748b" }}>—</td>
                </tr>
                <tr>
                  <td style={{ ...cell, fontWeight: 600 }}>Best Corrected (BCVA)</td>
                  <td style={{ ...cell, textAlign: "center" }}>{va.bcva.rightDist}</td>
                  <td style={{ ...cell, textAlign: "center" }}>{va.bcva.rightNear}</td>
                  <td style={{ ...cell, textAlign: "center" }}>{va.bcva.leftDist}</td>
                  <td style={{ ...cell, textAlign: "center" }}>{va.bcva.leftNear}</td>
                </tr>
              </tbody>
            </table>

            {/* Refraction / Acceptance */}
            <div style={secTitle}>Refraction / Acceptance</div>
            <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed" }}>
              <thead>
                <tr>
                  <th style={{ ...headCell, width: "18%" }}>Eye</th>
                  <th style={headCell}>Sph (DS)</th>
                  <th style={headCell}>Cyl (DC)</th>
                  <th style={headCell}>Axis (deg)</th>
                  <th style={headCell}>V/A (Snellen)</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style={{ ...cell, fontWeight: 600, textAlign: "center" }}>OD (Right)</td>
                  <td style={{ ...cell, textAlign: "center" }}>{refraction.right.sph}</td>
                  <td style={{ ...cell, textAlign: "center" }}>{refraction.right.cyl}</td>
                  <td style={{ ...cell, textAlign: "center" }}>{refraction.right.axis}</td>
                  <td style={{ ...cell, textAlign: "center" }}>{refraction.right.va}</td>
                </tr>
                <tr>
                  <td style={{ ...cell, fontWeight: 600, textAlign: "center" }}>OS (Left)</td>
                  <td style={{ ...cell, textAlign: "center" }}>{refraction.left.sph}</td>
                  <td style={{ ...cell, textAlign: "center" }}>{refraction.left.cyl}</td>
                  <td style={{ ...cell, textAlign: "center" }}>{refraction.left.axis}</td>
                  <td style={{ ...cell, textAlign: "center" }}>{refraction.left.va}</td>
                </tr>
                <tr>
                  <td style={{ ...cell, fontWeight: 600, textAlign: "center" }}>Add (Near)</td>
                  <td colSpan={2} style={{ ...cell, textAlign: "center" }}>
                    <span style={{ color: "#475569" }}>OD:</span> {refraction.right.add}
                  </td>
                  <td colSpan={2} style={{ ...cell, textAlign: "center" }}>
                    <span style={{ color: "#475569" }}>OS:</span> {refraction.left.add}
                  </td>
                </tr>
              </tbody>
            </table>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", fontSize: "10px", color: "#334155", marginTop: "4px" }}>
              <span>
                <b>IPD:</b>{" "}
                <span style={{ display: "inline-block", minWidth: "36px", borderBottom: "1px solid #94a3b8", textAlign: "center" }}>
                  {refraction.ipd}
                </span>{" "}
                mm
              </span>
              <span>
                <b>Lens Type:</b>{" "}
                {LENS_TYPES.map((lt, idx) => (
                  <span key={lt}>
                    {idx > 0 ? " / " : ""}
                    <span style={refraction.lensType === lt ? { fontWeight: 800, color: ACCENT, textDecoration: "underline" } : undefined}>
                      {lt}
                    </span>
                  </span>
                ))}
              </span>
              <span style={{ flex: 1, display: "flex", gap: "4px" }}>
                <b>Remarks:</b>
                <span style={{ flex: 1, borderBottom: "1px solid #94a3b8" }}>{refraction.remarks}</span>
              </span>
            </div>

            {/* Clinical Examination & Evaluation */}
            <div style={secTitle}>Clinical Examination & Evaluation</div>
            <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed" }}>
              <thead>
                <tr>
                  <th style={{ ...headCell, width: "32%" }}>Examination Parameter</th>
                  <th style={headCell}>Right Eye (OD)</th>
                  <th style={headCell}>Left Eye (OS)</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style={{ ...cell, fontWeight: 600 }}>Intraocular Pressure (IOP)</td>
                  <td style={{ ...cell, textAlign: "center" }}>
                    {findings.iop.right ? `${findings.iop.right} mmHg` : "mmHg"}
                  </td>
                  <td style={{ ...cell, textAlign: "center" }}>
                    {findings.iop.left ? `${findings.iop.left} mmHg` : "mmHg"}
                  </td>
                </tr>
                <tr>
                  <td style={{ ...cell, fontWeight: 600 }}>Slit Lamp / Anterior Segment</td>
                  <td style={cell}>{findings.slitLamp.right}</td>
                  <td style={cell}>{findings.slitLamp.left}</td>
                </tr>
                <tr>
                  <td style={{ ...cell, fontWeight: 600 }}>Fundus / Posterior Segment</td>
                  <td style={cell}>{findings.fundus.right}</td>
                  <td style={cell}>{findings.fundus.left}</td>
                </tr>
              </tbody>
            </table>

            {/* Diagnosis */}
            <div style={{ border: `1px solid ${BORDER}`, borderRadius: "4px", padding: "5px 8px", minHeight: "34px", marginTop: "7px" }}>
              <div style={{ fontSize: "9.5px", fontWeight: 800, color: ACCENT, textTransform: "uppercase", marginBottom: "2px" }}>
                Diagnosis
              </div>
              <div style={{ fontSize: "10.5px", whiteSpace: "pre-wrap" }}>{findings.diagnosis?.trim() || ""}</div>
            </div>

            {/* Rx Medication & Treatment Plan */}
            <div style={{ display: "flex", alignItems: "center", gap: "5px", margin: "9px 0 3px" }}>
              <span style={{ fontSize: "16px", fontWeight: 800, color: ACCENT, fontFamily: "serif", lineHeight: 1 }}>℞</span>
              <span style={{ fontSize: "10px", fontWeight: 800, color: "#334155", letterSpacing: "0.04em", textTransform: "uppercase" }}>
                Medication & Treatment Plan
              </span>
            </div>
            <table style={{ width: "100%", borderCollapse: "collapse", marginBottom: "8px" }}>
              <thead>
                <tr style={{ borderBottom: `1.5px solid ${ACCENT}` }}>
                  <th style={{ textAlign: "left", padding: "3px 4px", fontSize: "10px", color: "#334155", width: "24px" }}>#</th>
                  <th style={{ textAlign: "left", padding: "3px 4px", fontSize: "10px", color: "#334155", width: "42%" }}>Medication Name & Strength</th>
                  <th style={{ textAlign: "left", padding: "3px 4px", fontSize: "10px", color: "#334155", width: "28%" }}>Dosage & Frequency</th>
                  <th style={{ textAlign: "left", padding: "3px 4px", fontSize: "10px", color: "#334155", width: "15%" }}>Duration</th>
                  <th style={{ textAlign: "left", padding: "3px 4px", fontSize: "10px", color: "#334155" }}>Eye</th>
                </tr>
              </thead>
              <tbody>
                {displayLines.map((line, i) => (
                  <tr key={i} style={{ borderBottom: "1px solid #e2e8f0" }}>
                    <td style={{ padding: "7px 4px", fontSize: "12px", fontWeight: 600, color: "#94a3b8" }}>{i + 1}</td>
                    <td style={{ padding: "7px 4px", fontSize: "11px", fontWeight: 700 }}>{line?.medicineName ?? ""}</td>
                    <td style={{ padding: "7px 4px", fontSize: "10.5px" }}>{line?.dosage ?? ""}</td>
                    <td style={{ padding: "7px 4px", fontSize: "10.5px" }}>{line?.duration ?? ""}</td>
                    <td style={{ padding: "7px 4px", fontSize: "10.5px", fontWeight: line?.eye ? 700 : 400, color: line?.eye ? "#0f172a" : "#64748b" }}>
                      {line?.eye || "OD / OS / OU"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Advice & Instructions | Next Review Visit */}
            <div style={{ display: "grid", gridTemplateColumns: "1.8fr 1fr", gap: "8px", marginTop: "4px" }}>
              <div style={{ border: `1px solid ${BORDER}`, borderRadius: "4px", padding: "5px 8px", minHeight: "38px" }}>
                <div style={{ fontSize: "9.5px", fontWeight: 800, color: ACCENT, textTransform: "uppercase", marginBottom: "3px" }}>
                  Advice & Instructions
                </div>
                <div style={{ fontSize: "10.5px", whiteSpace: "pre-wrap" }}>{notes.trim()}</div>
              </div>
              <div style={{ border: `1px solid ${BORDER}`, borderRadius: "4px", padding: "5px 8px", minHeight: "38px" }}>
                <div style={{ fontSize: "9.5px", fontWeight: 800, color: ACCENT, textTransform: "uppercase", marginBottom: "3px" }}>
                  Next Review Visit
                </div>
                <div style={{ fontSize: "10.5px", whiteSpace: "pre-wrap" }}>{nextReview.trim()}</div>
              </div>
            </div>

            {/* Footer */}
            <div style={{ marginTop: "auto", paddingTop: "12px" }}>
              <div style={{ borderTop: `1px solid ${BORDER}`, paddingTop: "8px", display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
                <div style={{ fontSize: "9.5px", color: "#64748b", lineHeight: 1.45 }}>
                  <div>* Please bring this prescription on your next visit.</div>
                  <div>* In case of sudden vision drop, pain, or redness, contact immediately.</div>
                </div>
                <div style={{ textAlign: "center", minWidth: "180px" }}>
                  <div style={{ height: "24px" }} />
                  <div style={{ borderTop: "1px solid #334155", paddingTop: "3px", fontSize: "10px", fontWeight: 700, color: "#1e293b" }}>
                    Ophthalmologist Signature & Stamp
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Section({ title, on, toggle, children }: { title: string; on: boolean; toggle: () => void; children: React.ReactNode }) {
  return (
    <div className="border border-app rounded-xl">
      <button type="button" onClick={toggle} className="w-full flex items-center justify-between px-4 py-3 font-semibold text-sm">
        <span>{title}</span>
        <span className={`text-xs px-2 py-1 rounded-lg ${on ? "bg-medical-deepteal text-white" : "bg-app text-muted"}`}>{on ? "On" : "Add"}</span>
      </button>
      {on && <div className="px-4 pb-4">{children}</div>}
    </div>
  );
}
