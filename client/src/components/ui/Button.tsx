import type { ButtonHTMLAttributes } from "react";

type ButtonVariant = "primary" | "surface" | "ghost" | "danger";
type ButtonSize = "sm" | "md";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-(--accent-primary) text-(--bg-well) border border-transparent hover:brightness-110 active:scale-95",
  surface:
    "bg-(--bg-elevated) text-(--text-primary) border border-(--border-strong) hover:bg-(--bg-pressed) active:scale-95",
  ghost:
    "bg-transparent text-(--text-secondary) border border-(--border-subtle) hover:bg-(--bg-elevated) hover:text-(--text-primary) active:scale-95",
  danger:
    "bg-(--accent-coral-soft) text-(--accent-coral) border border-(--accent-coral)/30 hover:bg-(--accent-coral)/25 active:scale-95",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "px-3 py-1.5 text-(length:--text-xs) rounded-[10px]",
  md: "px-4 py-2 text-(length:--text-sm) rounded-[12px]",
};

export function Button({
  variant = "surface",
  size = "md",
  type = "button",
  className = "",
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-1.5 font-medium transition-all duration-100 cursor-pointer disabled:opacity-45 disabled:pointer-events-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent-primary) ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...rest}
    />
  );
}
