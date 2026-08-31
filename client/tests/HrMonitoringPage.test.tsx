import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithProviders } from "./render";

vi.mock("../src/auth/AuthContext", () => ({
  useAuth: () => ({
    currentEmployee: { id: "hr1", name: "Kammal", isHR: true, isManCom: true },
    roles: ["EMPLOYEE", "MANCOM", "HR"],
    loading: false,
  }),
}));

vi.mock("../src/api/useFetch", () => ({
  useFetch: () => ({ data: [], loading: false, error: null, reload: vi.fn() }),
}));

import { HrMonitoringPage } from "../src/pages/HrMonitoringPage";

describe("HrMonitoringPage", () => {
  it("renders the reconciliation heading and the batch-creation control", () => {
    renderWithProviders(<HrMonitoringPage />);
    expect(screen.getByRole("heading", { name: /hr monitoring/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /create batch/i })).toBeInTheDocument();
  });

  it("shows the vendor-invoice-batches section", () => {
    renderWithProviders(<HrMonitoringPage />);
    expect(screen.getByText(/vendor invoice batches/i)).toBeInTheDocument();
  });
});
