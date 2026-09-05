import { useState } from 'react'

import type { SlidesModeSpeakerNotesControls } from './slides-mode'
import type { SlidesWorkspaceModel } from './slides-workspace'

export function useSlidesSpeakerNotesPreview({
  model,
  pageIndex
}: {
  model: SlidesWorkspaceModel | undefined
  pageIndex: number | undefined
}): {
  controls: SlidesModeSpeakerNotesControls | undefined
  createRequest: number
  visible: boolean
} {
  const [visible, setVisible] = useState(true)
  const [createRequest, setCreateRequest] = useState(0)
  const page = model?.inspection?.pages.find(
    (candidate) => candidate.pageIndex === pageIndex
  )
  const logicalSlide = page
    ? model?.inspection?.logicalSlides[page.logicalSlideIndex]
    : undefined
  const supported = model?.inspection?.supportsSpeakerNotes === true
  const canCreate = Boolean(
    supported &&
    page &&
    page.speakerNote === undefined &&
    logicalSlide?.range &&
    model?.actions &&
    !model.busy
  )

  return {
    controls: model ? {
      supported,
      canCreate,
      visible,
      onCreate: () => {
        setVisible(true)
        setCreateRequest((request) => request + 1)
      },
      onToggle: () => setVisible((current) => !current)
    } : undefined,
    createRequest,
    visible
  }
}
