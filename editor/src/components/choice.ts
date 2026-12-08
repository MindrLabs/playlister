export interface ChoiceOption<T> {
  value: T
  label: string
}

export interface ChoiceProps<T> {
  label: string
  options: ChoiceOption<T>[]
  selected: T
  onPick: (value: T) => void
  disabled?: boolean
}
