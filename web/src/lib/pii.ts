/** Any string shaped like an email address, e.g. in rendered text or metadata. */
export const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;

/** A run of digits and phone separators, trimmed of surrounding prose. */
const PHONE_CANDIDATE = /\+?\(?\d[\d ().-]*\d/g;

/**
 * Return the first phone-like run in `value`, or null.
 *
 * A bare count of digits would flag legitimate content (a list of years, a
 * large figure), so a candidate has to look like a number someone would dial:
 * `+`/`00` international, a national trunk `0`, North-American grouping, or
 * uniform groups with at least one group shorter than four digits.
 */
export function findPhoneNumber(value: string): string | null {
  for (const raw of value.match(PHONE_CANDIDATE) ?? []) {
    const candidate = raw.trim();
    const digits = candidate.replace(/\D/g, "");
    if (digits.length < 9 || digits.length > 15) {
      continue;
    }

    const international = candidate.startsWith("+") || candidate.startsWith("00");
    const national = /^0\d{9,14}$/.test(candidate);
    const nationalGrouped = /^0\d([ .-])\d{2,4}(?:\1\d{2,4})+$/.test(candidate);
    const northAmerican = /^(?:1[ .-]?)?\(?\d{3}\)?[ .-]?\d{3}[ .-]?\d{4}$/.test(candidate);
    const grouped = /^\d{2,3}([ .-])\d{2,4}(?:\1\d{2,4})+$/.test(candidate);

    if (international || national || nationalGrouped || northAmerican || grouped) {
      return candidate;
    }
  }

  return null;
}
