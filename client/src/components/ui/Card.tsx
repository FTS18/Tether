import type { ReactNode } from "react";

interface CardProps {
  children: ReactNode;
  className?: string;
}

export function Card({ children, className = "" }: CardProps) {
  return <section className={`hw-card rounded-(--radius-card) p-4 sm:p-5 ${className}`}>{children}</section>;
}
