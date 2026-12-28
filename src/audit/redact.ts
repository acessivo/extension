import { redactHtml } from '../scanner.ts';

/** Longest snippet kept, in characters, so a picked page section does not fill the audit. */
export const SNIPPET_MAX = 1000;

/**
 * Removes values from an HTML snippet before it is saved (EXTENSION.md
 * section 10): the scanner's redaction (password and hidden inputs,
 * attributes that look like secrets), then the values of every form field,
 * since signed-in pages show the auditor's or a customer's own data in
 * them. Long snippets are cut.
 */
export function redactSnippet(html: string): string {
  let out = redactHtml(html);
  out = out.replace(/<(input|option)\b[^>]*>/gi, (tag) =>
    tag.replace(
      /(\svalue\s*=\s*)("[^"]*"|'[^']*'|[^\s>]+)/i,
      (match, prefix: string, value: string) =>
        /^["']?\[redacted\]["']?$/.test(value) || /^["']{2}$/.test(value)
          ? match
          : `${prefix}"[redacted]"`,
    ),
  );
  out = out.replace(
    /(<textarea\b[^>]*>)([\s\S]*?)(<\/textarea>)/gi,
    (match, open: string, body: string, close: string) =>
      body.trim() ? `${open}[redacted]${close}` : match,
  );
  return out.length > SNIPPET_MAX ? `${out.slice(0, SNIPPET_MAX)}…` : out;
}
