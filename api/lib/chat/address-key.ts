import { isIP } from 'node:net';

const IPV4_MAPPED_PREFIX = '::ffff:';
const IPV6_GROUPS = 8;
const IPV6_PREFIX_GROUPS = 4;

/**
 * The key the in-memory chat limits count an address under: an IPv4 address as
 * it is, an IPv6 address by its /64. One IPv6 connection usually holds a whole
 * /64 and can pick any address in it, so counting full addresses would hand
 * each visitor billions of fresh budgets. `@fastify/rate-limit` groups by /64
 * for the same reason, so the burst limit and these agree on who is who.
 */
export function toAddressKey(address: string): string {
  if (address.toLowerCase().startsWith(IPV4_MAPPED_PREFIX)) {
    const mapped = address.slice(IPV4_MAPPED_PREFIX.length);
    if (isIP(mapped) === 4) return mapped;
  }
  if (isIP(address) !== 6) return address;

  const groups = expandIpv6(address);
  return `${groups.slice(0, IPV6_PREFIX_GROUPS).join(':')}::/64`;
}

/** Eight lowercase groups without leading zeros, with `::` filled in. */
function expandIpv6(address: string): string[] {
  const withoutZone = address.split('%')[0] ?? address;
  const [head = '', tail] = withoutZone.toLowerCase().split('::');
  const headGroups = head === '' ? [] : head.split(':');
  const tailGroups = tail === undefined || tail === '' ? [] : tail.split(':');
  const missing = IPV6_GROUPS - headGroups.length - tailGroups.length;
  const zeros = tail === undefined ? [] : Array.from({ length: missing }, () => '0');
  return [...headGroups, ...zeros, ...tailGroups].map((group) => group.replace(/^0+(?=.)/, ''));
}
