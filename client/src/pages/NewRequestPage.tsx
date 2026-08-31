import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import Box from "@mui/material/Box";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import Alert from "@mui/material/Alert";
import TextField from "@mui/material/TextField";
import MenuItem from "@mui/material/MenuItem";
import FormControlLabel from "@mui/material/FormControlLabel";
import Checkbox from "@mui/material/Checkbox";
import Button from "@mui/material/Button";
import { DatePicker } from "@mui/x-date-pickers/DatePicker";
import { TimePicker } from "@mui/x-date-pickers/TimePicker";
import dayjs from "dayjs";
import type { Dayjs } from "dayjs";
import { api } from "../api/client";
import { useFetch } from "../api/useFetch";
import { useAuth } from "../auth/AuthContext";
import type { ReasonCode, ReasonCodeMeta, TaxiBookingRequest } from "../api/types";

const DEFAULT_ORIGIN = "Head Office, Port Louis";
const DRAFT_KEY = "taxi.newRequestDraft";

interface FormState {
  reasonCode: ReasonCode | "";
  journeyFrom: string;
  journeyTo: string;
  travelDate: string | null; // ISO date, so it can be persisted
  pickupTime: string | null; // "HH:mm"
  declarationConfirmed: boolean;
  justification: string;
  declarations: Record<string, boolean | number>;
}

const emptyForm: FormState = {
  reasonCode: "",
  journeyFrom: DEFAULT_ORIGIN,
  journeyTo: "",
  travelDate: null,
  pickupTime: null,
  declarationConfirmed: false,
  justification: "",
  declarations: {},
};

function loadDraft(): FormState {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (raw) return { ...emptyForm, ...JSON.parse(raw) };
  } catch {
    /* ignore */
  }
  return emptyForm;
}

export function NewRequestPage() {
  const { currentEmployee } = useAuth();
  const navigate = useNavigate();
  const { data: reasonCodes } = useFetch(
    () => api.get<ReasonCodeMeta[]>("/requests/reason-codes"),
    [],
  );
  const [form, setForm] = useState<FormState>(loadDraft);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const selectedMeta = useMemo(
    () => reasonCodes?.find((r) => r.code === form.reasonCode),
    [reasonCodes, form.reasonCode],
  );

  // Autosave the draft (the target user is often filling this in on the way out
  // the door — docs/ui-ux-design-requirements.md §3).
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        localStorage.setItem(DRAFT_KEY, JSON.stringify(form));
      } catch {
        /* ignore */
      }
    }, 400);
    return () => clearTimeout(t);
  }, [form]);

  if (!currentEmployee) return <Typography>Loading…</Typography>;

  function setField<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function validateField(name: string, value: string) {
    setFieldErrors((e) => ({ ...e, [name]: value.trim() ? "" : "Required" }));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!form.reasonCode) return setError("Please select a reason for the taxi request.");
    if (selectedMeta?.requiresDeclaration && !form.declarationConfirmed) {
      return setError("You must confirm that all alternative transport options have been exhausted.");
    }
    if (!form.journeyFrom.trim() || !form.journeyTo.trim()) {
      return setError("Please enter both the from and to locations.");
    }
    if (!form.travelDate || !form.pickupTime) {
      return setError("Please select a travel date and pick-up time.");
    }

    setSubmitting(true);
    try {
      const created = await api.post<TaxiBookingRequest>("/requests", {
        reasonCode: form.reasonCode,
        declarationConfirmed: form.declarationConfirmed,
        justification: form.justification || undefined,
        journeyFrom: form.journeyFrom,
        journeyTo: form.journeyTo,
        travelDate: `${form.travelDate}T00:00:00`,
        pickupTime: `${form.travelDate}T${form.pickupTime}:00`,
        eligibilityDeclarations: form.declarations,
      });
      localStorage.removeItem(DRAFT_KEY);
      navigate(`/my-requests?highlight=${created.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create request");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Box sx={{ maxWidth: 640 }}>
      <Typography variant="h5" sx={{ mb: 2, fontWeight: 700 }}>
        Taxi Booking Form
      </Typography>

      {/* FR-013 — persistent, always visible on the form. */}
      <Alert severity="error" variant="filled" sx={{ mb: 3, fontWeight: 600 }} role="note">
        Taxi services are strictly for business use only. Personal use is prohibited.
      </Alert>

      <Paper variant="outlined" sx={{ p: 3 }}>
        <Box component="form" onSubmit={handleSubmit} noValidate>
          <Stack spacing={2.5}>
            <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
              <TextField label="Employee Name" value={currentEmployee.name} disabled fullWidth />
              <TextField label="Position" value={currentEmployee.position} disabled fullWidth />
            </Stack>
            <TextField label="Section / Dept." value={currentEmployee.department} disabled fullWidth />

            <TextField
              select
              label="Reason"
              value={form.reasonCode}
              onChange={(e) => setField("reasonCode", e.target.value as ReasonCode)}
              helperText={selectedMeta?.description ?? "Pick the reason that matches your trip"}
              required
              fullWidth
              aria-required
            >
              <MenuItem value="" disabled>
                {reasonCodes ? "Select a reason…" : "Loading reasons…"}
              </MenuItem>
              {reasonCodes?.map((r) => (
                <MenuItem key={r.code} value={r.code}>
                  {r.label}
                </MenuItem>
              ))}
            </TextField>

            {selectedMeta?.eligibility.declaredConditions.map((c) =>
              c.type === "boolean" ? (
                <FormControlLabel
                  key={c.name}
                  control={
                    <Checkbox
                      checked={Boolean(form.declarations[c.name])}
                      onChange={(e) =>
                        setField("declarations", { ...form.declarations, [c.name]: e.target.checked })
                      }
                    />
                  }
                  label={c.label}
                />
              ) : (
                <TextField
                  key={c.name}
                  type="number"
                  label={c.label}
                  value={form.declarations[c.name] ?? ""}
                  onChange={(e) =>
                    setField("declarations", { ...form.declarations, [c.name]: Number(e.target.value) })
                  }
                  helperText={c.min !== undefined ? `Policy expects at least ${c.min}` : undefined}
                  fullWidth
                />
              ),
            )}

            {selectedMeta?.code === "H_EXCEPTIONAL_CASE" && (
              <TextField
                label="Justification"
                value={form.justification}
                onChange={(e) => setField("justification", e.target.value)}
                multiline
                rows={3}
                required
                fullWidth
              />
            )}

            {selectedMeta?.requiresDeclaration && (
              <FormControlLabel
                control={
                  <Checkbox
                    checked={form.declarationConfirmed}
                    onChange={(e) => setField("declarationConfirmed", e.target.checked)}
                  />
                }
                label="I confirm that all alternative transport options have been exhausted prior to requesting a taxi."
              />
            )}

            <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
              <TextField
                label="From"
                value={form.journeyFrom}
                onChange={(e) => setField("journeyFrom", e.target.value)}
                onBlur={(e) => validateField("journeyFrom", e.target.value)}
                error={Boolean(fieldErrors.journeyFrom)}
                helperText={fieldErrors.journeyFrom}
                required
                fullWidth
              />
              <TextField
                label="To"
                value={form.journeyTo}
                onChange={(e) => setField("journeyTo", e.target.value)}
                onBlur={(e) => validateField("journeyTo", e.target.value)}
                error={Boolean(fieldErrors.journeyTo)}
                helperText={fieldErrors.journeyTo}
                required
                fullWidth
              />
            </Stack>

            <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
              <DatePicker
                label="Date"
                value={form.travelDate ? dayjs(form.travelDate) : null}
                onChange={(value: Dayjs | null) =>
                  setField("travelDate", value ? value.format("YYYY-MM-DD") : null)
                }
                slotProps={{ textField: { required: true, fullWidth: true } }}
              />
              <TimePicker
                label="Pick-up Time"
                ampm={false}
                value={form.pickupTime ? dayjs(`2000-01-01T${form.pickupTime}`) : null}
                onChange={(value: Dayjs | null) =>
                  setField("pickupTime", value ? value.format("HH:mm") : null)
                }
                slotProps={{ textField: { required: true, fullWidth: true } }}
              />
            </Stack>

            {selectedMeta?.requiresManComApprover && (
              <Alert severity="warning">
                This reason requires approval from a ManCom member
                {selectedMeta.requiresWorkAttendanceClearance
                  ? ". For emergency work, a ManCom member must also clear you to attend work before this can be submitted."
                  : "."}
              </Alert>
            )}

            {error && <Alert severity="error">{error}</Alert>}

            <Box>
              <Button type="submit" variant="contained" disabled={submitting} size="large">
                {submitting ? "Saving…" : "Save Draft"}
              </Button>
              <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
                Saved as a draft first — submit it for N+1 / ManCom approval from "My Requests".
                Your entries are kept on this device until you submit.
              </Typography>
            </Box>
          </Stack>
        </Box>
      </Paper>
    </Box>
  );
}
