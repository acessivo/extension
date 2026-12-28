import { describe, expect, it } from 'vitest';

import { SNIPPET_MAX, redactSnippet } from './redact.ts';

describe('redactSnippet', () => {
  it('removes the values of form fields, as well as the scanner’s secrets', () => {
    expect(redactSnippet('<input type="email" name="email" value="ana@example.com">')).toBe(
      '<input type="email" name="email" value="[redacted]">',
    );
    expect(redactSnippet("<input type=hidden name=csrf value='tok'>")).not.toContain('tok');
    expect(redactSnippet('<input type="text" value="">')).toBe('<input type="text" value="">');
    expect(redactSnippet('<option value="42" selected>Ana</option>')).toBe(
      '<option value="[redacted]" selected>Ana</option>',
    );
    expect(redactSnippet('<textarea name="msg">Hello, my address is</textarea>')).toBe(
      '<textarea name="msg">[redacted]</textarea>',
    );
    expect(redactSnippet('<div data-session-token="abc">x</div>')).not.toContain('abc');
  });

  it('keeps snippets without values as they are, and cuts long ones', () => {
    expect(redactSnippet('<button type="submit">Go</button>')).toBe(
      '<button type="submit">Go</button>',
    );
    const long = `<p>${'x'.repeat(SNIPPET_MAX * 2)}</p>`;
    expect(redactSnippet(long)).toHaveLength(SNIPPET_MAX + 1);
  });
});
