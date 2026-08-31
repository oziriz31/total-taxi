import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithProviders } from "./render";

vi.mock("../src/auth/AuthContext", () => ({
  useAuth: () => ({
    currentEmployee: { id: "e1", name: "Jean Marie" },
    roles: ["EMPLOYEE"],
    loading: false,
  }),
}));

vi.mock("../src/api/useFetch", () => ({
  useFetch: () => ({ data: [], loading: false, error: null, reload: vi.fn() }),
}));

import { MyRequestsPage } from "../src/pages/MyRequestsPage";

describe("MyRequestsPage", () => {
  it("renders the heading and an actionable empty state", () => {
    renderWithProviders(<MyRequestsPage />);
    expect(screen.getByRole("heading", { name: /my taxi requests/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /create your first request/i })).toBeInTheDocument();
  });
});
