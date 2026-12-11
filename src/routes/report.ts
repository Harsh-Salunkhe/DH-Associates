import { Router } from "express";
import prisma from "../lib/prisma";
import { Prisma } from "../../generated/prisma/client";
import { authenticate, requireAdmin, requireClient, requireEmployee, AuthRequest } from "../middleware/auth";
import { currentMonthIST, monthRanges, istDay, dateDay } from "../lib/dates";

const router = Router();

type Ranges = NonNullable<ReturnType<typeof monthRanges>>;

function monthFilter(r: Ranges): Prisma.ServiceRequestWhereInput {
  return {
    OR: [
      { completedAt: { gte: r.instantStart, lt: r.instantEnd } },
      { status: { not: "COMPLETED" }, dueDate: { lt: r.dateEnd } },
      { status: { not: "COMPLETED" }, periodStart: { gte: r.dateStart, lt: r.dateEnd } },
    ],
  };
}

function summarize(requests: any[]) {
  const today = istDay(new Date());
  let onTime = 0, late = 0, noDeadline = 0, pending = 0, overdue = 0;

  for (const r of requests) {
    if (r.status === "COMPLETED") {
      if (!r.dueDate) noDeadline++;
      else if (istDay(r.completedAt) <= dateDay(r.dueDate)) onTime++;
      else late++;
    } else {
      pending++;
      if (r.dueDate && dateDay(r.dueDate) < today) overdue++;
    }
  }

  return { completed: onTime + late + noDeadline, onTime, late, noDeadline, pending, overdue };
}

const reportInclude = {
  service: { include: { act: true } },
  client: { select: { name: true } },
  handledBy: { select: { user: { select: { name: true } } } },
  acknowledgement: true,
} satisfies Prisma.ServiceRequestInclude;

function readMonth(req: AuthRequest) {
  const month = typeof req.query.month === "string" ? req.query.month : currentMonthIST();
  return { month, ranges: monthRanges(month) };
}

// CLIENT: my month
router.get("/monthly/mine", authenticate, requireClient, async (req: AuthRequest, res) => {
  try {
    const { month, ranges } = readMonth(req);
    if (!ranges) return res.status(400).json({ error: "Month must be YYYY-MM" });

    const requests = await prisma.serviceRequest.findMany({
      where: { clientId: req.user!.userId, ...monthFilter(ranges) },
      include: reportInclude,
      orderBy: { dueDate: "asc" },
    });
    return res.json({ month, summary: summarize(requests), requests });
  } catch (error) {
    console.error("Client monthly report error:", error);
    return res.status(500).json({ error: "Something went wrong" });
  }
});

// EMPLOYEE: my month
function employeeFilter(employeeProfileId: string, ranges: Ranges): Prisma.ServiceRequestWhereInput {
  return {
    OR: [
      { handledById: employeeProfileId, completedAt: { gte: ranges.instantStart, lt: ranges.instantEnd } },
      {
        status: { not: "COMPLETED" },
        client: { clientProfile: { assignments: { some: { employeeId: employeeProfileId } } } },
        OR: [
          { dueDate: { lt: ranges.dateEnd } },
          { periodStart: { gte: ranges.dateStart, lt: ranges.dateEnd } },
        ],
      },
    ],
  };
}

router.get("/monthly/me", authenticate, requireEmployee, async (req: AuthRequest, res) => {
  try {
    const { month, ranges } = readMonth(req);
    if (!ranges) return res.status(400).json({ error: "Month must be YYYY-MM" });

    const requests = await prisma.serviceRequest.findMany({
      where: employeeFilter(req.employeeProfileId!, ranges),
      include: reportInclude,
      orderBy: { dueDate: "asc" },
    });
    return res.json({ month, summary: summarize(requests), requests });
  } catch (error) {
    console.error("Employee monthly report error:", error);
    return res.status(500).json({ error: "Something went wrong" });
  }
});

// ADMIN: every employee + firm totals
router.get("/monthly/team", authenticate, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const { month, ranges } = readMonth(req);
    if (!ranges) return res.status(400).json({ error: "Month must be YYYY-MM" });

    const employees = await prisma.employeeProfile.findMany({
      include: { user: { select: { name: true } } },
      orderBy: { createdAt: "asc" },
    });

    const rows = await Promise.all(
      employees.map(async (emp) => {
        const requests = await prisma.serviceRequest.findMany({
          where: employeeFilter(emp.id, ranges),
          select: { status: true, dueDate: true, completedAt: true },
        });
        return { employeeId: emp.id, name: emp.user.name, status: emp.status, ...summarize(requests) };
      })
    );

    const all = await prisma.serviceRequest.findMany({
      where: monthFilter(ranges),
      select: { status: true, dueDate: true, completedAt: true },
    });

    return res.json({ month, totals: summarize(all), employees: rows });
  } catch (error) {
    console.error("Team monthly report error:", error);
    return res.status(500).json({ error: "Something went wrong" });
  }
});

export default router;