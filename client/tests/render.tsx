import type { ReactElement } from "react";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ThemeProvider } from "@mui/material/styles";
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider";
import { AdapterDayjs } from "@mui/x-date-pickers/AdapterDayjs";
import { theme } from "../src/theme";

export function renderWithProviders(ui: ReactElement, { route = "/" } = {}) {
  return render(
    <ThemeProvider theme={theme}>
      <LocalizationProvider dateAdapter={AdapterDayjs}>
        <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
      </LocalizationProvider>
    </ThemeProvider>,
  );
}
