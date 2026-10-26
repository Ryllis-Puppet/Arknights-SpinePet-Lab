export interface ProductSingleInstanceHost {
  requestSingleInstanceLock(): boolean;
  quit(): void;
}

export function claimProductSingleInstance(host: ProductSingleInstanceHost): boolean {
  const acquired = host.requestSingleInstanceLock();
  if (!acquired) host.quit();
  return acquired;
}
