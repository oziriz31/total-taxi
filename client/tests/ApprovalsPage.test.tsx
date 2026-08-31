import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithProviders } from "./render";

vi.mock("../src/auth/AuthContext", () => ({
  useAuth: () => ({
    currentEmployee: { id: "m1", name: "Priya", isManCom: false },
    roles: ["EMPLOYEE", "MANAGER"],
    loading: false,
  }),
}));

vi.mock("../src/api/useFetch", () => ({
  useFetch: () => ({ data: [], loading: false, error: null, reload: vi.fn() }),
}));

import { ApprovalsPage } from "../src/pages/ApprovalsPage";

describe("ApprovalsPage", () => {
  it("renders the heading and the empty pending state", () => {
    renderWithProviders(<ApprovalsPage />);
    expect(screen.getByRole("heading", { level: 5, name: "Approvals" })).toBeInTheDocument();
    expect(screen.getByText(/nothing pending your approval/i)).toBeInTheDocument();
  });
});
