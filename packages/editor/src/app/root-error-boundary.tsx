import { Component, type ErrorInfo, type ReactNode } from 'react'

import { useI18n } from './locale'

export interface RootErrorBoundaryProps {
  children: ReactNode
  onReload?: () => void
}

interface RootErrorBoundaryState {
  error: Error | null
}

export class RootErrorBoundary extends Component<
  RootErrorBoundaryProps,
  RootErrorBoundaryState
> {
  state: RootErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: unknown): RootErrorBoundaryState {
    return {
      error: error instanceof Error ? error : new Error(String(error))
    }
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Tylina renderer crashed', error, info)
  }

  override render(): ReactNode {
    if (!this.state.error) {
      return this.props.children
    }

    return (
      <RootErrorRecovery
        error={this.state.error}
        onReload={this.props.onReload ?? (() => window.location.reload())}
      />
    )
  }
}

function RootErrorRecovery({
  error,
  onReload
}: {
  error: Error
  onReload: () => void
}): React.JSX.Element {
  const { t } = useI18n()
  const detail = `${error.name}: ${error.message}`

  return (
    <main className="rootErrorRecovery" role="alert">
      <section className="rootErrorRecoveryCard">
        <div className="rootErrorRecoveryMark" aria-hidden="true">!</div>
        <h1>{t('rootError.title')}</h1>
        <p>{t('rootError.description')}</p>
        <button type="button" onClick={onReload}>
          {t('rootError.reload')}
        </button>
        <details>
          <summary>{t('rootError.details')}</summary>
          <pre>{detail}</pre>
        </details>
      </section>
    </main>
  )
}
