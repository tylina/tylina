export const PDF_OCR_LANGUAGE_CODES = ['eng', 'chi_sim', 'chi_tra', 'jpn'] as const

export type PdfOcrLanguage = (typeof PDF_OCR_LANGUAGE_CODES)[number]
