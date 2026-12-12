import { Router } from "express";
import prisma from "../lib/prisma";
import { Prisma } from "../../generated/prisma/client";
import { authenticate, requireAdmin, requireClient, requireEmployee, AuthRequest } from "../middleware/auth";
import { currentMonthIST, monthRanges, istDay, dateDay } from "../lib/dates";

const router = Router();

type Ranges = NonNullable<ReturnType<typeof monthRanges>>;

// "?month=2026-12" → that month; "?month=all" → all time; nothing → this month
function readMonth(req: AuthRequest) {
  const month = typeof req.query.month === "string" ? req.query.month : currentMonthIST();
  if (month === "all") return { month, ranges: null, valid: true };
  const ranges = monthRanges(month);
  return { month, ranges, valid: ranges !== null };
}

function monthFilter(r: Ranges | null): Prisma.ServiceRequestWhereInput {
  if (!r) return {};
  return {
    OR: [
      { completedAt: { gte: r.instantStart, lt: r.instantEnd } },
      { dueDate: { gte: r.dateStart, lt: r.dateEnd } },
      { periodStart: { gte: r.dateStart, lt: r.dateEnd } },
    ],
  };
}

function employeeFilter(employeeProfileId: string, r: Ranges | null): Prisma.ServiceRequestWhereInput {
  const assigned = { clientProfile: { assignments: { some: { employeeId: employeeProfileId } } } };
  if (!r) {
    return {
      OR: [
        { handledById: employeeProfileId, status: "COMPLETED" },
        { status: { not: "COMPLETED" }, client: assigned },
      ],
    };
  }
  return {
    OR: [
      { handledById: employeeProfileId, completedAt: { gte: r.instantStart, lt: r.instantEnd } },
      {
        status: { not: "COMPLETED" },
        client: assigned,
        OR: [
          { dueDate: { gte: r.dateStart, lt: r.dateEnd } },
          { periodStart: { gte: r.dateStart, lt: r.dateEnd } },
        ],
      },
    ],
  };
}

function classify(r: any) {
  if (r.status === "COMPLETED") {
    if (!r.dueDate) return { bucket: "noDeadline", overdue: false };
    const onTime = istDay(r.completedAt) <= dateDay(r.dueDate);
    return { bucket: onTime ? "onTime" : "late", overdue: false };
  }
  const overdue = !!r.dueDate && dateDay(r.dueDate) < istDay(new Date());
  return { bucket: "pending", overdue };
}

function summarize(requests: any[]) {
  let onTime = 0, late = 0, noDeadline = 0, pending = 0, overdue = 0;
  for (const r of requests) {
    const c = classify(r);
    if (c.bucket === "onTime") onTime++;
    else if (c.bucket === "late") late++;
    else if (c.bucket === "noDeadline") noDeadline++;
    else pending++;
    if (c.overdue) overdue++;
  }
  return { completed: onTime + late + noDeadline, onTime, late, noDeadline, pending, overdue };
}

function withBuckets(requests: any[]) {
  return requests.map((r) => ({ ...r, ...classify(r) }));
}

const reportInclude = {
  service: { include: { act: true } },
  client: { select: { name: true } },
  handledBy: { select: { user: { select: { name: true } } } },
  acknowledgement: true,
} satisfies Prisma.ServiceRequestInclude;

// CLIENT: my report
router.get("/monthly/mine", authenticate, requireClient, async (req: AuthRequest, res) => {
  try {
    const { month, ranges, valid } = readMonth(req);
    if (!valid) return res.status(400).json({ error: "Month must be YYYY-MM or 'all'" });

    const requests = await prisma.serviceRequest.findMany({
      where: { clientId: req.user!.userId, ...monthFilter(ranges) },
      include: reportInclude,
      orderBy: { dueDate: "asc" },
    });
    return res.json({ month, summary: summarize(requests), requests: withBuckets(requests) });
  } catch (error) {
    console.error("Client report error:", error);
    return res.status(500).json({ error: "Something went wrong" });
  }
});

// EMPLOYEE: my report
router.get("/monthly/me", authenticate, requireEmployee, async (req: AuthRequest, res) => {
  try {
    const { month, ranges, valid } = readMonth(req);
    if (!valid) return res.status(400).json({ error: "Month must be YYYY-MM or 'all'" });

    const requests = await prisma.serviceRequest.findMany({
      where: employeeFilter(req.employeeProfileId!, ranges),
      include: reportInclude,
      orderBy: { dueDate: "asc" },
    });
    return res.json({ month, summary: summarize(requests), requests: withBuckets(requests) });
  } catch (error) {
    console.error("Employee report error:", error);
    return res.status(500).json({ error: "Something went wrong" });
  }
});

// ADMIN: every employee + firm totals
router.get("/monthly/team", authenticate, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const { month, ranges, valid } = readMonth(req);
    if (!valid) return res.status(400).json({ error: "Month must be YYYY-MM or 'all'" });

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
    console.error("Team report error:", error);
    return res.status(500).json({ error: "Something went wrong" });
  }
});

// ADMIN: one employee's report
router.get("/monthly/employee/:id", authenticate, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const { month, ranges, valid } = readMonth(req);
    if (!valid) return res.status(400).json({ error: "Month must be YYYY-MM or 'all'" });

    const id = req.params.id as string;
    const emp = await prisma.employeeProfile.findUnique({
      where: { id },
      include: { user: { select: { name: true } } },
    });
    if (!emp) return res.status(404).json({ error: "Employee not found" });

    const requests = await prisma.serviceRequest.findMany({
      where: employeeFilter(id, ranges),
      include: reportInclude,
      orderBy: { dueDate: "asc" },
    });
    return res.json({ month, title: emp.user.name, summary: summarize(requests), requests: withBuckets(requests) });
  } catch (error) {
    console.error("Admin employee report error:", error);
    return res.status(500).json({ error: "Something went wrong" });
  }
});

// ADMIN: one client's report
router.get("/monthly/client/:id", authenticate, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const { month, ranges, valid } = readMonth(req);
    if (!valid) return res.status(400).json({ error: "Month must be YYYY-MM or 'all'" });

    const id = req.params.id as string;
    const client = await prisma.clientProfile.findUnique({
      where: { id },
      include: { user: { select: { name: true } } },
    });
    if (!client) return res.status(404).json({ error: "Client not found" });

    const requests = await prisma.serviceRequest.findMany({
      where: { clientId: client.userId, ...monthFilter(ranges) },
      include: reportInclude,
      orderBy: { dueDate: "asc" },
    });
    return res.json({
      month,
      title: client.companyName || client.user.name,
      summary: summarize(requests),
      requests: withBuckets(requests),
    });
  } catch (error) {
    console.error("Admin client report error:", error);
    return res.status(500).json({ error: "Something went wrong" });
  }
});

export default router;