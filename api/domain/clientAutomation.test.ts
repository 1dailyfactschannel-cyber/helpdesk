import { describe, expect, it } from 'vitest';
import { clientDomainMatches, findClientAutomationMatch, normalizeClientDomainMask } from './clientAutomation';

describe('client domain automation', () => {
  it.each([
    [' Example.COM ', 'example.com'],
    ['@example.com', 'example.com'],
    ['*@example.com', 'example.com'],
    ['*.Example.com', '*.example.com'],
  ])('normalizes %s', (input, expected) => {
    expect(normalizeClientDomainMask(input)).toBe(expected);
  });

  it.each(['', 'example', 'https://example.com', '*example.com', 'user@example.com', '*.bad_domain.com'])('rejects invalid mask %s', (mask) => {
    expect(normalizeClientDomainMask(mask)).toBeNull();
  });

  it('matches an exact domain case-insensitively', () => {
    expect(clientDomainMatches('User@Example.com', 'example.com')).toBe(true);
    expect(clientDomainMatches('user@mail.example.com', 'example.com')).toBe(false);
  });

  it('matches the root and subdomains for a wildcard', () => {
    expect(clientDomainMatches('user@example.com', '*.example.com')).toBe(true);
    expect(clientDomainMatches('user@mail.example.com', '*.example.com')).toBe(true);
    expect(clientDomainMatches('user@notexample.com', '*.example.com')).toBe(false);
  });

  it('prefers an exact rule over a wildcard', () => {
    const match = findClientAutomationMatch('user@example.com', [
      { id: 1, domainMask: '*.example.com', enabled: true },
      { id: 2, domainMask: 'example.com', enabled: true },
    ]);
    expect(match?.id).toBe(2);
  });

  it('prefers the most specific wildcard and ignores disabled rules', () => {
    const match = findClientAutomationMatch('user@eu.mail.example.com', [
      { id: 1, domainMask: '*.example.com', enabled: true },
      { id: 2, domainMask: '*.mail.example.com', enabled: true },
      { id: 3, domainMask: 'eu.mail.example.com', enabled: false },
    ]);
    expect(match?.id).toBe(2);
  });

  it('returns null without an email or matching rule', () => {
    expect(findClientAutomationMatch(null, [{ id: 1, domainMask: 'example.com', enabled: true }])).toBeNull();
    expect(findClientAutomationMatch('user@other.com', [{ id: 1, domainMask: 'example.com', enabled: true }])).toBeNull();
  });
});
