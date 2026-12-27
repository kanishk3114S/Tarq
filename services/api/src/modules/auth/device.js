const BROWSERS = [
  [/Edg(e|A|iOS)?\//, 'Edge'],
  [/OPR\//, 'Opera'],
  [/SamsungBrowser\//, 'Samsung Internet'],
  [/(Firefox|FxiOS)\//, 'Firefox'],
  [/(Chrome|CriOS)\//, 'Chrome'],
  [/Safari\//, 'Safari'],
];
const SYSTEMS = [
  [/iPhone/, 'iPhone'],
  [/iPad/, 'iPad'],
  [/Android/, 'Android'],
  [/Windows/, 'Windows'],
  [/Mac OS X/, 'Mac'],
  [/CrOS/, 'Chromebook'],
  [/Linux/, 'Linux'],
];
const match = (list, text) => list.find(([pattern]) => pattern.test(text))?.[1];

/** A short name such as "Chrome on Windows". The header itself is never stored. @param {string | undefined} userAgent */
export function deviceName(userAgent = '') {
  const browser = match(BROWSERS, userAgent) ?? 'A browser';
  const system = match(SYSTEMS, userAgent);
  return system ? `${browser} on ${system}` : browser;
}

/** Enough to notice a different network, not enough to point at a person. @param {string | undefined} ip */
export function ipPrefix(ip = '') {
  const four = /(\d+)\.(\d+)\.(\d+)\.\d+$/.exec(ip);
  if (four) return `${four[1]}.${four[2]}.${four[3]}.0/24`;
  const [head] = ip.split('::');
  const groups = head.split(':').filter(Boolean).slice(0, 3);
  return groups.length ? `${groups.join(':')}::/48` : null;
}
