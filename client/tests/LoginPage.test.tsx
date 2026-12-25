import { describe, expect, it, vi, beforeEach } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "./render";

const login = vi.fn().mockResolvedValue(undefined);
vi.mock("../src/auth/AuthContext", () => ({
  useAuth: () => ({ currentEmployee: null, roles: [], loading: false, login, logout: vi.fn() }),
}));

import { LoginPage } from "../src/pages/LoginPage";

describe("LoginPage", () => {
  beforeEach(() => login.mockClear());

  it("renders email + password fields and a submit button", () => {
    renderWithProviders(<LoginPage />);
    expect(screen.getByLabelText(/email/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/password/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /sign in/i })).toBeInTheDocument();
  });

  it("calls login on submit", async () => {
    renderWithProviders(<LoginPage />);
    await userEvent.type(screen.getByLabelText(/email/i), "jm@x.com");
    await userEvent.type(screen.getByLabelText(/password/i), "password123");
    await userEvent.click(screen.getByRole("button", { name: /sign in/i }));
    expect(login).toHaveBeenCalledWith("jm@x.com", "password123");
  });
});
