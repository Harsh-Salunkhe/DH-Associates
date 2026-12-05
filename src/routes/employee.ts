import { Router } from "express";
import prisma from "../lib/prisma";
import { authenticate, requireAdmin, AuthRequest } from "../middleware/auth";
import { logActivity } from "../lib/activity";
import bcrypt from "bcryptjs";
const router = Router();

router.get("/", authenticate, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const employees = await prisma.employeeProfile.findMany({
      include: {
        user: { select: { id: true, email: true, name: true, role: true, createdAt: true } },
        _count: { select: { assignments: true, handledRequests: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    return res.status(200).json(employees);
  } catch (error) {
    console.error("List employees error:", error);
    return res.status(500).json({ error: "Something went wrong" });
  }
});


router.post("/", authenticate, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const { email, password, name, phone, designation, department } = req.body;

    if (!email || !password || !name) {
      return res.status(400).json({ error: "Email, password, and name are required" });
    }

    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) {
      return res.status(409).json({ error: "A user with this email already exists" });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const employee = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email,
          name,
          passwordHash,
          role: "EMPLOYEE",
          employeeProfile: {
            create: {
              phone: phone || null,
              designation: designation || null,
              department: department || null,
            },
          },
        },
        include: { employeeProfile: true },
      });

      await logActivity(req.user!.userId, "EMPLOYEE_CREATED", {
        db: tx,
        details: {
          employeeProfileId: created.employeeProfile!.id,
          name: created.name,
          email: created.email,
        },
      });

      return created;
    });

    return res.status(201).json({
      id: employee.id,
      email: employee.email,
      name: employee.name,
      role: employee.role,
      employeeProfile: employee.employeeProfile,
    });
  } catch (error) {
    console.error("Create employee error:", error);
    return res.status(500).json({ error: "Something went wrong" });
  }
});

router.get("/:id", authenticate, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const id = req.params.id as string;

    const employee = await prisma.employeeProfile.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, email: true, name: true, role: true, createdAt: true } },
        assignments: {
          include: {
            client: {
              select: {
                id: true,
                companyName: true,
                user: { select: { name: true, email: true } },
              },
            },
          },
          orderBy: { assignedAt: "desc" },
        },
        handledRequests: {
          include: {
            service: { include: { act: true } },
            client: { select: { name: true } },
            acknowledgement: true,
          },
          orderBy: { updatedAt: "desc" },
        },
      },
    });

    if (!employee) {
      return res.status(404).json({ error: "Employee not found" });
    }
    return res.status(200).json(employee);
  } catch (error) {
    console.error("Get employee error:", error);
    return res.status(500).json({ error: "Something went wrong" });
  }
});

router.patch("/:id", authenticate, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const id = req.params.id as string;
    const { phone, designation, department } = req.body;

    const existing = await prisma.employeeProfile.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: "Employee not found" });
    }

    const updated = await prisma.employeeProfile.update({
      where: { id },
      data: { phone, designation, department },
      include: {
        user: {
          select: { id: true, email: true, name: true, role: true },
        },
      },
    });

    return res.status(200).json(updated);
  } catch (error) {
    console.error("Update employee error:", error);
    return res.status(500).json({ error: "Something went wrong" });
  }
});

router.patch("/:id/reactivate", authenticate, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const id = req.params.id as string;

    const existing = await prisma.employeeProfile.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: "Employee not found" });
    }
    if (existing.status === "ACTIVE") {
      return res.status(400).json({ error: "Employee is already active" });
    }
      const [reactivated] = await prisma.$transaction([
      prisma.employeeProfile.update({
        where: { id },
        data: { status: "ACTIVE" },
        include: {
          user: { select: { id: true, email: true, name: true, role: true } },
        },
      }),
      logActivity(req.user!.userId, "EMPLOYEE_REACTIVATED", {
        details: { employeeProfileId: id },
      }),
    ]);

    return res.status(200).json(reactivated);
  } catch (error) {
    console.error("Reactivate employee error:", error);
    return res.status(500).json({ error: "Something went wrong" });
  }
});
router.patch("/:id/deactivate", authenticate, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const id = req.params.id as string;

    const existing = await prisma.employeeProfile.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: "Employee not found" });
    }
    if (existing.status === "INACTIVE") {
      return res.status(400).json({ error: "Employee is already inactive" });
    }

      const current = await prisma.clientAssignment.findMany({
      where: { employeeId: id },
      select: { clientId: true },
    });
    const unassignedClientIds = current.map((a) => a.clientId);

    const [removed, deactivated] = await prisma.$transaction([
      prisma.clientAssignment.deleteMany({ where: { employeeId: id } }),
      prisma.employeeProfile.update({
        where: { id },
        data: { status: "INACTIVE" },
        include: {
          user: { select: { id: true, email: true, name: true, role: true } },
        },
      }),
      logActivity(req.user!.userId, "EMPLOYEE_DEACTIVATED", {
        details: { employeeProfileId: id, unassignedClientIds },
      }),
    ]);

    return res.status(200).json({
      ...deactivated,
      unassignedClients: removed.count,
    });
  } catch (error) {
    console.error("Deactivate employee error:", error);
    return res.status(500).json({ error: "Something went wrong" });
  }
});

export default router;