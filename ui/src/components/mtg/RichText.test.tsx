// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { plainText } from './markup';
import { RichText } from './RichText';

const shown = (text: string) => render(<RichText text={text} />).container.textContent;

describe('RichText entities', () => {
  it('renders the bullet XMage writes without a semicolon (Modes: "&bull ")', () => {
    expect(shown('Choose one &mdash;<br>&bull Draw a card.<br>&bull Gain 2 life.')).toBe(
      'Choose one —• Draw a card.• Gain 2 life.',
    );
  });

  it('renders bare and terminated bullets and dashes alike', () => {
    expect(shown('&bull; one &bull two')).toBe('• one • two');
    expect(shown('<i>Delirium</i> &mdash Gets +2/+2.')).toBe('Delirium — Gets +2/+2.');
  });

  it('leaves longer entity names and plain ampersands alone', () => {
    expect(shown('&bullet; &amp; R&D &bullseye')).toBe('• & R&D &bullseye');
  });

  it('decodes them in plain text too', () => {
    expect(plainText('&bull Draw a card.')).toBe('• Draw a card.');
  });
});

describe('RichText hint icons', () => {
  it("swaps the server's ICON_* tokens for labelled icons", () => {
    const { container } = render(<RichText text="ICON_GOODYou control two or fewer other lands" />);
    expect(container.textContent).toBe(' You control two or fewer other lands');
    expect(container.querySelector('[aria-label="Met"]')).not.toBeNull();
    const html = render(
      <RichText text={'<font color=#ff0000>ICON_BADNo Desert.</font><br>ICON_DUNGEON_ROOM_NEXTVault'} />,
    ).container;
    expect(html.textContent).not.toContain('ICON_');
    expect(html.querySelector('[aria-label="Not met"]')).not.toBeNull();
    expect(html.querySelector('[aria-label="Next room"]')).not.toBeNull();
  });

  it('drops them from plain text', () => {
    expect(plainText("ICON_RESTRICTCan't attack")).toBe("Can't attack");
  });
});
