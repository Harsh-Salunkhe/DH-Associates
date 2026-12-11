import prisma from "./prisma";
import { Prisma, Frequency } from "../../generated/prisma/client";

const MONTHS_PER_PERIOD: Record<Frequency, number> = {
  MONTHLY: 1,
  QUARTERLY: 3,
  YEARLY: 12,
};

function monthIndex(d: Date) {
  return d.getUTCFullYear() * 12 + d.getUTCMonth();
}

function fromMonthIndex(i: number) {
  return new Date(Date.UTC(Math.floor(i / 12), i % 12, 1));
}

function todayInIndia() {
  return new Date(Date.now() + 5.5 * 60 * 60 * 1000);
}

export function dueDateFor(periodStart: Date, dueDay: number) {
  const y = periodStart.getUTCFullYear();
  const m = periodStart.getUTCMonth();
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(dueDay, lastDay)));
}

export function currentPeriodStart(frequency: Frequency, startDate: Date): Date | null {
  const step = MONTHS_PER_PERIOD[frequency];
  const start = monthIndex(startDate);
  const now = monthIndex(todayInIndia());
  if (now < start) return null;
  const periodsPassed = Math.floor((now - start) / step);
  return fromMonthIndex(start + periodsPassed * step);
}

export async function generateRecurringTasks() {
  const plans = await prisma.recurringService.findMany({ where: { isActive: true } });
  let created = 0;

  for (const plan of plans) {
    const periodStart = currentPeriodStart(plan.frequency, plan.startDate);
    if (!periodStart) continue;

    try {
      await prisma.serviceRequest.create({
        data: {
          clientId: plan.clientId,
          serviceId: plan.serviceId,
          notes: plan.notes,
          recurringServiceId: plan.id,
          periodStart,
          dueDate: dueDateFor(periodStart, plan.dueDay),
        },
      });
      created++;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        continue;
      }
      console.error(`Recurring: failed for plan ${plan.id}`, error);
    }
  }

  if (created > 0) console.log(`Recurring: created ${created} task(s)`);
  return created;
}