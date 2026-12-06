import { Router } from "express";
import prisma from "../lib/prisma";
import { authenticate, requireEmployee, AuthRequest } from "../middleware/auth";

const router = Router();

router.get("/clients", authenticate, requireEmployee, async (req: AuthRequest, res) => {
  try {
    const clients = await prisma.clientProfile.findMany({
      where: {
        assignments: { some: { employeeId: req.employeeProfileId } },
      },
      include: {
        user: {
          select: {
            name: true,
            email: true,
            _count: { select: { serviceRequests: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });
    return res.status(200).json(clients);
  } catch (error) {
    console.error("List my clients error:", error);
    return res.status(500).json({ error: "Something went wrong" });
  }
});

export default router;