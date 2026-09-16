import {
  MAX_PACKAGE_INSPECTION_PATH_LENGTH,
  MAX_PACKAGE_INSPECTION_SPEC_LENGTH,
  PACKAGE_INSPECTION_SECTIONS,
  requirePackageInspectionRequest,
  type PackageInspectionRequest,
  type PackageInspectionResult,
  type PackageInspectionSection
} from '@tylina/templates/package-inspection'

export type TylinaMcpPackageControlRequest = {
  kind: 'inspect-package'
} & PackageInspectionRequest

export type TylinaMcpPackageControlResult = {
  kind: 'inspect-package'
  result: PackageInspectionResult
}

export function normalizeTylinaMcpPackageControlRequest(
  candidate: Record<string, unknown>
): TylinaMcpPackageControlRequest | null {
  if (
    candidate.kind !== 'inspect-package' ||
    typeof candidate.spec !== 'string' ||
    candidate.spec.length < 1 ||
    candidate.spec.length > MAX_PACKAGE_INSPECTION_SPEC_LENGTH ||
    !Array.isArray(candidate.include) ||
    candidate.include.some((section) =>
      typeof section !== 'string' ||
      !PACKAGE_INSPECTION_SECTIONS.includes(section as PackageInspectionSection)) ||
    (candidate.path !== undefined && (
      typeof candidate.path !== 'string' ||
      candidate.path.length < 1 ||
      candidate.path.length > MAX_PACKAGE_INSPECTION_PATH_LENGTH
    ))
  ) return null
  const request: PackageInspectionRequest = {
    spec: candidate.spec,
    include: candidate.include as PackageInspectionSection[],
    ...(candidate.path === undefined ? {} : { path: candidate.path as string })
  }
  try {
    const path = requirePackageInspectionRequest(request)
    return {
      kind: 'inspect-package',
      ...request,
      ...(path === undefined ? {} : { path })
    }
  } catch {
    return null
  }
}

export function normalizeTylinaMcpPackageControlResult(
  value: unknown
): TylinaMcpPackageControlResult | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Record<string, unknown>
  if (candidate.kind !== 'inspect-package' ||
    !candidate.result || typeof candidate.result !== 'object') return null
  const result = candidate.result as Record<string, unknown>
  if (typeof result.available !== 'boolean') return null
  return {
    kind: 'inspect-package',
    result: candidate.result as PackageInspectionResult
  }
}
