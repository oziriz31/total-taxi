import { useState } from "react";
import Button from "@mui/material/Button";
import Box from "@mui/material/Box";
import { api } from "../api/client";
import type { TaxiBookingRequest } from "../api/types";
import { HistoryTimeline } from "./HistoryTimeline";

// Lazy-loads a request's audit trail on first expand (the list endpoints do not
// embed audit events).
export function RequestHistory({ requestId }: { requestId: string }) {
  const [detail, setDetail] = useState<TaxiBookingRequest | null>(null);
  const [loading, setLoading] = useState(false);

  if (detail) return <HistoryTimeline events={detail.auditEvents ?? []} />;

  return (
    <Box sx={{ mt: 1 }}>
      <Button
        size="small"
        color="inherit"
        disabled={loading}
        onClick={async () => {
          setLoading(true);
          try {
            setDetail(await api.get<TaxiBookingRequest>(`/requests/${requestId}`));
          } finally {
            setLoading(false);
          }
        }}
      >
        {loading ? "Loading history…" : "Show history"}
      </Button>
    </Box>
  );
}
