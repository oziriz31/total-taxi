export type ReasonCode =
  | "A_OVERTIME"
  | "B_NIGHT_SHIFT"
  | "C_APPOINTMENT"
  | "D_COMPANY_EVENT"
  | "E_AIRPORT_TRANSFER"
  | "F_MEDICAL"
  | "G_EMERGENCY_WORK"
  | "H_EXCEPTIONAL_CASE";

export type RequestStatus =
  | "DRAFT"
  | "PENDING_APPROVAL"
  | "APPROVED"
  | "REJECTED"
  | "CANCELLED"
  | "BOOKED"
  | "COMPLETED"
  | "FLAGGED_FOR_REVIEW"
  | "PERSONAL_USE_CONFIRMED"
  | "CLEARED";

export interface DeclaredCondition {
  name: string;
  type: "boolean" | "number";
  label: string;
  min?: number;
}

export interface ReasonEligibility {
  dataVerifiable: Array<"noCompanyVehicle" | "noTransportAllowance">;
  declaredConditions: DeclaredCondition[];
}

export interface ReasonCodeMeta {
  code: ReasonCode;
  label: string;
  description: string;
  requiresDeclaration: boolean;
  requiresManComApprover: boolean;
  requiresWorkAttendanceClearance: boolean;
  eligibility: ReasonEligibility;
}

export interface Employee {
  id: string;
  name: string;
  position: string;
  department: string;
  email: string;
  managerId: string | null;
  isManCom: boolean;
  hasCompanyVehicle: boolean;
  hasTransportAllowance: boolean;
  manager?: { id: string; name: string } | null;
}

export interface TaxiBookingRequest {
  id: string;
  employeeId: string;
  employee?: Employee;
  positionSnapshot: string;
  departmentSnapshot: string;
  reasonCode: ReasonCode;
  justification: string | null;
  declarationConfirmed: boolean;
  eligibilityDeclarations: Record<string, unknown>;
  eligibilityShortfalls: string[];
  journeyFrom: string;
  journeyTo: string;
  travelDate: string;
  pickupTime: string;
  taxiContactNumber: string | null;
  status: RequestStatus;
  lateBooking: boolean;
  approverId: string | null;
  approver?: Employee | null;
  approvedAt: string | null;
  rejectionReason: string | null;
  workAttendanceClearedAt: string | null;
  workAttendanceClearedById: string | null;
  actualPickupAt: string | null;
  actualDropoffAt: string | null;
  personalUseFlag: boolean;
  sharedGroupId: string | null;
  submittedAt: string | null;
  createdAt: string;
  updatedAt: string;
  auditEvents?: AuditEvent[];
  notificationIntents?: NotificationIntent[];
  personalUseCharge?: PersonalUseCharge | null;
}

export type AuditEntityType = "REQUEST" | "INVOICE_BATCH" | "INVOICE_LINE" | "PERSONAL_USE_CHARGE";

export interface AuditEvent {
  id: string;
  entityType: AuditEntityType;
  entityId: string;
  requestId: string | null;
  actorId: string;
  action: string;
  fromStatus: RequestStatus | null;
  toStatus: RequestStatus | null;
  note: string | null;
  createdAt: string;
}

export interface NotificationIntent {
  id: string;
  event: string;
  requestId: string | null;
  batchId: string | null;
  recipientId: string;
  reason: string;
  createdAt: string;
  deliveredAt: string | null;
}

export interface PersonalUseCharge {
  id: string;
  requestId: string;
  employeeId: string;
  employee?: Employee;
  request?: TaxiBookingRequest;
  amount: number;
  recoveryMethod: "CASHIER_PAYMENT" | "SALARY_DEDUCTION";
  employeeConsentRef: string | null;
  status: "PENDING" | "RECOVERED";
  disciplinaryFlag: boolean;
  createdAt: string;
}

export interface InvoiceBatch {
  id: string;
  month: string;
  receivedAt: string;
  totalAmount: number;
  validatedByHRId: string | null;
  validatedBy?: Employee | null;
  validatedAt: string | null;
  escalatedToManCom: boolean;
  _count?: { lines: number };
  lines?: InvoiceLine[];
}

export interface InvoiceLine {
  id: string;
  batchId: string;
  vendorTripRef: string | null;
  date: string;
  fromLocation: string;
  toLocation: string;
  amount: number;
  waitingTimeCharge: number;
  matchedRequestId: string | null;
  matchedRequest?: TaxiBookingRequest | null;
  matchStatus: "MATCHED" | "UNMATCHED" | "DISPUTED";
  createdAt: string;
}
