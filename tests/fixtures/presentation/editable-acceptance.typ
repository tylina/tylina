#set page(width: 320pt, height: 180pt, margin: 16pt)
#set text(font: "DejaVu Sans Mono", size: 11pt)

= Right-to-left text

#set text(dir: rtl, lang: "ar")
مرحبا بالعالم هذا سطر عربي طويل يلتف مع الحفاظ على اتجاه الكتابة الصحيح في العرض التقديمي.

#pagebreak()
#set text(dir: ltr, lang: "en")

= Hanging indent

#set par(hanging-indent: 18pt, justify: true)
A hanging paragraph keeps its first physical line at the outer edge while every following line
retains the compiler-positioned inset instead of being reflowed by PowerPoint.
