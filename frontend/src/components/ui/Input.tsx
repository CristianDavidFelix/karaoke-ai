import { InputHTMLAttributes, ReactNode, forwardRef } from 'react';
import { clsx } from 'clsx';

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, hint, error, leftIcon, rightIcon, className, ...props },
  ref,
) {
  return (
    <div className="space-y-1.5">
      {label && <label className="block text-sm font-body text-white/60">{label}</label>}
      <div className="relative">
        {leftIcon && <span className="absolute left-3 top-1/2 -translate-y-1/2 text-white/30">{leftIcon}</span>}
        <input
          ref={ref}
          className={clsx(
            'w-full glass rounded-xl text-sm font-body text-white placeholder-white/25',
            'outline-none transition-colors py-2.5 px-3',
            'focus:border-brand-500/50',
            leftIcon && 'pl-9',
            rightIcon && 'pr-9',
            error && 'border-red-500/50',
            className,
          )}
          {...props}
        />
        {rightIcon && <span className="absolute right-3 top-1/2 -translate-y-1/2 text-white/30">{rightIcon}</span>}
      </div>
      {hint && !error && <p className="text-xs text-white/30 font-body">{hint}</p>}
      {error && <p className="text-xs text-red-400 font-body">{error}</p>}
    </div>
  );
});
