import { useEffect, useRef, type ReactNode } from 'react';
import { ModalShell } from './ModalShell';

interface ConfirmDialogProps {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  busyLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

// In-app replacement for window.confirm() on destructive actions. Focus starts on Cancel,
// so pressing Enter straight away never deletes anything.
export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  busyLabel = 'Deleting…',
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    cancelRef.current?.focus();
  }, []);

  return (
    <ModalShell title={title} onClose={busy ? () => {} : onCancel} maxWidthClass="max-w-md">
      <div className="text-sm text-gray-700">{children}</div>
      <div className="mt-6 flex justify-end gap-3">
        <button ref={cancelRef} type="button" onClick={onCancel} disabled={busy} className="btn-secondary-light">
          Cancel
        </button>
        <button type="button" onClick={onConfirm} disabled={busy} className="btn-danger disabled:opacity-50">
          {busy ? busyLabel : confirmLabel}
        </button>
      </div>
    </ModalShell>
  );
}
