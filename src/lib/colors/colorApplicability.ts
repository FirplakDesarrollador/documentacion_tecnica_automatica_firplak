/** Products a color was configured for. An empty list means the color is not restricted by that criterion. */
export type ColorScope = {
  allowedProductTypes: string[]
  allowedManufacturingProcesses: string[]
}

/** Product type and manufacturing process come from the family of the product. */
export type ColorTargetProduct = {
  productType: string | null
  manufacturingProcess: string | null
}

export type ColorApplicability = {
  isApplicable: boolean
  productTypeAllowed: boolean
  manufacturingProcessAllowed: boolean
}

function isAllowedValue(allowedValues: string[], value: string | null): boolean {
  return allowedValues.length === 0 || (value !== null && allowedValues.includes(value))
}

export function checkColorApplicability(scope: ColorScope, product: ColorTargetProduct): ColorApplicability {
  const productTypeAllowed = isAllowedValue(scope.allowedProductTypes, product.productType)
  const manufacturingProcessAllowed = isAllowedValue(scope.allowedManufacturingProcesses, product.manufacturingProcess)
  return {
    isApplicable: productTypeAllowed && manufacturingProcessAllowed,
    productTypeAllowed,
    manufacturingProcessAllowed,
  }
}
