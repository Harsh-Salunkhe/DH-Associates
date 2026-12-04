import prisma from "./prisma";
import { ActivityAction, Prisma } from "../../generated/prisma/client";

export function logActivity(
  actorId: string,
  action: ActivityAction,
  options: { serviceRequestId?: string; details?: Prisma.InputJsonValue } = {}
) {
  return prisma.activityLog.create({
    data: {
      actorId,
      action,
      serviceRequestId: options.serviceRequestId ?? null,
      details: options.details,
    },
  });
}