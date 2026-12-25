import { useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import AppBar from "@mui/material/AppBar";
import Toolbar from "@mui/material/Toolbar";
import Box from "@mui/material/Box";
import Container from "@mui/material/Container";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import Badge from "@mui/material/Badge";
import IconButton from "@mui/material/IconButton";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import MenuIcon from "@mui/icons-material/Menu";
import LocalTaxiIcon from "@mui/icons-material/LocalTaxi";
import LogoutIcon from "@mui/icons-material/Logout";
import { useAuth } from "../auth/AuthContext";
import { api } from "../api/client";
import { useFetch } from "../api/useFetch";
import type { TaxiBookingRequest } from "../api/types";

const NAV_ITEMS = [
  { to: "/new-request", label: "New Request" },
  { to: "/my-requests", label: "My Requests" },
  { to: "/approvals", label: "Approvals" },
  { to: "/hr", label: "HR Monitoring" },
];

export function Layout() {
  const { currentEmployee, roles, logout } = useAuth();
  const navigate = useNavigate();
  const [menuAnchor, setMenuAnchor] = useState<null | HTMLElement>(null);

  const { data: pending } = useFetch(
    () => (currentEmployee ? api.get<TaxiBookingRequest[]>("/requests?forApproval=true") : Promise.resolve(null)),
    [currentEmployee?.id],
  );
  const pendingCount = pending?.length ?? 0;

  async function handleLogout() {
    await logout();
    navigate("/login", { replace: true });
  }

  return (
    <Box sx={{ minHeight: "100vh", bgcolor: "background.default" }}>
      <AppBar position="static" color="inherit" elevation={0} sx={{ borderBottom: 1, borderColor: "divider" }}>
        <Toolbar sx={{ gap: 2 }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
            <LocalTaxiIcon color="primary" />
            <Typography variant="h6" color="primary" sx={{ fontWeight: 700 }}>
              TotalTaxi
            </Typography>
          </Box>

          {/* Wide nav */}
          <Box sx={{ display: { xs: "none", md: "flex" }, gap: 0.5, flexGrow: 1 }}>
            {NAV_ITEMS.map((item) => (
              <Button
                key={item.to}
                component={NavLink}
                to={item.to}
                sx={{ "&.active": { bgcolor: "primary.main", color: "primary.contrastText" } }}
              >
                {item.label === "Approvals" && pendingCount > 0 ? (
                  <Badge badgeContent={pendingCount} color="error" sx={{ "& .MuiBadge-badge": { right: -10, top: 2 } }}>
                    {item.label}
                  </Badge>
                ) : (
                  item.label
                )}
              </Button>
            ))}
          </Box>

          {/* Narrow nav */}
          <Box sx={{ display: { xs: "flex", md: "none" }, flexGrow: 1 }}>
            <IconButton aria-label="Open navigation" onClick={(e) => setMenuAnchor(e.currentTarget)}>
              <Badge badgeContent={pendingCount} color="error" invisible={pendingCount === 0}>
                <MenuIcon />
              </Badge>
            </IconButton>
            <Menu anchorEl={menuAnchor} open={Boolean(menuAnchor)} onClose={() => setMenuAnchor(null)}>
              {NAV_ITEMS.map((item) => (
                <MenuItem
                  key={item.to}
                  component={NavLink}
                  to={item.to}
                  onClick={() => setMenuAnchor(null)}
                >
                  {item.label}
                  {item.label === "Approvals" && pendingCount > 0 ? ` (${pendingCount})` : ""}
                </MenuItem>
              ))}
            </Menu>
          </Box>

          <Box sx={{ textAlign: "right", mr: 1 }}>
            <Typography variant="body2" sx={{ fontWeight: 600, lineHeight: 1.2 }}>
              {currentEmployee?.name}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {roles.filter((r) => r !== "EMPLOYEE").join(" · ") || "Employee"}
            </Typography>
          </Box>
          <IconButton aria-label="Sign out" onClick={handleLogout} title="Sign out">
            <LogoutIcon />
          </IconButton>
        </Toolbar>
      </AppBar>

      <Container maxWidth="lg" sx={{ py: 4 }}>
        <Outlet />
      </Container>
    </Box>
  );
}
