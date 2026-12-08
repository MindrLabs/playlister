import { useEffect, useRef, useState } from 'react'

import type { ChoiceProps } from './choice.ts'

export function Dropdown<T extends string | number>({
  label,
  options,
  selected,
  onPick,
  disabled = false,
}: ChoiceProps<T>) {
  const rootRef = useRef<HTMLDivElement>(null)
  const [isOpen, setIsOpen] = useState(false)
  const selectedLabel = options.find((option) => option.value === selected)?.label ?? ''
  const isExpanded = isOpen && !disabled

  useEffect(() => {
    if (!isExpanded) return

    const closeOutside = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setIsOpen(false)
    }

    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false)
    }

    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('keydown', closeOnEscape)

    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [isExpanded])

  return (
    <div ref={rootRef} className="dropdown">
      <button
        type="button"
        className="dropdown-trigger"
        aria-label={`${label} ${selectedLabel}`}
        aria-haspopup="listbox"
        aria-expanded={isExpanded}
        disabled={disabled}
        onClick={() => setIsOpen(!isOpen)}
      >
        <span className="dropdown-value">{selectedLabel}</span>
        <svg
          className="dropdown-chevron"
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M4 6l4 4 4-4" />
        </svg>
      </button>
      {isExpanded && (
        <div className="dropdown-menu" role="listbox" aria-label={label}>
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              className="dropdown-option"
              role="option"
              aria-selected={option.value === selected}
              onClick={() => {
                onPick(option.value)
                setIsOpen(false)
              }}
            >
              {option.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
