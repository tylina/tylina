import React from 'react'
import ReactDOM from 'react-dom/client'

import { PresenterAudienceView } from './presenter/audience-view'
import './presenter/styles.css'

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <PresenterAudienceView />
  </React.StrictMode>
)
