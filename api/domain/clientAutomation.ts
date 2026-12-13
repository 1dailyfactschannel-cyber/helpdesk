export interface ClientAutomationMatchRule {
  id: number;
  domainMask: string;
  enabled: boolean;
}

function validDomain(value: string) {
  if (value.length === 0 || value.length > 253 || !value.includes('.')) return false;
  const labels = value.split('.');
  if (labels.length < 2) return false;
  return labels.every((label) => {
    return /^[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?$/u.test(label);
  });
}

/** Canonical forms are example.com and *.example.com. */
export function normalizeClientDomainMask(value: string): string | null {
  let mask = value.trim().toLowerCase();
  if (mask.startsWith('*@')) mask = mask.slice(2);
  else if (mask.startsWith('@')) mask = mask.slice(1);

  const wildcard = mask.startsWith('*.');
  const domain = wildcard ? mask.slice(2) : mask;
  if (domain.includes('*') || domain.includes('@') || !validDomain(domain)) return null;
  return wildcard ? `*.${domain}` : domain;
}

export function clientDomainMatches(email: string, maskValue: string) {
  const mask = normalizeClientDomainMask(maskValue);
  const domain = email.trim().toLowerCase().split('@').at(-1);
  if (!mask || !domain || domain === email.trim().toLowerCase()) return false;
  if (mask.startsWith('*.')) {
    const base = mask.slice(2);
    return domain === base || domain.endsWith(`.${base}`);
  }
  return domain === mask;
}

export function findClientAutomationMatch<T extends ClientAutomationMatchRule>(
  email: string | null | undefined,
  rules: readonly T[],
): T | null {
  if (!email) return null;
  const matches = rules.filter((rule) => rule.enabled && clientDomainMatches(email, rule.domainMask));
  matches.sort((left, right) => {
    const leftMask = normalizeClientDomainMask(left.domainMask) ?? '';
    const rightMask = normalizeClientDomainMask(right.domainMask) ?? '';
    const exactDifference = Number(!rightMask.startsWith('*.')) - Number(!leftMask.startsWith('*.'));
    return exactDifference || rightMask.length - leftMask.length || left.id - right.id;
  });
  return matches[0] ?? null;
}
