import { Router } from "express";
import bcrypt from "bcryptjs";
import prisma from "../lib/prisma";
import { Prisma } from "../../generated/prisma/client";
import { authenticate, requireAdmin, AuthRequest } from "../middleware/auth";
import { logActivity } from "../lib/activity";
import { parseDateOnly } from "../lib/dates";
const router = Router();

router.use(authenticate, requireAdmin);

router.post("/", async (req: AuthRequest, res) => {
  try {
    const { email, password, name, companyName, phone, employeeIds } = req.body;

    if (!email || !password || !name) {
      return res.status(400).json({ error: "Email, password, and name are required" });
    }

    const ids: string[] = Array.isArray(employeeIds) ? [...new Set<string>(employeeIds)] : [];

    if (ids.length > 0) {
      const activeCount = await prisma.employeeProfile.count({
        where: { id: { in: ids }, status: "ACTIVE" },
      });
      if (activeCount !== ids.length) {
        return res.status(400).json({ error: "One or more employees are invalid or inactive" });
      }
    }

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      return res.status(409).json({ error: "A user with this email already exists" });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const client = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email,
          name,
          passwordHash,
          role: "CLIENT",
          clientProfile: {
            create: {
              companyName: companyName || null,
              phone: phone || null,
              assignments: {
                create: ids.map((employeeId) => ({
                  employee: { connect: { id: employeeId } },
                })),
              },
            },
          },
        },
        include: { clientProfile: { include: { assignments: true } } },
      });

      const clientProfileId = created.clientProfile!.id;

      await logActivity(req.user!.userId, "CLIENT_CREATED", {
        db: tx,
        details: { clientProfileId, name: created.name, email: created.email },
      });

      for (const employeeId of ids) {
        await logActivity(req.user!.userId, "EMPLOYEE_ASSIGNED", {
          db: tx,
          details: { clientProfileId, employeeId },
        });
      }

      return created;
    });

    return res.status(201).json({
      id: client.id,
      email: client.email,
      name: client.name,
      role: client.role,
      clientProfile: client.clientProfile,
    });
  } catch (error) {
    console.error("Create client error:", error);
    return res.status(500).json({ error: "Something went wrong" });
  }
});

router.get("/", async (req: AuthRequest, res) => {
  try {
    const clients = await prisma.clientProfile.findMany({
      include: {
        user: { select: { id: true, name: true, email: true, createdAt: true } },
        assignments: {
          include: {
            employee: {
              select: { id: true, status: true, user: { select: { name: true, email: true } } },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });
    return res.status(200).json(clients);
  } catch (error) {
    console.error("List clients error:", error);
    return res.status(500).json({ error: "Something went wrong" });
  }
});

router.get("/:id", async (req: AuthRequest, res) => {
  try {
    const id = req.params.id as string;

    const client = await prisma.clientProfile.findUnique({
      where: { id },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            serviceRequests: {
              include: {
                service: { include: { act: true } },
                documents: true,
                acknowledgement: true,
                handledBy: { select: { id: true, user: { select: { name: true } } } },
              },
              orderBy: { createdAt: "desc" },
            },
          },
        },
        assignments: {
          include: {
            employee: { select: { id: true, user: { select: { name: true } } } },
          },
        },
      },
    });

    if (!client) {
      return res.status(404).json({ error: "Client not found" });
    }
    return res.status(200).json(client);
  } catch (error) {
    console.error("Get client error:", error);
    return res.status(500).json({ error: "Something went wrong" });
  }
});

router.post("/:id/assignments", async (req: AuthRequest, res) => {
  try {
    const clientId = req.params.id as string;
    const { employeeId } = req.body;

    if (!employeeId) {
      return res.status(400).json({ error: "employeeId is required" });
    }

    const client = await prisma.clientProfile.findUnique({ where: { id: clientId } });
    if (!client) {
      return res.status(404).json({ error: "Client not found" });
    }

    const employee = await prisma.employeeProfile.findUnique({ where: { id: employeeId } });
    if (!employee || employee.status !== "ACTIVE") {
      return res.status(400).json({ error: "Employee not found or inactive" });
    }

    const [assignment] = await prisma.$transaction([
      prisma.clientAssignment.create({ data: { clientId, employeeId } }),
      logActivity(req.user!.userId, "EMPLOYEE_ASSIGNED", {
        details: { clientProfileId: clientId, employeeId },
      }),
    ]);
    return res.status(201).json(assignment);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return res.status(409).json({ error: "This employee is already assigned to this client" });
    }
    console.error("Assign employee error:", error);
    return res.status(500).json({ error: "Something went wrong" });
  }
});

router.delete("/:id/assignments/:employeeId", async (req: AuthRequest, res) => {
  try {
    const clientId = req.params.id as string;
    const employeeId = req.params.employeeId as string;

    await prisma.$transaction([
      prisma.clientAssignment.delete({
        where: { clientId_employeeId: { clientId, employeeId } },
      }),
      logActivity(req.user!.userId, "EMPLOYEE_UNASSIGNED", {
        details: { clientProfileId: clientId, employeeId },
      }),
    ]);
    return res.status(200).json({ message: "Employee unassigned" });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      return res.status(404).json({ error: "Assignment not found" });
    }
    console.error("Unassign employee error:", error);
    return res.status(500).json({ error: "Something went wrong" });
  }
});

router.post("/:id/requests", async (req: AuthRequest, res) => {
  try {
    const clientProfileId = req.params.id as string;
    const { serviceIds, notes, dueDate } = req.body;
    const ids: string[] = Array.isArray(serviceIds) ? [...new Set<string>(serviceIds)] : [];

    if (ids.length === 0) {
      return res.status(400).json({ error: "Select at least one service" });
    }
        const due = parseDateOnly(dueDate);
    if (dueDate && !due) {
      return res.status(400).json({ error: "Due date must be a valid date (YYYY-MM-DD)" });
    }

    const client = await prisma.clientProfile.findUnique({ where: { id: clientProfileId } });
    if (!client) {
      return res.status(404).json({ error: "Client not found" });
    }

    const validCount = await prisma.service.count({
      where: { id: { in: ids }, isActive: true, act: { isActive: true } },
    });
    if (validCount !== ids.length) {
      return res.status(400).json({ error: "One or more selected services are invalid" });
    }

    const alreadyOpen = await prisma.serviceRequest.count({
      where: { clientId: client.userId, serviceId: { in: ids }, status: { not: "COMPLETED" } },
    });
    if (alreadyOpen > 0) {
      return res.status(409).json({
        error: "This client already has an open request for one or more of these services",
      });
    }

    const created = await prisma.$transaction(async (tx) => {
      const results = [];
      for (const serviceId of ids) {
        const request = await tx.serviceRequest.create({
          data: { clientId: client.userId, serviceId, notes: notes || null, dueDate: due },
          include: { service: { include: { act: true } } },
        });
        await logActivity(req.user!.userId, "REQUEST_CREATED", {
          db: tx,
          serviceRequestId: request.id,
          details: { serviceId, clientProfileId },
        });
        results.push(request);
      }
      return results;
    });

    return res.status(201).json(created);
  } catch (error) {
    console.error("Create requests for client error:", error);
    return res.status(500).json({ error: "Something went wrong" });
  }
});
export default router;