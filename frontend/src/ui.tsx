import {
  useLayoutEffect,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react';

const focusRing =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900';

export const linkClass = `rounded-sm font-medium text-slate-900 underline underline-offset-4 ${focusRing}`;

/** The button look, also used for links that act as a primary or secondary action. */
type ButtonVariant = 'primary' | 'secondary' | 'danger';

const BUTTON_LOOKS: Record<ButtonVariant, string> = {
  primary: 'bg-slate-900 text-white hover:bg-slate-700 disabled:bg-slate-500',
  secondary: 'border border-slate-300 bg-white text-slate-900 hover:bg-slate-100 disabled:text-slate-500',
  danger: 'bg-red-700 text-white hover:bg-red-800 disabled:bg-slate-500',
};

export function buttonClass(variant: ButtonVariant = 'primary'): string {
  const look = BUTTON_LOOKS[variant];
  return `inline-flex min-h-11 items-center justify-center rounded-md px-4 font-medium disabled:cursor-not-allowed ${look} ${focusRing}`;
}

export function Button({
  variant = 'primary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; ref?: Ref<HTMLButtonElement> }) {
  return <button className={`${buttonClass(variant)} ${className}`} {...props} />;
}

/**
 * Opens a <dialog> as a modal once it mounts, then calls `onOpened` (e.g. to move focus).
 * jsdom has no showModal, so tests fall back to the `open` attribute.
 */
export function useModalDialog(dialogRef: RefObject<HTMLDialogElement | null>, onOpened?: () => void) {
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    onOpened?.();
    // Runs once, when the dialog mounts.
  }, []);
}

export function Field({
  label,
  error,
  ...input
}: { label: string; error?: string; ref?: Ref<HTMLInputElement> } & InputHTMLAttributes<HTMLInputElement>) {
  const id = input.id ?? input.name;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [input['aria-describedby'], errorId].filter(Boolean).join(' ') || undefined;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="font-medium text-slate-900">
        {label}
      </label>
      <input
        id={id}
        className={`min-h-11 w-full min-w-0 rounded-md border bg-white px-3 text-slate-900 ${
          error ? 'border-red-700' : 'border-slate-300'
        } ${focusRing}`}
        {...input}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
      />
      {error && (
        <p id={errorId} className="text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

export function ErrorMessage({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="rounded-md border border-red-700 bg-white p-3 text-red-700">
      {children}
    </div>
  );
}

export function StatusMessage({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="rounded-md border border-slate-300 bg-slate-50 p-3 text-slate-900">
      {children}
    </p>
  );
}
