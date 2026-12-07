import { describe, expect, it } from 'vitest';
import { english } from './dashboard-messages';

describe('English Dashboard messages', () => {
  it('preserves placeholders and contains English display text', () => {
    const placeholders = (message: string) => (message.match(/\{\w+\}/g) ?? []).sort();
    const invalid = Object.entries(english).flatMap(([source, translation]) => {
      const expected = placeholders(source);
      const actual = placeholders(translation);
      return !translation.trim() || /\p{Script=Han}|▁|<unk>/u.test(translation) ||
        expected.length !== actual.length || expected.some((token, index) => token !== actual[index])
        ? [source]
        : [];
    });

    expect(invalid).toEqual([]);
  });
});
