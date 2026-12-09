import { Router } from "express";
import { z } from "zod";
import { parse as parseCsv } from "csv-parse/sync";
import multer from "multer";
import * as XLSX from "xlsx";
import pdfParse from "pdf-parse";
import mammoth from "mammoth";
import { prisma } from "../lib/prisma";

const r = Router();
const schema = z.object({
  registerNo: z.string().trim().min(1).max(40),
  name: z.string().trim().min(2).max(100),
  department: z.string().trim().min(2).max(80),
  year: z.coerce.number().int().min(1).max(8),
});
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = /\.(csv|xlsx|xls|pdf|docx)$/i.test(file.originalname);
    const error = allowed ? null : Object.assign(new Error("Unsupported file type. Upload CSV, Excel, PDF or Word (.docx)."), { status: 400 });\n    cb(error, allowed);
  },
});

function normalizeHeader(value: unknown) {
  return String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}
function normalizeRows(input: Record<string, unknown>[]) {
  const aliases: Record<string, string[]> = {
    registerNo: ["registerno", "regno", "register", "register_number", "studentid", "rollno", "rollnumber"],
    name: ["name", "studentname", "fullname"],
    department: ["department", "dept", "branch", "programme", "program"],
    year: ["year", "studyyear", "academicyear", "yearofstudy"],
  };
  return input.map((row) => {
    const mapped: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(row)) {
      const header = normalizeHeader(key);
      for (const [field, names] of Object.entries(aliases)) {
        if (names.some((name) => normalizeHeader(name) === header)) mapped[field] = value;
      }
    }
    return mapped;
  });
}
function parseTextTable(text: string): Record<string, unknown>[] {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length < 2) return [];
  const delimiter = lines[0].includes("\t") ? "\t" : lines[0].includes("|") ? "|" : lines[0].includes(",") ? "," : null;
  const split = (line: string) => delimiter
    ? line.split(delimiter).map((part) => part.trim().replace(/^\|\s*|\s*\|$/g, ""))
    : line.split(/\s{2,}/).map((part) => part.trim());
  const headers = split(lines[0]);
  return lines.slice(1).map((line) => {
    const cells = split(line);
    return Object.fromEntries(headers.map((header, index) => [header, cells[index] ?? ""]));
  });
}
async function readUpload(file: Express.Multer.File): Promise<Record<string, unknown>[]> {
  const ext = file.originalname.toLowerCase().split(".").pop();
  if (ext === "csv") return parseCsv(file.buffer.toString("utf8"), { columns: true, skip_empty_lines: true, trim: true, bom: true });
  if (ext === "xlsx" || ext === "xls") {
    const workbook = XLSX.read(file.buffer, { type: "buffer" });
    const firstSheet = workbook.SheetNames[0];
    return firstSheet ? XLSX.utils.sheet_to_json(workbook.Sheets[firstSheet], { defval: "" }) as Record<string, unknown>[] : [];
  }
  if (ext === "pdf") {
    const result = await pdfParse(file.buffer);
    return parseTextTable(result.text);
  }
  if (ext === "docx") {
    const result = await mammoth.extractRawText({ buffer: file.buffer });
    return parseTextTable(result.value);
  }
  return [];
}
function validateImportRows(rows: Record<string, unknown>[]) {
  const normalized = normalizeRows(rows);
  const valid: z.infer<typeof schema>[] = [];
  const invalid: { row: number; errors: string[]; data: Record<string, unknown> }[] = [];
  normalized.forEach((row, index) => {
    const parsed = schema.safeParse(row);
    if (parsed.success) valid.push({ ...parsed.data, registerNo: parsed.data.registerNo.toUpperCase() });
    else invalid.push({ row: index + 2, errors: parsed.error.issues.map((issue) => issue.message), data: row });
  });
  return { valid, invalid };
}

r.get("/", async (req, res, next) => {
  try {
    const q = String(req.query.q || "");
    res.json({ students: await prisma.student.findMany({
      where: q ? { OR: [{ registerNo: { contains: q, mode: "insensitive" } }, { name: { contains: q, mode: "insensitive" } }, { department: { contains: q, mode: "insensitive" } }] } : {},
      orderBy: { registerNo: "asc" },
    }) });
  } catch (e) { next(e); }
});

r.post("/", async (req, res, next) => {
  try {
    const p = schema.safeParse(req.body);
    if (!p.success) return res.status(400).json({ message: "Invalid student details." });
    const student = await prisma.student.create({ data: { ...p.data, registerNo: p.data.registerNo.toUpperCase() } });
    res.status(201).json({ student, message: "Student added successfully." });
  } catch (e: any) {
    if (e.code === "P2002") return res.status(409).json({ message: "Register number already exists." });
    next(e);
  }
});

r.post("/import/preview", upload.single("file"), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ message: "Choose a supported student file first." });
    const sourceRows = await readUpload(req.file);
    if (!sourceRows.length) return res.status(400).json({ message: "No tabular student records could be read. Ensure the first row contains column headings and the file has one student per row." });
    const { valid, invalid } = validateImportRows(sourceRows);
    const seen = new Set<string>();
    const duplicatesInFile: string[] = [];
    for (const student of valid) {
      if (seen.has(student.registerNo)) duplicatesInFile.push(student.registerNo);
      seen.add(student.registerNo);
    }
    const existing = await prisma.student.findMany({ where: { registerNo: { in: [...seen] } }, select: { registerNo: true } });
    const existingSet = new Set(existing.map((student) => student.registerNo));
    res.json({
      rows: valid,
      invalid,
      duplicatesInFile: [...new Set(duplicatesInFile)],
      alreadyExists: [...existingSet],
      totalRows: sourceRows.length,
      supportedFormat: req.file.originalname.split(".").pop()?.toUpperCase(),
    });
  } catch (e) { next(e); }
});

r.post("/import", async (req, res, next) => {
  try {
    const rows = z.array(z.unknown()).safeParse(req.body.rows);
    if (!rows.success) return res.status(400).json({ message: "Provide student rows to import." });
    const { valid, invalid } = validateImportRows(rows.data as Record<string, unknown>[]);
    const seen = new Set<string>();
    const duplicates: string[] = [];
    const unique = valid.filter((student) => {
      if (seen.has(student.registerNo)) { duplicates.push(student.registerNo); return false; }
      seen.add(student.registerNo);
      return true;
    });
    const existing = await prisma.student.findMany({ where: { registerNo: { in: unique.map((s) => s.registerNo) } }, select: { registerNo: true } });
    const old = new Set(existing.map((student) => student.registerNo));
    duplicates.push(...old);
    const fresh = unique.filter((student) => !old.has(student.registerNo));
    if (fresh.length) await prisma.student.createMany({ data: fresh, skipDuplicates: true });
    res.status(201).json({ imported: fresh.length, duplicates: [...new Set(duplicates)], invalidRows: invalid.length, invalid });
  } catch (e) { next(e); }
});

r.patch("/:id", async (req, res, next) => {
  try {
    const p = schema.partial().safeParse(req.body);
    if (!p.success || Object.keys(p.data ?? {}).length === 0) return res.status(400).json({ message: "Provide valid student details to update." });
    const data = { ...p.data, ...(p.data.registerNo ? { registerNo: p.data.registerNo.toUpperCase() } : {}) };
    const student = await prisma.student.update({ where: { id: req.params.id }, data });
    res.json({ student, message: "Student updated successfully." });
  } catch (e: any) {
    if (e.code === "P2025") return res.status(404).json({ message: "Student not found." });
    if (e.code === "P2002") return res.status(409).json({ message: "Register number already exists." });
    if (e.code === "P2003") return res.status(409).json({ message: "This student is linked to an exam or seating allocation and cannot be deleted or changed in this way." });
    next(e);
  }
});

r.delete("/:id", async (req, res, next) => {
  try {
    const linked = await prisma.allocation.count({ where: { studentId: req.params.id } });
    if (linked) return res.status(409).json({ message: "This student has seating allocations. Remove or reset those allocations before deleting the student." });
    await prisma.student.delete({ where: { id: req.params.id } });
    res.status(204).send();
  } catch (e: any) {
    if (e.code === "P2025") return res.status(404).json({ message: "Student not found." });
    if (e.code === "P2003") return res.status(409).json({ message: "This student is linked to an exam and cannot be deleted." });
    next(e);
  }
});

export default r;
