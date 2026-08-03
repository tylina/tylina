import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type ReactNode
} from 'react'

import type { DocumentPreviewZoomController } from './document-preview-zoom'

interface DocumentPreviewZoomChromeState {
  isZoomed: boolean
  percentage: number
}

interface DocumentPreviewZoomChromeRegistration {
  registerReset(reset: (() => void) | null): void
  reportState(state: DocumentPreviewZoomChromeState): void
}

export interface DocumentPreviewZoomChromeController
  extends DocumentPreviewZoomChromeState {
  reset(): void
}

const DEFAULT_ZOOM_CHROME_STATE: DocumentPreviewZoomChromeState = {
  isZoomed: false,
  percentage: 100
}

const DEFAULT_ZOOM_CHROME_CONTROLLER: DocumentPreviewZoomChromeController = {
  ...DEFAULT_ZOOM_CHROME_STATE,
  reset() {}
}

const DocumentPreviewZoomChromeRegistrationContext =
  createContext<DocumentPreviewZoomChromeRegistration | null>(null)
const DocumentPreviewZoomChromeStateContext =
  createContext<DocumentPreviewZoomChromeController>(DEFAULT_ZOOM_CHROME_CONTROLLER)

export function DocumentPreviewZoomChromeProvider({
  children
}: {
  children: ReactNode
}): JSX.Element {
  const [state, setState] = useState(DEFAULT_ZOOM_CHROME_STATE)
  const resetRef = useRef<(() => void) | null>(null)
  const registerReset = useCallback((reset: (() => void) | null): void => {
    resetRef.current = reset
    if (!reset) setState(DEFAULT_ZOOM_CHROME_STATE)
  }, [])
  const reportState = useCallback((next: DocumentPreviewZoomChromeState): void => {
    setState((current) => current.isZoomed === next.isZoomed &&
      current.percentage === next.percentage
      ? current
      : next)
  }, [])
  const registration = useMemo<DocumentPreviewZoomChromeRegistration>(() => ({
    registerReset,
    reportState
  }), [registerReset, reportState])
  const reset = useCallback((): void => resetRef.current?.(), [])
  const controller = useMemo<DocumentPreviewZoomChromeController>(() => ({
    ...state,
    reset
  }), [reset, state])

  return (
    <DocumentPreviewZoomChromeRegistrationContext.Provider value={registration}>
      <DocumentPreviewZoomChromeStateContext.Provider value={controller}>
        {children}
      </DocumentPreviewZoomChromeStateContext.Provider>
    </DocumentPreviewZoomChromeRegistrationContext.Provider>
  )
}

export function useDocumentPreviewZoomChrome(): DocumentPreviewZoomChromeController {
  return useContext(DocumentPreviewZoomChromeStateContext)
}

export function useDocumentPreviewZoomChromeRegistration(
  controller: Pick<DocumentPreviewZoomController, 'isZoomed' | 'percentage' | 'reset'>
): void {
  const registration = useContext(DocumentPreviewZoomChromeRegistrationContext)

  useEffect(() => {
    if (!registration) return
    registration.registerReset(controller.reset)
    return () => registration.registerReset(null)
  }, [controller.reset, registration])

  useEffect(() => {
    registration?.reportState({
      isZoomed: controller.isZoomed,
      percentage: controller.percentage
    })
  }, [controller.isZoomed, controller.percentage, registration])
}
