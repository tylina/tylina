import { mountPresenterWindow } from '@tylina/editor/presenter'

const presenter = mountPresenterWindow(document.getElementById('root') as HTMLElement, window.tylinaPresenter)
if (import.meta.hot) import.meta.hot.dispose(() => presenter.dispose())
