import request from "supertest";
import { describe, expect, it } from "vitest";
import { app } from "../../src/index";
import { makeEmployee, makeHR, makeManager, withPassword } from "../fixtures/seed";

describe("authentication (FR-015, SC-007)", () => {
  it("rejects an unauthenticated API call with 401", async () => {
    const res = await request(app).get("/api/requests?mine=true");
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "not authenticated" });
  });

  it("bad password and unknown email return an identical 401", async () => {
    const e = await makeEmployee({ email: "known@x.com" });
    await withPassword(e, "correct-horse-battery");

    const badPw = await request(app)
      .post("/api/auth/login")
      .send({ email: "known@x.com", password: "nope" });
    const unknown = await request(app)
      .post("/api/auth/login")
      .send({ email: "ghost@x.com", password: "nope" });

    expect(badPw.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(badPw.body).toEqual(unknown.body);
    expect(badPw.body).toEqual({ error: "invalid credentials" });
  });

  it("login sets a cookie, /me returns the employee, logout invalidates it", async () => {
    const mgr = await makeManager();
    const e = await makeEmployee({ managerId: mgr.id, email: "jm@x.com" });
    await withPassword(e, "password123");

    const agent = request.agent(app);

    const login = await agent
      .post("/api/auth/login")
      .send({ email: "jm@x.com", password: "password123" });
    expect(login.status).toBe(200);
    expect(String(login.headers["set-cookie"])).toContain("ttx_session");
    expect(login.body.roles).toContain("EMPLOYEE");

    const me = await agent.get("/api/auth/me");
    expect(me.status).toBe(200);
    expect(me.body.employee.email).toBe("jm@x.com");

    const out = await agent.post("/api/auth/logout");
    expect(out.status).toBe(204);

    const meAfter = await agent.get("/api/auth/me");
    expect(meAfter.status).toBe(401);
  });

  it("derives EMPLOYEE + MANCOM + HR roles for an HR manager", async () => {
    const hr = await makeHR({ email: "hr@x.com" });
    await withPassword(hr, "password123");

    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ email: "hr@x.com", password: "password123" });
    const me = await agent.get("/api/auth/me");

    expect(me.body.roles).toEqual(expect.arrayContaining(["EMPLOYEE", "MANCOM", "HR"]));
  });

  it("MANAGER role appears once the employee has a report", async () => {
    const mgr = await makeEmployee({ email: "mgr@x.com" });
    await makeEmployee({ managerId: mgr.id });
    await withPassword(mgr, "password123");

    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ email: "mgr@x.com", password: "password123" });
    const me = await agent.get("/api/auth/me");
    expect(me.body.roles).toContain("MANAGER");
  });
});
