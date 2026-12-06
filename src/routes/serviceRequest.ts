import { Router, Response, NextFunction } from "express";
import path from "path";
import prisma from "../lib/prisma";
import { Prisma } from "../../generated/prisma/client";
import { authenticate, requireClient, requireStaff, AuthRequest } from "../middleware/auth";
import { upload } from "../lib/upload";
import { logActivity } from "../lib/activity";

const router = Router();

function staffScope(req: AuthRequest): Prisma.ServiceRequestWhereInput {
  if (!req.employeeProfileId) return {};
  return {
    client: {
      clientProfile: {
        assignments: { some: { employeeId: req.employeeProfileId } },
      },
    },
  };
}

async function loadOwnOpenRequest(req: AuthRequest, res: Response, next: NextFunction) {
  const request = await prisma.serviceRequest.findFirst({
    where: { id: req.params.id as string, clientId: req.user!.userId },
  });
  if (!request) {
    return res.status(404).json({ error: "Service request not found" });
  }
  if (request.status === "COMPLETED") {
    return res.status(400).json({ error: "This request is already completed" });
  }
  res.locals.serviceRequest = request;
  next();
}

async function loadStaffRequest(req: AuthRequest, res: Response, next: NextFunction) {
  const request = await prisma.serviceRequest.findFirst({
    where: { id: req.params.id as string, ...staffScope(req) },
    include: { acknowledgement: true },
  });
  if (!request) {
    return res.status(404).json({ error: "Service request not found" });
  }
  res.locals.serviceRequest = request;
  next();
}

function clientOrStaff(req: AuthRequest, res: Response, next: NextFunction) {
  if (req.user?.role === "CLIENT") return next();
  return requireStaff(req, res, next);
}

const requestDetails = {
  service: { include: { act: true } },
  documents: true,
  acknowledgement: true,
} satisfies Prisma.ServiceRequestInclude;

router.get("/services", authenticate, async (req: AuthRequest, res) => {
  try {
    const acts = await prisma.act.findMany({
      where: { isActive: true, services: { some: { isActive: true } } },
      include: {
        services: {
          where: { isActive: true },
          select: { id: true, name: true },
          orderBy: { name: "asc" },
        },
      },
      orderBy: { name: "asc" },
    });
    return res.status(200).json(acts);
  } catch (error) {
    console.error("List services error:", error);
    return res.status(500).json({ error: "Something went wrong" });
  }
});

router.get("/mine", authenticate, requireClient, async (req: AuthRequest, res) => {
  try {
    const requests = await prisma.serviceRequest.findMany({
      where: { clientId: req.user!.userId },
      include: requestDetails,
      orderBy: { createdAt: "desc" },
    });
    return res.status(200).json(requests);
  } catch (error) {
    console.error("List my requests error:", error);
    return res.status(500).json({ error: "Something went wrong" });
  }
});

router.post("/", authenticate, requireClient, async (req: AuthRequest, res) => {
  try {
    const { serviceIds, notes } = req.body;
    const ids: string[] = Array.isArray(serviceIds) ? [...new Set<string>(serviceIds)] : [];

    if (ids.length === 0) {
      return res.status(400).json({ error: "Select at least one service" });
    }

    const validCount = await prisma.service.count({
      where: { id: { in: ids }, isActive: true, act: { isActive: true } },
    });
    if (validCount !== ids.length) {
      return res.status(400).json({ error: "One or more selected services are invalid" });
    }

    const created = await prisma.$transaction(async (tx) => {
      const results = [];
      for (const serviceId of ids) {
        const request = await tx.serviceRequest.create({
          data: { clientId: req.user!.userId, serviceId, notes: notes || null },
          include: requestDetails,
        });
        await logActivity(req.user!.userId, "REQUEST_CREATED", {
          db: tx,
          serviceRequestId: request.id,
          details: { serviceId },
        });
        results.push(request);
      }
      return results;
    });

    return res.status(201).json(created);
  } catch (error) {
    console.error("Create service request error:", error);
    return res.status(500).json({ error: "Something went wrong" });
  }
});

router.post(
  "/:id/documents",
  authenticate,
  requireClient,
  loadOwnOpenRequest,
  upload.single("file"),
  async (req: AuthRequest, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: "No file uploaded" });
      }
      const file = req.file;
      const sr = res.locals.serviceRequest;

      const document = await prisma.$transaction(async (tx) => {
        const doc = await tx.document.create({
          data: {
            serviceRequestId: sr.id,
            fileName: file.originalname,
            filePath: file.path,
            fileSize: file.size,
          },
        });
        if (sr.status === "PENDING") {
          await tx.serviceRequest.update({
            where: { id: sr.id },
            data: { status: "DOCUMENTS_RECEIVED" },
          });
        }
        await logActivity(req.user!.userId, "DOCUMENT_UPLOADED", {
          db: tx,
          serviceRequestId: sr.id,
          details: { documentId: doc.id, fileName: doc.fileName },
        });
        return doc;
      });

      return res.status(201).json(document);
    } catch (error) {
      console.error("Upload document error:", error);
      return res.status(500).json({ error: "Something went wrong" });
    }
  }
);

router.get("/", authenticate, requireStaff, async (req: AuthRequest, res) => {
  try {
    const requests = await prisma.serviceRequest.findMany({
      where: staffScope(req),
      include: {
        ...requestDetails,
        client: { select: { id: true, name: true, email: true } },
        handledBy: { select: { id: true, user: { select: { name: true } } } },
      },
      orderBy: { createdAt: "desc" },
    });
    return res.status(200).json(requests);
  } catch (error) {
    console.error("List service requests error:", error);
    return res.status(500).json({ error: "Something went wrong" });
  }
});

router.get("/documents/:docId/download", authenticate, requireStaff, async (req: AuthRequest, res) => {
  try {
    const docId = req.params.docId as string;
    const document = await prisma.document.findFirst({
      where: { id: docId, serviceRequest: staffScope(req) },
    });
    if (!document) {
      return res.status(404).json({ error: "Document not found" });
    }

    await logActivity(req.user!.userId, "DOCUMENT_DOWNLOADED", {
      serviceRequestId: document.serviceRequestId,
      details: { documentId: document.id, fileName: document.fileName },
    });

    return res.download(path.resolve(document.filePath), document.fileName, (err) => {
      if (err) {
        console.error("Download error:", err);
        if (!res.headersSent) {
          res.status(500).json({ error: "Could not download file" });
        }
      }
    });
  } catch (error) {
    console.error("Download document error:", error);
    return res.status(500).json({ error: "Something went wrong" });
  }
});

router.get("/:id", authenticate, requireStaff, async (req: AuthRequest, res) => {
  try {
    const id = req.params.id as string;
    const request = await prisma.serviceRequest.findFirst({
      where: { id, ...staffScope(req) },
      include: {
        ...requestDetails,
        client: { select: { id: true, name: true, email: true } },
        handledBy: { select: { id: true, user: { select: { name: true } } } },
      },
    });
    if (!request) {
      return res.status(404).json({ error: "Service request not found" });
    }
    return res.status(200).json(request);
  } catch (error) {
    console.error("Get service request error:", error);
    return res.status(500).json({ error: "Something went wrong" });
  }
});

router.patch("/:id/status", authenticate, requireStaff, loadStaffRequest, async (req: AuthRequest, res) => {
  try {
    const { status } = req.body;
    const sr = res.locals.serviceRequest;

    const allowed = ["PENDING", "DOCUMENTS_RECEIVED", "IN_PROGRESS"];
    if (!allowed.includes(status)) {
      return res.status(400).json({
        error: "Status must be PENDING, DOCUMENTS_RECEIVED or IN_PROGRESS. Upload the acknowledgement to complete a request.",
      });
    }
    if (sr.status === "COMPLETED") {
      return res.status(400).json({ error: "This request is already completed" });
    }
    if (sr.status === status) {
      return res.status(400).json({ error: "Request already has this status" });
    }

    const [updated] = await prisma.$transaction([
      prisma.serviceRequest.update({ where: { id: sr.id }, data: { status } }),
      logActivity(req.user!.userId, "STATUS_CHANGED", {
        serviceRequestId: sr.id,
        details: { from: sr.status, to: status },
      }),
    ]);
    return res.status(200).json(updated);
  } catch (error) {
    console.error("Update status error:", error);
    return res.status(500).json({ error: "Something went wrong" });
  }
});

router.post(
  "/:id/acknowledgement",
  authenticate,
  requireStaff,
  loadStaffRequest,
  upload.single("file"),
  async (req: AuthRequest, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: "No file uploaded" });
      }
      const sr = res.locals.serviceRequest;
      const previous = sr.acknowledgement;
      const referenceNo = req.body.referenceNo || null;

      const [acknowledgement] = await prisma.$transaction([
        prisma.acknowledgement.upsert({
          where: { serviceRequestId: sr.id },
          update: { fileName: req.file.originalname, filePath: req.file.path, referenceNo },
          create: {
            serviceRequestId: sr.id,
            fileName: req.file.originalname,
            filePath: req.file.path,
            referenceNo,
          },
        }),
        prisma.serviceRequest.update({
          where: { id: sr.id },
          data: {
            status: "COMPLETED",
            ...(req.employeeProfileId ? { handledById: req.employeeProfileId } : {}),
          },
        }),
        logActivity(
          req.user!.userId,
          previous ? "ACKNOWLEDGEMENT_REPLACED" : "ACKNOWLEDGEMENT_UPLOADED",
          {
            serviceRequestId: sr.id,
            details: previous
              ? { oldFile: previous.fileName, newFile: req.file.originalname, referenceNo }
              : { file: req.file.originalname, referenceNo },
          }
        ),
      ]);

      return res.status(201).json(acknowledgement);
    } catch (error) {
      console.error("Upload acknowledgement error:", error);
      return res.status(500).json({ error: "Something went wrong" });
    }
  }
);

router.get("/:id/acknowledgement/download", authenticate, clientOrStaff, async (req: AuthRequest, res) => {
  try {
    const id = req.params.id as string;
    const where: Prisma.ServiceRequestWhereInput =
      req.user!.role === "CLIENT"
        ? { id, clientId: req.user!.userId }
        : { id, ...staffScope(req) };

    const sr = await prisma.serviceRequest.findFirst({
      where,
      include: { acknowledgement: true },
    });
    if (!sr) {
      return res.status(404).json({ error: "Service request not found" });
    }
    if (!sr.acknowledgement) {
      return res.status(404).json({ error: "No acknowledgement issued yet" });
    }
    return res.download(path.resolve(sr.acknowledgement.filePath), sr.acknowledgement.fileName);
  } catch (error) {
    console.error("Download acknowledgement error:", error);
    return res.status(500).json({ error: "Something went wrong" });
  }
});

export default router;