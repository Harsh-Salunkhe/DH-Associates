-- AlterEnum
ALTER TYPE "ActivityAction" ADD VALUE 'DUE_DATE_CHANGED';

-- AlterTable
ALTER TABLE "ServiceRequest" ADD COLUMN     "completedAt" TIMESTAMP(3),
ADD COLUMN     "dueDate" DATE;
