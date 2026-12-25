import Stepper from "@mui/material/Stepper";
import Step from "@mui/material/Step";
import StepLabel from "@mui/material/StepLabel";
import Chip from "@mui/material/Chip";
import type { RequestStatus } from "../api/types";

const HAPPY_PATH: RequestStatus[] = ["DRAFT", "PENDING_APPROVAL", "APPROVED", "BOOKED", "COMPLETED"];
const LABELS: Record<RequestStatus, string> = {
  DRAFT: "Draft",
  PENDING_APPROVAL: "Submitted",
  APPROVED: "Approved",
  BOOKED: "Booked",
  COMPLETED: "Completed",
  REJECTED: "Rejected",
  CANCELLED: "Cancelled",
  FLAGGED_FOR_REVIEW: "Flagged",
  PERSONAL_USE_CONFIRMED: "Personal use",
  CLEARED: "Cleared",
};

// A horizontal progress indicator so an employee can see at a glance WHERE a
// request is, not just its current label (docs/ui-ux-design-requirements.md §4).
export function StatusStepper({ status }: { status: RequestStatus }) {
  const offPath = !HAPPY_PATH.includes(status);
  if (offPath) {
    return (
      <Chip
        size="small"
        color={status === "COMPLETED" || status === "CLEARED" ? "success" : "error"}
        label={LABELS[status]}
      />
    );
  }
  const activeIndex = HAPPY_PATH.indexOf(status);
  return (
    <Stepper activeStep={activeIndex} alternativeLabel sx={{ mt: 1 }}>
      {HAPPY_PATH.map((s) => (
        <Step key={s} completed={HAPPY_PATH.indexOf(s) < activeIndex}>
          <StepLabel>{LABELS[s]}</StepLabel>
        </Step>
      ))}
    </Stepper>
  );
}
