import { prisma } from "../lib/prisma";

type Candidate = {
  id: string;
  registerNo: string;
  department: string;
  subjectCode: string;
};

type Placement = {
  examId: string;
  studentId: string;
  roomId: string;
  seatRow: number;
  seatColumn: number;
};

export async function allocateExam(examId: string) {
  const exam = await prisma.exam.findUnique({
    where: { id: examId },
    include: {
      students: { include: { student: true } },
      rooms: { include: { room: { include: { unavailableSeats: true } } } },
    },
  });
  if (!exam) throw Object.assign(new Error("Exam not found."), { status: 404 });
  if (await prisma.allocation.count({ where: { examId } })) {
    throw Object.assign(new Error("A seating plan already exists; allocations were not overwritten."), { status: 409 });
  }

  const candidates: Candidate[] = exam.students.length
    ? exam.students.map((link) => ({
        id: link.student.id,
        registerNo: link.student.registerNo,
        department: link.student.department.trim().toUpperCase(),
        subjectCode: (link.subjectCode || exam.subjectCode).trim().toUpperCase(),
      }))
    : (await prisma.student.findMany({ orderBy: { registerNo: "asc" } })).map((student) => ({
        id: student.id,
        registerNo: student.registerNo,
        department: student.department.trim().toUpperCase(),
        subjectCode: exam.subjectCode.trim().toUpperCase(),
      }));

  const rooms = exam.rooms.length
    ? exam.rooms.map((link) => link.room)
    : await prisma.room.findMany({ include: { unavailableSeats: true }, orderBy: { name: "asc" } });
  if (!candidates.length) throw Object.assign(new Error("No eligible students selected."), { status: 400 });
  if (!rooms.length) throw Object.assign(new Error("No examination halls selected or available."), { status: 400 });

  const slots = rooms.flatMap((room) => {
    const blocked = new Set(room.unavailableSeats.map((seat) => seat.seatRow + ":" + seat.seatColumn));
    const available: { roomId: string; seatRow: number; seatColumn: number }[] = [];
    for (let row = 1; row <= room.rows; row++) {
      for (let column = 1; column <= room.columns; column++) {
        if (!blocked.has(row + ":" + column)) available.push({ roomId: room.id, seatRow: row, seatColumn: column });
      }
    }
    return available;
  });
  if (slots.length < candidates.length) {
    throw Object.assign(new Error(`Insufficient usable capacity: ${candidates.length} students need seats, but only ${slots.length} are available. No allocations were created.`), { status: 400 });
  }

  // Each placement carries its examId because Prisma requires it for createMany.
  // Adjacency is checked between consecutive usable seats within each row.
  const remaining = [...candidates].sort((a, b) => a.registerNo.localeCompare(b.registerNo));
  const placements: Placement[] = [];
  let previous: Candidate | null = null;
  let previousSlot: (typeof slots)[number] | null = null;

  for (const slot of slots) {
    if (placements.length === candidates.length) break;
    const beginsRow = !previousSlot || previousSlot.roomId !== slot.roomId || previousSlot.seatRow !== slot.seatRow;
    if (beginsRow) previous = null;

    const candidateIndex = remaining.findIndex((candidate) =>
      !previous || (candidate.department !== previous.department && candidate.subjectCode !== previous.subjectCode)
    );
    if (candidateIndex < 0) {
      throw Object.assign(
        new Error(`No valid adjacent-seat assignment is possible at room ${slot.roomId}, row ${slot.seatRow}, column ${slot.seatColumn}. No allocations were created. Add more department/subject diversity or adjust the eligible list.`),
        { status: 409 },
      );
    }

    const [candidate] = remaining.splice(candidateIndex, 1);
    placements.push({ examId, studentId: candidate.id, ...slot });
    previous = candidate;
    previousSlot = slot;
  }

  await prisma.$transaction(async (tx) => {
    await tx.allocation.createMany({ data: placements });
  });

  return {
    exam,
    allocatedCount: placements.length,
    unallocatedCount: remaining.length,
    roomCount: new Set(placements.map((item) => item.roomId)).size,
    algorithm: "Department + subject adjacency avoidance (row-wise)",
    adjacencyRule: "Adjacent seats in the same row cannot share a department or subject code.",
  };
}
