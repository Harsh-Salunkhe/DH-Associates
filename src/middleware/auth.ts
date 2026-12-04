import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import prisma from "../lib/prisma";

export interface AuthRequest extends Request {
  user?: { userId: string; role: string };
  employeeProfileId?: string;
}

export function authenticate(req: AuthRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ error: "No token provided" });
  }

  const token = authHeader.split(" ")[1];

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET as string) as {
      userId: string;
      role: string;
    };
    req.user = payload;
    next();
  } catch (error) {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
}

export function requireAdmin(req: AuthRequest, res: Response, next: NextFunction) {
  if (req.user?.role !== "ADMIN") {
    return res.status(403).json({ error: "Admin access required" });
  }
  next();
}

export function requireClient(req: AuthRequest, res: Response, next: NextFunction) {
  if (req.user?.role !== "CLIENT") {
    return res.status(403).json({ error: "Client access required" });
  }
  next();
}

async function findActiveEmployee(userId: string) {
  const profile = await prisma.employeeProfile.findUnique({
    where: { userId },
    select: { id: true, status: true },
  });
  if (!profile || profile.status === "INACTIVE") return null;
  return profile;
}

export async function requireEmployee(req: AuthRequest, res: Response, next: NextFunction) {
  if (req.user?.role !== "EMPLOYEE") {
    return res.status(403).json({ error: "Employee access required" });
  }
  const profile = await findActiveEmployee(req.user.userId);
  if (!profile) {
    return res.status(403).json({ error: "Your account has been deactivated" });
  }
  req.employeeProfileId = profile.id;
  next();
}

export async function requireStaff(req: AuthRequest, res: Response, next: NextFunction) {
  if (req.user?.role === "ADMIN") {
    return next();
  }
  if (req.user?.role === "EMPLOYEE") {
    const profile = await findActiveEmployee(req.user.userId);
    if (!profile) {
      return res.status(403).json({ error: "Your account has been deactivated" });
    }
    req.employeeProfileId = profile.id;
    return next();
  }
  return res.status(403).json({ error: "Staff access required" });
}