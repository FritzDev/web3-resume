const ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/;

/**
 * The header's short address, e.g. `0x7a3F…91cB`. The ellipsis is U+2026, as in
 * the design kit. Anything that is not an EVM address is returned unchanged.
 */
export function shortenAddress(address: string): string {
  if (!ADDRESS_PATTERN.test(address)) {
    return address;
  }

  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}
