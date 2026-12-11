import Drawer from './Drawer';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Konfirmasi tindakan destruktif dengan bahasa visual aplikasi. Tidak menutup
 * lewat klik luar atau Esc; hanya tombol eksplisit (Drawer sudah memerangkap
 * fokus dan memakai animasi buka/tutup).
 */
export default function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel = 'Batal',
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Drawer
      open={open}
      onClose={onCancel}
      eyebrow="Konfirmasi"
      title={title}
      widthClass="sm:w-[380px]"
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onCancel} className="btn btn-ghost">
            {cancelLabel}
          </button>
          <button type="button" onClick={onConfirm} className="btn btn-danger">
            {confirmLabel}
          </button>
        </div>
      }
    >
      <p className="text-[13px] leading-relaxed text-muted">{body}</p>
    </Drawer>
  );
}
