import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { setAuthProvider } from "./auth/AuthProvider";
import { localStrategy } from "./auth/localStrategy";
import { authRouter } from "./auth/routes";
import { requireCurrentUser } from "./lib/currentUser";
import { errorHandler } from "./lib/httpErrors";
import { employeesRouter } from "./routes/employees";
import { requestsRouter } from "./routes/requests";
import { invoicesRouter } from "./routes/invoices";
import { personalUseRouter } from "./routes/personalUse";

setAuthProvider(localStrategy);

export const app = express();

app.use(helmet());
app.use(cors({ origin: true, credentials: true }));
app.use(express.json());
app.use(cookieParser());

app.get("/api/health", (_req, res) => res.json({ ok: true }));

// Login flow — the only unauthenticated API surface (FR-015).
app.use("/api/auth", authRouter);

// Everything past here requires a valid session.
app.use("/api", requireCurrentUser);
app.use("/api/employees", employeesRouter);
app.use("/api/requests", requestsRouter);
app.use("/api/invoices", invoicesRouter);
app.use("/api", personalUseRouter);

app.use(errorHandler);

// Only listen when run directly — tests import `app` and drive it with Supertest.
if (require.main === module) {
  const port = Number(process.env.PORT) || 4000;
  app.listen(port, () => {
    console.log(`Taxi Management API listening on http://localhost:${port}`);
  });
}
