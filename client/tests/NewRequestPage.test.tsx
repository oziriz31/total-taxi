import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithProviders } from "./render";

vi.mock("../src/auth/AuthContext", () => ({
  useAuth: () => ({
    currentEmployee: { id: "e1", name: "Jean Marie", position: "Agent", department: "Operations" },
    roles: ["EMPLOYEE"],
    loading: false,
  }),
}));

vi.mock("../src/api/useFetch", () => ({
  useFetch: () => ({ data: [], loading: false, error: null, reload: vi.fn() }),
}));

import { NewRequestPage } from "../src/pages/NewRequestPage";

describe("NewRequestPage", () => {
  it("shows the persistent 'business use only' banner (FR-013)", () => {
    renderWithProviders(<NewRequestPage />);
    expect(
      screen.getByText(/strictly for business use only\. personal use is prohibited/i),
    ).toBeInTheDocument();
  });

  it("renders the reason selector and a save button", () => {
    renderWithProviders(<NewRequestPage />);
    expect(screen.getByRole("combobox", { name: /reason/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /save draft/i })).toBeInTheDocument();
  });
});
