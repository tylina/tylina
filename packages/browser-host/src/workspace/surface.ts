import { translateBrowser } from '../locale'

export interface BrowserWorkspaceSurface {
  chooseFiles(options: { directory?: boolean; accept?: string; multiple?: boolean }): Promise<File[] | null>
  promptName(options: { title: string; description: string; initialValue: string }): Promise<string | null>
  showInfo(title: string, detail: string): Promise<void>
  download(name: string, bytes: Uint8Array<ArrayBuffer>, mimeType: string): void
}

/** Browser UI only; embedders may supply their own dialogs and download destination. */
export function createBrowserWorkspaceSurface(): BrowserWorkspaceSurface {
  return {
    chooseFiles({ directory, accept, multiple = true }) {
      return new Promise((resolve) => {
        const input = document.createElement('input')
        input.type = 'file'
        input.multiple = multiple
        input.webkitdirectory = directory ?? false
        if (accept) input.accept = accept
        input.hidden = true
        document.body.append(input)
        input.addEventListener('cancel', () => { input.remove(); resolve(null) }, { once: true })
        input.addEventListener('change', () => {
          const files = Array.from(input.files ?? [])
          input.remove()
          resolve(files.length ? files : null)
        }, { once: true })
        input.click()
      })
    },
    promptName: (options) => dialog({ ...options, editable: true }),
    async showInfo(title, description) { await dialog({ title, description, editable: false }) },
    download(name, bytes, mimeType) {
      const url = URL.createObjectURL(new Blob([bytes], { type: mimeType }))
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = name
      document.body.append(anchor)
      anchor.click()
      anchor.remove()
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    }
  }
}

function dialog(options: { title: string; description: string; editable: boolean; initialValue?: string }): Promise<string | null> {
  return new Promise((resolve) => {
    const modal = document.createElement('dialog')
    modal.className = 'tylina-browser-dialog'
    const title = document.createElement('h2')
    title.textContent = options.title
    const description = document.createElement('p')
    description.textContent = options.description
    const form = document.createElement('form')
    form.method = 'dialog'
    const input = document.createElement('input')
    input.value = options.initialValue ?? ''
    input.maxLength = 255
    input.required = options.editable
    input.setAttribute('aria-label', options.title)
    const actions = document.createElement('div')
    const cancel = document.createElement('button')
    cancel.type = 'button'
    cancel.textContent = translateBrowser('cancel')
    cancel.onclick = () => modal.close('cancel')
    const submit = document.createElement('button')
    submit.type = 'submit'
    submit.textContent = translateBrowser(options.editable ? 'copyTitle' : 'close')
    submit.value = 'submit'
    if (options.editable) { form.append(input); actions.append(cancel) }
    actions.append(submit)
    form.append(actions)
    modal.append(title, description, form)
    document.body.append(modal)
    modal.addEventListener('close', () => {
      modal.remove()
      resolve(modal.returnValue === 'submit' ? input.value.trim() : null)
    }, { once: true })
    modal.showModal()
    if (options.editable) { input.focus(); input.select() }
  })
}
