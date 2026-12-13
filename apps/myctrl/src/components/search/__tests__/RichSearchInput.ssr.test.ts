import * as React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FullPageSearch } from '../FullPageSearch';
import { RichSearchInput } from '../RichSearchInput';

describe('RichSearchInput SSR safety', () => {
  it('renders <rich-input> with datalists on the server without DOM globals', () => {
    const html = renderToString(
      React.createElement(RichSearchInput, {
        value: 'framework:nist-800-53-r5 baseline:HIGH',
        onValueChange: () => {},
        includeTypeFilter: true,
        frameworkOptions: [{ id: 'nist-800-53-r5', label: 'NIST SP 800-53 Rev 5' }],
      }),
    );
    expect(html).toContain('<rich-input');
    expect(html).toContain('operators="-"');
    expect(html).toContain('combinators="AND OR"');
    expect(html).toContain('delimiters="()"');
    expect(html).toContain('<datalist id="framework"');
    expect(html).toContain('<datalist id="category"');
    expect(html).toContain('<datalist id="type"');
    expect(html).toContain('<datalist id="baseline"');
    expect(html).toContain('<datalist id="family"');
  });

  it('renders FullPageSearch on the server without throwing', () => {
    const html = renderToString(React.createElement(FullPageSearch));
    expect(html).toContain('<rich-input');
    expect(html).toContain('framework:nist-800-53-r5 baseline:HIGH access');
  });
});
