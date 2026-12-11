import { useEffect, useRef } from 'react'

import { messages } from '../lib/i18n.ts'
import { readStorage, writeStorage } from '../lib/persistence.ts'
import { isLink, splitLinks, useStore } from '../store/useStore.ts'

const LINK_DRAFT_STORAGE_KEY = 'playlister/link-draft'

export function AddTrack() {
  const addLinks = useStore((state) => state.addLinks)
  const addFiles = useStore((state) => state.addFiles)
  const linkInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    function dragOver(event: DragEvent) {
      if (event.dataTransfer?.types.includes('Files')) event.preventDefault()
    }

    function drop(event: DragEvent) {
      if (!event.dataTransfer?.files.length) return

      event.preventDefault()
      addFiles(event.dataTransfer.files)
    }

    window.addEventListener('dragover', dragOver)
    window.addEventListener('drop', drop)

    return () => {
      window.removeEventListener('dragover', dragOver)
      window.removeEventListener('drop', drop)
    }
  }, [addFiles])

  function submit(text: string) {
    if (!addLinks(text)) return

    if (linkInput.current) linkInput.current.value = ''

    writeStorage('localStorage', LINK_DRAFT_STORAGE_KEY, null)
  }

  return (
    <div className="add-track">
      <span className="add-mark" aria-hidden="true">
        <svg
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        >
          <path d="M8 3v10M3 8h10" />
        </svg>
      </span>
      <div className="add-field">
        <input
          ref={linkInput}
          type="url"
          placeholder="https://www.youtube.com/watch?v=…"
          aria-label={messages.addTrack.link}
          defaultValue={readStorage('localStorage', LINK_DRAFT_STORAGE_KEY) ?? ''}
          onChange={(event) =>
            writeStorage('localStorage', LINK_DRAFT_STORAGE_KEY, event.target.value || null)
          }
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return

            event.preventDefault()
            submit(event.currentTarget.value)
          }}
          onPaste={(event) => {
            const text = event.clipboardData?.getData('text') ?? ''
            const links = splitLinks(text)

            if (event.currentTarget.value || !links.length || !links.every(isLink)) return

            event.preventDefault()
            submit(text)
          }}
        />
        <label className="upload" title={messages.addTrack.upload}>
          <svg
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
            <path d="M8 11V3M4.5 6.5 8 3l3.5 3.5M3 13h10" />
          </svg>
          <span className="visually-hidden">{messages.addTrack.upload}</span>
          <input
            className="visually-hidden"
            type="file"
            accept="audio/*,video/*"
            multiple
            onChange={(event) => {
              if (event.target.files) addFiles(event.target.files)

              event.target.value = ''
            }}
          />
        </label>
      </div>
    </div>
  )
}
