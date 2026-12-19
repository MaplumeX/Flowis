import { SessionFormDialog } from "./SessionFormDialog";
import type { Tag } from "../types/focus";

interface BackfillSessionDialogProps {
  open: boolean;
  tags: Tag[];
  defaultDurationMin?: number;
  quickDurationsMin?: readonly number[];
  initialTagId?: string | null;
  now?: () => number;
  onSubmit: (
    startedAtMs: number,
    durationMin: number,
    tagId: string | null,
    note?: string | null
  ) => Promise<void>;
  onClose: () => void;
}

// Thin wrapper delegating to the unified create/edit form. See ADR 2026-12-19-focus-record-management.
export function BackfillSessionDialog({
  onSubmit,
  ...rest
}: BackfillSessionDialogProps) {
  return (
    <SessionFormDialog
      mode="create"
      {...rest}
      onCreate={(startedAtMs, durationMin, tagId, note) =>
        onSubmit(startedAtMs, durationMin, tagId, note)
      }
    />
  );
}
