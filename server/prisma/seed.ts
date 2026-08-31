import { PrismaClient } from "@prisma/client";
import argon2 from "argon2";

const prisma = new PrismaClient();

// Dev-only password for every seeded account. Never used outside local dev.
const DEV_PASSWORD = "password123";

async function main() {
  await prisma.notificationIntent.deleteMany();
  await prisma.auditEvent.deleteMany();
  await prisma.personalUseCharge.deleteMany();
  await prisma.taxiVendorInvoiceLine.deleteMany();
  await prisma.taxiVendorInvoiceBatch.deleteMany();
  await prisma.taxiBookingRequest.deleteMany();
  await prisma.session.deleteMany();
  await prisma.authAccount.deleteMany();
  await prisma.employee.deleteMany();

  const passwordHash = await argon2.hash(DEV_PASSWORD, { type: argon2.argon2id });

  async function makeEmployee(data: Parameters<typeof prisma.employee.create>[0]["data"]) {
    const employee = await prisma.employee.create({ data });
    await prisma.authAccount.create({
      data: { employeeId: employee.id, email: employee.email, passwordHash },
    });
    return employee;
  }

  const carine = await makeEmployee({
    name: "Carine Miremont",
    position: "Managing Director",
    department: "Executive",
    email: "carine.miremont@totalenergies.mu",
    isManCom: true,
    hasCompanyVehicle: true,
  });

  const hrManager = await makeEmployee({
    name: "Kammal Baboo",
    position: "HR Manager",
    department: "Human Resources",
    email: "kammal.baboo@totalenergies.mu",
    isManCom: true,
    isHR: true,
    managerId: carine.id,
    hasCompanyVehicle: true,
  });

  const opsManager = await makeEmployee({
    name: "Priya Ramsamy",
    position: "Operations Manager",
    department: "Operations",
    email: "priya.ramsamy@totalenergies.mu",
    managerId: carine.id,
    hasCompanyVehicle: true,
  });

  await makeEmployee({
    name: "Jean Marie",
    position: "Customer Service Agent",
    department: "Operations",
    email: "jean.marie@totalenergies.mu",
    managerId: opsManager.id,
    hasCompanyVehicle: false,
    hasTransportAllowance: false,
  });

  await makeEmployee({
    name: "Ashwina Gopal",
    position: "Accounts Clerk",
    department: "Finance",
    email: "ashwina.gopal@totalenergies.mu",
    managerId: hrManager.id,
    hasCompanyVehicle: false,
    hasTransportAllowance: false,
  });

  console.log(`Seeded ${await prisma.employee.count()} employees (dev password: "${DEV_PASSWORD}").`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
