import argon2 from "argon2";
import type { Employee, Prisma, TaxiBookingRequest } from "@prisma/client";
import { prisma } from "../setup";

let seq = 0;
const uid = () => `${Date.now().toString(36)}-${seq++}`;

type EmpOverrides = Partial<Prisma.EmployeeUncheckedCreateInput>;

export async function makeEmployee(overrides: EmpOverrides = {}): Promise<Employee> {
  const n = uid();
  return prisma.employee.create({
    data: {
      name: `Employee ${n}`,
      position: "Customer Service Agent",
      department: "Operations",
      email: `emp-${n}@example.com`,
      ...overrides,
    },
  });
}

export async function makeManager(overrides: EmpOverrides = {}): Promise<Employee> {
  return makeEmployee({ position: "Operations Manager", ...overrides });
}

export async function makeManCom(overrides: EmpOverrides = {}): Promise<Employee> {
  return makeEmployee({ position: "ManCom Member", isManCom: true, ...overrides });
}

export async function makeHR(overrides: EmpOverrides = {}): Promise<Employee> {
  return makeEmployee({
    position: "HR Manager",
    department: "Human Resources",
    isHR: true,
    isManCom: true,
    ...overrides,
  });
}

/** Give an employee an AuthAccount so they can log in via the API. */
export async function withPassword(employee: Employee, password = "password123") {
  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  await prisma.authAccount.create({
    data: { employeeId: employee.id, email: employee.email, passwordHash },
  });
  return { employee, password };
}

type ReqOverrides = Partial<Prisma.TaxiBookingRequestUncheckedCreateInput>;

export async function makeRequest(
  employee: Employee,
  overrides: ReqOverrides = {},
): Promise<TaxiBookingRequest> {
  return prisma.taxiBookingRequest.create({
    data: {
      employeeId: employee.id,
      positionSnapshot: employee.position,
      departmentSnapshot: employee.department,
      reasonCode: "A_OVERTIME",
      declarationConfirmed: true,
      journeyFrom: "Head Office, Port Louis",
      journeyTo: "Quatre Bornes",
      travelDate: new Date("2026-09-02T00:00:00.000Z"),
      pickupTime: new Date("2026-09-02T19:00:00.000Z"),
      ...overrides,
    },
  });
}

/** Absolute path to a fixture file. */
export function fixturePath(name: string): string {
  return require("node:path").join(__dirname, name);
}
