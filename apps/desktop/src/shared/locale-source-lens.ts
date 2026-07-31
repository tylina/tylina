export const SOURCE_LENS_EN = {
  'sourceLens.commit': 'Apply Source Lens edit',
  'sourceLens.resize': 'Resize Source Lens',
  'sourceLens.cancel': 'Cancel Source Lens edit',
  'sourceLens.planFailed': 'This edit could not be planned safely. Edit to retry or cancel.',
  'image.finishPreamble': 'Finish the current Preamble Area draft before pasting an image.'
} as const

export const SOURCE_LENS_ZH: Record<keyof typeof SOURCE_LENS_EN, string> = {
  'sourceLens.commit': '应用源码浮窗修改',
  'sourceLens.resize': '调整源码浮窗大小',
  'sourceLens.cancel': '取消源码浮窗修改',
  'sourceLens.planFailed': '无法安全规划这次修改。请继续编辑后重试，或取消修改。',
  'image.finishPreamble': '请先完成当前 Preamble Area 草稿，再粘贴图片。'
}
