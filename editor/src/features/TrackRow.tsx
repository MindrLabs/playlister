import { useState, type DragEvent } from 'react'

import {
  DEFAULT_TRACK_COLORS,
  STYLE_COLOR_ROLES,
  type ColorRole,
  type StyleKey,
} from '@playlister/templates/shared/constants.ts'

import { classes } from '../components/classes.ts'
import { messages } from '../lib/i18n.ts'
import { COLOR_KEY_ROLES, COLOR_KEYS, effective, type Track } from '../lib/track.ts'
import { useStore, type TextKey } from '../store/useStore.ts'
import type { TrackSource } from './sources.ts'

const COLOR_ROLE_LABELS: Readonly<Record<ColorRole, string>> = messages.track.colorRoles

const COLOR_ROLES = COLOR_KEYS.map((key) => {
  const role = COLOR_KEY_ROLES[key]

  return { role, key, label: COLOR_ROLE_LABELS[role] }
})

export interface TrackRowProps {
  track: Track
  index: number
  style: StyleKey
  isSelected: boolean
  isDragging: boolean
  isDropTarget: boolean
  registerGrip: (id: string, grip: HTMLButtonElement | null) => void
  onMove: (id: string, offset: number) => void
  onDragStart: (id: string) => void
  onDragEnd: () => void
}

function sourceLabel(source: TrackSource | null): string {
  if (!source) return ''
  if (source.kind === 'file') return source.name || ''

  try {
    return new URL(source.url ?? '').hostname.replace(/^www\./, '')
  } catch {
    return source.url || ''
  }
}

export function TrackRow({
  track,
  index,
  style,
  isSelected,
  isDragging,
  isDropTarget,
  registerGrip,
  onMove,
  onDragStart,
  onDragEnd,
}: TrackRowProps) {
  const isPending = useStore((state) => state.pendingIds.includes(track.id))
  const select = useStore((state) => state.select)
  const setText = useStore((state) => state.setText)
  const commitText = useStore((state) => state.commitText)
  const setColor = useStore((state) => state.setColor)
  const setCoverFile = useStore((state) => state.setCoverFile)
  const removeTrack = useStore((state) => state.removeTrack)
  const [draggable, setDraggable] = useState(false)

  const position = String(index + 1).padStart(2, '0')
  const name = messages.track.name(position)
  const roles = STYLE_COLOR_ROLES[style]
  const coverUrl = effective(track.cover)?.url || null
  const coverAction = coverUrl ? messages.track.changeCover : messages.track.addCover

  function textInput(key: TextKey, className: string, label: string, placeholder: string) {
    return (
      <input
        className={classes('inline-input', className, track[key].value == null && 'is-default')}
        type="text"
        value={effective(track[key]) ?? ''}
        placeholder={placeholder}
        aria-label={messages.track.field(name, label)}
        title={
          key === 'title' ? sourceLabel(effective(track.source) as TrackSource | null) : undefined
        }
        onChange={(event) => setText(track.id, key, event.target.value)}
        onBlur={(event) => commitText(track.id, key, event.target.value)}
      />
    )
  }

  function startDrag(event: DragEvent<HTMLLIElement>) {
    if (event.target !== event.currentTarget) return

    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move'
      event.dataTransfer.setData('text/plain', track.id)
    }

    onDragStart(track.id)
  }

  return (
    <li
      className={classes(
        'track',
        isSelected && 'is-selected',
        isDragging && 'is-dragging',
        isDropTarget && 'is-drop-target',
      )}
      data-id={track.id}
      draggable={draggable}
      onFocus={() => select(track.id)}
      onPointerDown={() => select(track.id)}
      onPointerUp={() => setDraggable(false)}
      onPointerCancel={() => setDraggable(false)}
      onDragStart={startDrag}
      onDragEnd={() => {
        setDraggable(false)
        onDragEnd()
      }}
    >
      <button
        ref={(grip) => registerGrip(track.id, grip)}
        type="button"
        className="grip"
        aria-label={messages.track.reorder(name)}
        onPointerDown={() => setDraggable(true)}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return

          event.preventDefault()
          onMove(track.id, event.key === 'ArrowUp' ? -1 : 1)
        }}
      >
        {position}
      </button>
      <label
        className={classes('cover', coverUrl != null && 'has-image')}
        style={coverUrl ? { backgroundImage: `url("${coverUrl}")` } : undefined}
        title={coverAction}
      >
        <span className="visually-hidden">{messages.track.field(name, coverAction)}</span>
        <input
          className="visually-hidden"
          type="file"
          accept="image/*"
          onChange={(event) => {
            const file = event.target.files?.[0]

            event.target.value = ''

            if (file) setCoverFile(track.id, file)
          }}
        />
      </label>
      {textInput(
        'title',
        'is-title',
        messages.track.title,
        isPending ? messages.track.loading : messages.track.title,
      )}
      {textInput('artist', 'is-artist', messages.track.artist, messages.track.artist)}
      <div className="swatches" role="group" aria-label={messages.track.colors(name)}>
        {COLOR_ROLES.map(({ role, key, label }) => {
          const isUsed = roles.includes(role)
          const described = isUsed ? label : messages.track.unused(label)

          return (
            <label
              key={role}
              className={classes('swatch', !isUsed && 'is-unused')}
              title={described}
            >
              <input
                type="color"
                aria-label={messages.track.field(name, described)}
                value={effective(track[key]) || DEFAULT_TRACK_COLORS[role]}
                onChange={(event) => setColor(track.id, key, event.target.value)}
              />
            </label>
          )
        })}
      </div>
      <button
        type="button"
        className="icon-button"
        aria-label={messages.track.remove(name)}
        onClick={() => removeTrack(track.id)}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M4 4l8 8M12 4l-8 8" />
        </svg>
      </button>
    </li>
  )
}
