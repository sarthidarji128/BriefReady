// Masks email addresses and phone numbers before text leaves the server for
// the AI model. Each masked character is replaced one-for-one, so character
// offsets stay identical and verified quotes map straight back to the
// original request.

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// International or local phone numbers with at least 8 digits.
const PHONE = /(?:\+?\d[\d\s().-]{6,}\d)/g;

export interface MaskResult {
  text: string;
  count: number;
}

export function maskPII(input: string): MaskResult {
  let count = 0;
  const replace = (m: string) => {
    count++;
    return m.replace(/[^\s]/g, "•");
  };
  let text = input.replace(EMAIL, replace);
  text = text.replace(PHONE, (m) => {
    const digits = m.replace(/\D/g, "");
    // Leave budgets, years and quantities alone ("40,000", "2027").
    if (digits.length < 8 || /[,]/.test(m)) return m;
    return replace(m);
  });
  return { text, count };
}
