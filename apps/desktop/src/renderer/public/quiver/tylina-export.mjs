export function exportTylinaFletcher(
    quiver,
    settings,
    options,
    definitions,
    convertMathLabel,
) {
    if (typeof convertMathLabel !== "function") {
        throw new Error("The bundled TeX-to-Typst converter is unavailable");
    }

    const originalLabels = [];
    try {
        for (const cell of quiver.all_cells()) {
            if (cell.label === "") continue;
            originalLabels.push([cell, cell.label]);
            cell.label = convertMathLabel(cell.label);
        }

        return quiver.export("fletcher", settings, options, definitions);
    } finally {
        for (const [cell, label] of originalLabels) {
            cell.label = label;
        }
    }
}
