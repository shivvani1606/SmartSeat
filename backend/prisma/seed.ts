import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const db = new PrismaClient();
const departments = ["IT", "CSE", "ECE", "EEE", "MECH", "CIVIL", "AIDS", "AIML"];
const subjects = ["MAT201", "PHY202", "CHE203", "ENG204", "CS205", "STA206"];
const STUDENT_COUNT = 800;
const ROOM_COUNT = 10;
const ROWS = 10;
const COLUMNS = 10;

async function main() {
  const email = (process.env.ADMIN_EMAIL || "admin@smartseat.com").toLowerCase();
  const password = process.env.ADMIN_PASSWORD || "SmartSeat@123";
  await db.admin.upsert({
    where: { email },
    update: {},
    create: { name: "SmartSeat Administrator", email, passwordHash: await bcrypt.hash(password, 12) },
  });

  const students = Array.from({ length: STUDENT_COUNT }, (_, index) => {
    const department = departments[index % departments.length];
    const serial = String(index + 1).padStart(4, "0");
    return {
      registerNo: `SS26${serial}`,
      name: [ "Aarav", "Ananya", "Dev", "Ishita", "Kavin", "Meera", "Nila", "Rohan", "Sanjay", "Tara" ][index % 10] +
        " " + [ "Kumar", "Sharma", "Reddy", "Iyer", "Patel", "Nair", "Rao", "Das" ][Math.floor(index / 10) % 8],
      department,
      year: 2 + (Math.floor(index / 8) % 2),
    };
  });
  await db.student.createMany({ data: students, skipDuplicates: true });

  const rooms = [];
  for (let index = 1; index <= ROOM_COUNT; index++) {
    rooms.push(await db.room.upsert({
      where: { name: `HALL-${String(index).padStart(2, "0")}` },
      update: { building: "Main Examination Block", rows: ROWS, columns: COLUMNS, capacity: ROWS * COLUMNS },
      create: { name: `HALL-${String(index).padStart(2, "0")}`, building: "Main Examination Block", rows: ROWS, columns: COLUMNS, capacity: ROWS * COLUMNS },
    }));
  }

  const examDate = new Date("2026-12-20T00:00:00.000Z");
  let exam = await db.exam.findFirst({ where: { name: "SmartSeat Multi-Department Demo Examination", examDate } });
  if (!exam) {
    exam = await db.exam.create({
      data: {
        name: "SmartSeat Multi-Department Demo Examination",
        subjectCode: "MULTI",
        examDate,
        startTime: "09:00",
        endTime: "12:00",
        session: "FN",
      },
    });
  }

  const seededStudents = await db.student.findMany({
    where: { registerNo: { in: students.map((student) => student.registerNo) } },
    orderBy: { registerNo: "asc" },
  });
  await db.examStudent.createMany({
    data: seededStudents.map((student, index) => ({
      examId: exam!.id,
      studentId: student.id,
      subjectCode: subjects[index % subjects.length],
    })),
    skipDuplicates: true,
  });
  await db.examRoom.createMany({
    data: rooms.map((room) => ({ examId: exam!.id, roomId: room.id })),
    skipDuplicates: true,
  });

  console.log(`SmartSeat demo data ready: ${seededStudents.length} students, ${rooms.length} halls, ${rooms.length * ROWS * COLUMNS} seats, 1 multi-subject exam.`);
  console.log("Departments:", departments.join(", "));
  console.log("Subject codes:", subjects.join(", "));
  console.log("Admin:", email);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
}).finally(() => db.$disconnect());
