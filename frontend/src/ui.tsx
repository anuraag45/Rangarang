import { CircleHelp, CircleCheck, Info, TriangleAlert } from 'lucide-react';
import {
  useLayoutEffect,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react';
import { dateParts } from './format';

export const focusRing =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900';

export const linkClass = `rounded-sm font-semibold text-ink-900 underline decoration-ink-400 underline-offset-4 hover:decoration-ink-900 ${focusRing}`;

/** The button look, also used for links that act as a primary or secondary action. */
type ButtonVariant = 'primary' | 'ink' | 'secondary' | 'danger' | 'dangerQuiet';

const BUTTON_LOOKS: Record<ButtonVariant, string> = {
  /** The main action on a screen: Book, Confirm booking, Create event. */
  primary: 'bg-marigold-400 text-ink-900 hover:bg-marigold-500',
  ink: 'bg-ink-900 text-paper hover:bg-ink-600',
  secondary: 'border border-ink-400 bg-paper text-ink-900 hover:border-ink-900 hover:bg-page',
  danger: 'bg-sindoor-700 text-paper hover:bg-[#8f1e18]',
  /** A destructive action that opens a confirmation first. */
  dangerQuiet: 'border border-[#e3b4b0] bg-paper text-sindoor-700 hover:border-sindoor-700 hover:bg-sindoor-50',
};

export function buttonClass(variant: ButtonVariant = 'primary'): string {
  const look = BUTTON_LOOKS[variant];
  return `inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] px-4 font-semibold whitespace-nowrap transition-colors duration-100 active:translate-y-px disabled:cursor-not-allowed disabled:border-transparent disabled:bg-ink-100 disabled:text-ink-500 ${look} ${focusRing}`;
}

export function Button({
  variant = 'primary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; ref?: Ref<HTMLButtonElement> }) {
  return <button className={`${buttonClass(variant)} ${className}`} {...props} />;
}

/** The modal frame shared by every dialog: centred, scroll-safe, with the 160ms entrance. */
export const dialogClass =
  'dialog-enter m-auto max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] overflow-hidden rounded-[18px] border-0 bg-paper p-0 text-ink-900 backdrop:bg-ink-900/60';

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

export const inputClass = `min-h-11 w-full min-w-0 rounded-[10px] border bg-paper px-3 text-ink-900 placeholder:text-ink-500 disabled:bg-page disabled:text-ink-500 ${focusRing}`;

/**
 * A labelled input. A hint describes the field until there's an error; the error then replaces
 * it, so the field's description is exactly the message to act on.
 */
export function Field({
  label,
  error,
  hint,
  leading,
  inputClassName = '',
  className = '',
  ...input
}: {
  label: string;
  error?: string;
  hint?: ReactNode;
  /** Decoration inside the start of the input, such as a search icon or currency sign. */
  leading?: ReactNode;
  inputClassName?: string;
  ref?: Ref<HTMLInputElement>;
} & InputHTMLAttributes<HTMLInputElement>) {
  const id = input.id ?? input.name;
  const errorId = error ? `${id}-error` : undefined;
  const hintId = hint && !error ? `${id}-hint` : undefined;
  const describedBy = (error ? [errorId] : [input['aria-describedby'], hintId]).filter(Boolean).join(' ') || undefined;
  return (
    <div className={`flex min-w-0 flex-col gap-1.5 ${className}`}>
      <label htmlFor={id} className="text-sm font-semibold text-ink-900">
        {label}
      </label>
      <div className="relative">
        {leading && (
          <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-ink-500">
            {leading}
          </span>
        )}
        <input
          id={id}
          className={`${inputClass} ${error ? 'border-sindoor-700 ring-1 ring-sindoor-700' : 'border-ink-400'} ${leading ? 'pl-10' : ''} ${inputClassName}`}
          {...input}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
        />
      </div>
      {error ? (
        <p id={errorId} className="text-sm font-medium text-sindoor-700">
          {error}
        </p>
      ) : (
        hint && (
          <p id={hintId} className="text-sm text-ink-600">
            {hint}
          </p>
        )
      )}
    </div>
  );
}

/**
 * An alert. `unknown` is for outcomes that may or may not have happened (a lost response),
 * so it reads as a question to check rather than a refusal.
 */
export function ErrorMessage({ children, tone = 'error' }: { children: ReactNode; tone?: 'error' | 'unknown' }) {
  const look = tone === 'unknown' ? 'border-haldi-800 bg-haldi-50 text-haldi-800' : 'border-sindoor-700 bg-sindoor-50 text-sindoor-700';
  const Icon = tone === 'unknown' ? CircleHelp : TriangleAlert;
  return (
    <div role="alert" className={`flex gap-2.5 rounded-[10px] border-l-4 px-3.5 py-3 font-medium ${look}`}>
      <Icon aria-hidden="true" className="mt-0.5 size-[18px] shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function StatusMessage({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'success' }) {
  const look = tone === 'success' ? 'border-leaf-700 bg-leaf-50 text-leaf-700' : 'border-ink-900 bg-paper text-ink-900';
  const Icon = tone === 'success' ? CircleCheck : Info;
  return (
    <p role="status" className={`flex gap-2.5 rounded-[10px] border-l-4 px-3.5 py-3 font-medium ${look}`}>
      <Icon aria-hidden="true" className="mt-0.5 size-[18px] shrink-0" />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

/** The ticket-window mark: an arched counter window with a ticket sliding out beneath it. */
export function BrandMark({ className = 'size-8', inverse = false }: { className?: string; inverse?: boolean }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" focusable="false" className={className}>
      <path d="M5 27V14C5 7.9 9.9 3 16 3s11 4.9 11 11v13Z" fill={inverse ? '#ffffff' : '#1d1a3f'} />
      <path d="M9.5 21V14.5a6.5 6.5 0 0 1 13 0V21Z" fill={inverse ? '#1d1a3f' : '#f0eff4'} opacity={inverse ? 0.2 : 0.16} />
      <rect x="8" y="20" width="16" height="3" rx="1.5" fill="#f6a609" />
      <path d="M11 22h10v7.2a1 1 0 0 1-1 1h-3.2a.8.8 0 0 0-1.6 0H12a1 1 0 0 1-1-1Z" fill="#f6a609" />
    </svg>
  );
}

/** The RANGARANG wordmark beside its mark. The product name is part of the page title too. */
export function Wordmark({ inverse = false, className = '' }: { inverse?: boolean; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${inverse ? 'text-paper' : 'text-ink-900'} ${className}`}>
      <BrandMark inverse={inverse} />
      <span translate="no" className="type-wordmark text-[19px] min-[400px]:text-[23px]">
        RANGARANG
      </span>
    </span>
  );
}

/** The tear-off date stub: weekday, day and month (and optionally time), in the viewer's time zone. */
export function DateStub({ iso, withTime = false, className = '' }: { iso: string; withTime?: boolean; className?: string }) {
  const { weekday, day, month, time } = dateParts(iso);
  return (
    <span
      aria-hidden="true"
      className={`inline-grid min-w-[3.6rem] justify-items-center rounded-[10px] bg-paper px-2.5 pt-1.5 pb-2 leading-none text-ink-900 tabular-nums ${className}`}
    >
      <span className="text-[13px] font-semibold text-ink-600">{weekday}</span>
      <span className="type-display mt-1 mb-0.5 text-[34px]">{day}</span>
      <span className="text-sm font-semibold">{month}</span>
      {withTime && <span className="mt-1.5 text-[13px] font-semibold text-ink-600">{time}</span>}
    </span>
  );
}
