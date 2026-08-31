-- CreateEnum
CREATE TYPE "ReasonCode" AS ENUM ('A_OVERTIME', 'B_NIGHT_SHIFT', 'C_APPOINTMENT', 'D_COMPANY_EVENT', 'E_AIRPORT_TRANSFER', 'F_MEDICAL', 'G_EMERGENCY_WORK', 'H_EXCEPTIONAL_CASE');

-- CreateEnum
CREATE TYPE "RequestStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CANCELLED', 'BOOKED', 'COMPLETED', 'FLAGGED_FOR_REVIEW', 'PERSONAL_USE_CONFIRMED', 'CLEARED');

-- CreateEnum
CREATE TYPE "RecoveryMethod" AS ENUM ('CASHIER_PAYMENT', 'SALARY_DEDUCTION');

-- CreateEnum
CREATE TYPE "ChargeStatus" AS ENUM ('PENDING', 'RECOVERED');

-- CreateEnum
CREATE TYPE "MatchStatus" AS ENUM ('MATCHED', 'UNMATCHED', 'DISPUTED');

-- CreateEnum
CREATE TYPE "NotificationEvent" AS ENUM ('REQUEST_SUBMITTED', 'APPROVAL_DEADLINE_APPROACHING', 'REQUEST_APPROVED', 'REQUEST_REJECTED', 'PERSONAL_USE_CHARGE_RAISED', 'INVOICE_LINES_UNMATCHED');

-- CreateEnum
CREATE TYPE "AuditEntityType" AS ENUM ('REQUEST', 'INVOICE_BATCH', 'INVOICE_LINE', 'PERSONAL_USE_CHARGE');

-- CreateTable
CREATE TABLE "Employee" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "managerId" TEXT,
    "isManCom" BOOLEAN NOT NULL DEFAULT false,
    "isHR" BOOLEAN NOT NULL DEFAULT false,
    "hasCompanyVehicle" BOOLEAN NOT NULL DEFAULT false,
    "hasTransportAllowance" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Employee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuthAccount" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "disabledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AuthAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaxiBookingRequest" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "positionSnapshot" TEXT NOT NULL,
    "departmentSnapshot" TEXT NOT NULL,
    "reasonCode" "ReasonCode" NOT NULL,
    "justification" TEXT,
    "declarationConfirmed" BOOLEAN NOT NULL DEFAULT false,
    "eligibilityDeclarations" JSONB NOT NULL DEFAULT '{}',
    "eligibilityShortfalls" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "journeyFrom" TEXT NOT NULL,
    "journeyTo" TEXT NOT NULL,
    "travelDate" TIMESTAMP(3) NOT NULL,
    "pickupTime" TIMESTAMP(3) NOT NULL,
    "taxiContactNumber" TEXT,
    "status" "RequestStatus" NOT NULL DEFAULT 'DRAFT',
    "lateBooking" BOOLEAN NOT NULL DEFAULT false,
    "approverId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "rejectionReason" TEXT,
    "workAttendanceClearedAt" TIMESTAMP(3),
    "workAttendanceClearedById" TEXT,
    "actualPickupAt" TIMESTAMP(3),
    "actualDropoffAt" TIMESTAMP(3),
    "personalUseFlag" BOOLEAN NOT NULL DEFAULT false,
    "sharedGroupId" TEXT,
    "submittedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TaxiBookingRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaxiVendorInvoiceBatch" (
    "id" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "totalAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "validatedByHRId" TEXT,
    "validatedAt" TIMESTAMP(3),
    "escalatedToManCom" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "TaxiVendorInvoiceBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaxiVendorInvoiceLine" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "vendorTripRef" TEXT,
    "date" TIMESTAMP(3) NOT NULL,
    "fromLocation" TEXT NOT NULL,
    "toLocation" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "waitingTimeCharge" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "matchedRequestId" TEXT,
    "matchStatus" "MatchStatus" NOT NULL DEFAULT 'UNMATCHED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TaxiVendorInvoiceLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PersonalUseCharge" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "recoveryMethod" "RecoveryMethod" NOT NULL,
    "employeeConsentRef" TEXT,
    "status" "ChargeStatus" NOT NULL DEFAULT 'PENDING',
    "disciplinaryFlag" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PersonalUseCharge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditEvent" (
    "id" TEXT NOT NULL,
    "entityType" "AuditEntityType" NOT NULL,
    "entityId" TEXT NOT NULL,
    "requestId" TEXT,
    "actorId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "fromStatus" "RequestStatus",
    "toStatus" "RequestStatus",
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationIntent" (
    "id" TEXT NOT NULL,
    "event" "NotificationEvent" NOT NULL,
    "requestId" TEXT,
    "batchId" TEXT,
    "recipientId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deliveredAt" TIMESTAMP(3),

    CONSTRAINT "NotificationIntent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Employee_email_key" ON "Employee"("email");

-- CreateIndex
CREATE UNIQUE INDEX "AuthAccount_employeeId_key" ON "AuthAccount"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "AuthAccount_email_key" ON "AuthAccount"("email");

-- CreateIndex
CREATE INDEX "Session_employeeId_idx" ON "Session"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "PersonalUseCharge_requestId_key" ON "PersonalUseCharge"("requestId");

-- CreateIndex
CREATE INDEX "AuditEvent_entityType_entityId_idx" ON "AuditEvent"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "NotificationIntent_recipientId_idx" ON "NotificationIntent"("recipientId");

-- CreateIndex
CREATE INDEX "NotificationIntent_event_idx" ON "NotificationIntent"("event");

-- AddForeignKey
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuthAccount" ADD CONSTRAINT "AuthAccount_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxiBookingRequest" ADD CONSTRAINT "TaxiBookingRequest_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxiBookingRequest" ADD CONSTRAINT "TaxiBookingRequest_approverId_fkey" FOREIGN KEY ("approverId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxiVendorInvoiceBatch" ADD CONSTRAINT "TaxiVendorInvoiceBatch_validatedByHRId_fkey" FOREIGN KEY ("validatedByHRId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxiVendorInvoiceLine" ADD CONSTRAINT "TaxiVendorInvoiceLine_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "TaxiVendorInvoiceBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxiVendorInvoiceLine" ADD CONSTRAINT "TaxiVendorInvoiceLine_matchedRequestId_fkey" FOREIGN KEY ("matchedRequestId") REFERENCES "TaxiBookingRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonalUseCharge" ADD CONSTRAINT "PersonalUseCharge_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "TaxiBookingRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonalUseCharge" ADD CONSTRAINT "PersonalUseCharge_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "TaxiBookingRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationIntent" ADD CONSTRAINT "NotificationIntent_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "TaxiBookingRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationIntent" ADD CONSTRAINT "NotificationIntent_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

