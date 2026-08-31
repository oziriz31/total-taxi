import request from "supertest";
import type { Employee } from "@prisma/client";
import { app } from "../../src/index";
import { withPassword } from "./seed";

/** Create a login for `employee` and return a supertest agent with its session cookie. */
export async function loginAs(employee: Employee, password = "password123") {
  await withPassword(employee, password);
  const agent = request.agent(app);
  const res = await agent
    .post("/api/auth/login")
    .send({ email: employee.email, password });
  if (res.status !== 200) {
    throw new Error(`login failed for ${employee.email}: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return agent;
}
