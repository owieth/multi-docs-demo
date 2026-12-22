import { AlertDialog } from '@base-ui/react/alert-dialog';
import { RefObject, useRef } from 'react';

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
  confirmFocusRef: RefObject<HTMLElement | null>;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  onConfirm,
  confirmFocusRef,
}: ConfirmDialogProps) {
  const confirmedRef = useRef(false);

  function handleOpenChange(nextOpen: boolean) {
    confirmedRef.current = false;
    onOpenChange(nextOpen);
  }

  function handleConfirm() {
    confirmedRef.current = true;
    onConfirm();
    onOpenChange(false);
  }

  // The button that opened the dialog may be disabled after confirming
  function getFinalFocus() {
    return confirmedRef.current ? confirmFocusRef.current : true;
  }

  return (
    <AlertDialog.Root open={open} onOpenChange={handleOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="fixed inset-0 z-40 bg-black/40" />
        <AlertDialog.Popup
          finalFocus={getFinalFocus}
          className="fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-lg border border-zinc-200 bg-white p-6 shadow-lg"
        >
          <AlertDialog.Title className="text-base font-semibold text-balance text-zinc-900">
            {title}
          </AlertDialog.Title>
          <AlertDialog.Description className="mt-2 text-sm text-pretty text-zinc-600">
            {description}
          </AlertDialog.Description>
          <div className="mt-6 flex flex-wrap justify-end gap-3">
            <AlertDialog.Close className="rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-50">
              Cancel
            </AlertDialog.Close>
            <button
              type="button"
              onClick={handleConfirm}
              className="rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-700"
            >
              {confirmLabel}
            </button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
