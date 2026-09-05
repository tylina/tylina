/// <reference path="../vite-env.d.ts" />
/// <reference path="../tabler-icons.d.ts" />
import React from 'react'
import { createRoot } from 'react-dom/client'
import type { PresenterAudienceApi } from '@tylina/editor-host/presenter'
import { PresenterAudienceView } from './audience-view'
import './styles.css'

export function mountPresenterWindow(element: HTMLElement, api?: PresenterAudienceApi) {
  const root = createRoot(element)
  root.render(<React.StrictMode><PresenterAudienceView api={api} /></React.StrictMode>)
  return { dispose: () => root.unmount() }
}
