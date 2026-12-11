import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, Ref } from 'react';

const focusRing =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900';

export const linkClass = `rounded-sm font-medium text-slate-900 underline underline-offset-4 ${focusRing}`;

export function Button({
  variant = 'primary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary'; ref?: Ref<HTMLButtonElement> }) {
  const look =
    variant === 'primary'
      ? 'bg-slate-900 text-white hover:bg-slate-700 disabled:bg-slate-500'
      : 'border border-slate-300 bg-white text-slate-900 hover:bg-slate-100 disabled:text-slate-500';
  return (
    <button
      className={`min-h-11 rounded-md px-4 font-medium disabled:cursor-not-allowed ${look} ${focusRing} ${className}`}
      {...props}
    />
  );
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
