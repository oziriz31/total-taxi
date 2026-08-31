import { useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import type { AuditEvent } from "../api/types";
import { formatDate, formatTime } from "../lib/format";

const ACTION_LABELS: Record<string, string> = {
  SUBMIT: "Submitted",
  APPROVE: "Approved",
  REJECT: "Rejected",
  CANCEL: "Cancelled",
  BOOK: "Booked",
  COMPLETE: "Completed",
  FLAG_FOR_REVIEW: "Flagged for review",
  CLEAR_REVIEW: "Cleared",
  CONFIRM_PERSONAL_USE: "Personal use confirmed",
  WORK_ATTENDANCE_CLEARED: "Work-attendance cleared",
};

// The digital replacement for the paper form's wet-signature trail
// (docs/ui-ux-design-requirements.md §4). Collapsed by default.
export function HistoryTimeline({ events }: { events: AuditEvent[] }) {
  const [open, setOpen] = useState(false);
  if (!events || events.length === 0) return null;

  return (
    <Box sx={{ mt: 1.5 }}>
      <Button
        size="small"
        color="inherit"
        onClick={() => setOpen((v) => !v)}
        startIcon={open ? <ExpandLessIcon /> : <ExpandMoreIcon />}
        aria-expanded={open}
      >
        History ({events.length})
      </Button>
      {open && (
        <Box component="ol" sx={{ listStyle: "none", pl: 0, m: 0, mt: 1 }}>
          {events.map((e) => (
            <Box
              component="li"
              key={e.id}
              sx={{ display: "flex", gap: 1.5, py: 0.5, borderLeft: 2, borderColor: "divider", pl: 1.5 }}
            >
              <Typography variant="body2" sx={{ fontWeight: 600, minWidth: 160 }}>
                {ACTION_LABELS[e.action] ?? e.action}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {formatDate(e.createdAt)} {formatTime(e.createdAt)}
                {e.note ? ` — ${e.note}` : ""}
              </Typography>
            </Box>
          ))}
        </Box>
      )}
    </Box>
  );
}
