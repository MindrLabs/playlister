import type { ChoiceProps } from './choice.ts'

export function Segments<T extends string | number>({
  label,
  options,
  selected,
  onPick,
  disabled = false,
}: ChoiceProps<T>) {
  return (
    <div className="segments" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className="segment"
          aria-pressed={option.value === selected}
          disabled={disabled}
          onClick={() => onPick(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
