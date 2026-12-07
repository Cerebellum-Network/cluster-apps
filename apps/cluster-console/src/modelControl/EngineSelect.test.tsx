import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { EngineSelect } from './EngineSelect';
import { engineChoice } from './overrides';

const render = (available: string[] | undefined, selected: string | null) =>
  renderToStaticMarkup(
    <EngineSelect
      choice={engineChoice({ engine: { framework: 'vllm' }, available_engines: available }, selected)}
      onSelect={() => undefined}
    />,
  );

describe('EngineSelect', () => {
  it('offers the package\\u2019s engines and marks the running one', () => {
    const html = render(['sglang', 'vllm'], null);
    expect(html).toContain('aria-label="Engine"');
    expect(html).toContain('<option value="sglang">sglang</option>');
    expect(html).toContain('vllm (running)');
  });

  it('shows nothing for a model with one engine, or no list', () => {
    expect(render(['vllm'], null)).toBe('');
    expect(render(undefined, null)).toBe('');
  });

  it('says what a switch drops', () => {
    const html = render(['sglang', 'vllm'], 'sglang');
    expect(html).toContain('Switching to sglang');
    expect(html).toContain('vllm settings below are dropped');
  });
});
