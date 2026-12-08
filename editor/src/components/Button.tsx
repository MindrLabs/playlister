import type { ButtonHTMLAttributes } from 'react'

import { classes } from './classes.ts'

export type ButtonVariant = 'primary' | 'inverse' | 'outline'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant: ButtonVariant
}

export function buttonClasses(variant: ButtonVariant, className?: string): string {
  return classes('button', `button-${variant}`, className)
}

export function Button({ variant, className, type = 'button', ...rest }: ButtonProps) {
  return <button {...rest} type={type} className={buttonClasses(variant, className)} />
}
