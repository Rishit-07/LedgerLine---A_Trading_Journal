// A preference or a measured slow connection is sufficient. Browsers without
// the Network Information API keep the normal behavior.
export function isConstrainedConnection(connection = globalThis.navigator?.connection) {
  return connection?.saveData === true
    || ['slow-2g', '2g', '3g'].includes(connection?.effectiveType);
}
