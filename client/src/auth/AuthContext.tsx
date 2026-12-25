import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { api, ApiError, setUnauthorizedHandler } from "../api/client";
import type { Employee } from "../api/types";

export type Role = "EMPLOYEE" | "MANAGER" | "MANCOM" | "HR";

interface Me {
  employee: Employee;
  roles: Role[];
}

interface AuthContextValue {
  currentEmployee: Employee | null;
  roles: Role[];
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      setMe(await api.get<Me>("/auth/me"));
    } catch {
      setMe(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => setMe(null));
    void refresh();
    return () => setUnauthorizedHandler(null);
  }, [refresh]);

  const login = useCallback(async (email: string, password: string) => {
    try {
      const result = await api.post<Me>("/auth/login", { email, password });
      setMe(result);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        throw new Error("Incorrect email or password.");
      }
      if (err instanceof ApiError && err.status === 429) {
        throw new Error("Too many attempts. Please wait a few minutes and try again.");
      }
      throw err;
    }
  }, []);

  const logout = useCallback(async () => {
    await api.post("/auth/logout").catch(() => undefined);
    setMe(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        currentEmployee: me?.employee ?? null,
        roles: me?.roles ?? [],
        loading,
        login,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}
