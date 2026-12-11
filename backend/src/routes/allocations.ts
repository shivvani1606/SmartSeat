import { Router } from "express";
import { prisma } from "../lib/prisma";
import { allocateExam } from "../services/allocator";

const r = Router();

r.post("/generate/:examId", async (req, res, next) => {
  try {
    res.status(201).json({ message: "Seating plan generated and validated.", ...await allocateExam(req.params.examId) });
  } catch (e) { next(e); }
});

r.get("/exam/:examId", async (req, res, next) => {
  try {
    const allocations = await prisma.allocation.findMany({
      where: { examId: req.params.examId },
      include: { student: true, room: { include: { unavailableSeats: true } }, exam: true },
      orderBy: [{ room: { name: "asc" } }, { seatRow: "asc" }, { seatColumn: "asc" }],
    });
    res.json({ allocations });
  } catch (e) { next(e); }
});

// Query-string lookup avoids path-encoding problems with register numbers.
async function lookupStudent(registerNo: string) {
  const normalized = registerNo.trim().toUpperCase();
  if (!normalized) return [];
  const student = await prisma.student.findUnique({ where: { registerNo: normalized } });
  if (!student) return [];
  return prisma.allocation.findMany({
    where: { studentId: student.id },
    include: { student: true, room: { include: { unavailableSeats: true } }, exam: true },
    orderBy: { exam: { examDate: "desc" } },
  });
}

r.get("/lookup", async (req, res, next) => {
  try {
    const registerNo = String(req.query.registerNo ?? "");
    if (!registerNo.trim()) return res.status(400).json({ message: "Enter a register number to search." });
    res.json({ allocations: await lookupStudent(registerNo) });
  } catch (e) { next(e); }
});

// Keep the original endpoint working for older clients.
r.get("/lookup/:registerNo", async (req, res, next) => {
  try {
    res.json({ allocations: await lookupStudent(req.params.registerNo) });
  } catch (e) { next(e); }
});

r.get("/report/:examId", async (req, res, next) => {
  try {
    const allocations = await prisma.allocation.findMany({
      where: { examId: req.params.examId },
      include: { student: true, room: true, exam: true },
      orderBy: [{ room: { name: "asc" } }, { student: { registerNo: "asc" } }],
    });
    res.json({ allocations });
  } catch (e) { next(e); }
});

export default r;
