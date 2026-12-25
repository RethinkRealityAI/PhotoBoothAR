import { describe, expect, it } from 'vitest';
import {
  addressOf, cleanSubject, htmlToText, isAutomatic, isForUs, nameOf, ownWords, refIn, senderForged, senderProven,
} from '../../supabase/functions/support-inbound/inbound.ts';

describe('email replies into support', () => {
  it('reads addresses and names', () => {
    expect(addressOf('Ada Obi <Ada@Host.co>')).toBe('ada@host.co');
    expect(addressOf('ada@host.co')).toBe('ada@host.co');
    expect(addressOf('"support@beamwall.app" <evil@x.com>')).toBe('evil@x.com');
    expect(addressOf('nobody')).toBe('');
    expect(nameOf('"Ada Obi" <ada@host.co>')).toBe('Ada Obi');
    expect(nameOf('ada@host.co')).toBeNull();
  });
  it('leaves other businesses’ mail alone', () => {
    expect(isForUs(['hi@other-business.org', 'james@beamwall.app'])).toBe(false);
    expect(isForUs(['x@y.com', 'Beamwall <Hello@beamwall.app>'])).toBe(true);
    expect(isForUs(['support@beamwall.app.evil.com'])).toBe(false);
  });
  it('ignores machines, so nothing loops', () => {
    expect(isAutomatic('a@b.co', { 'Auto-Submitted': 'auto-replied' }, 'x')).toBe(true);
    expect(isAutomatic('a@b.co', { 'auto-submitted': 'no' }, 'x')).toBe(false);
    expect(isAutomatic('mailer-daemon@b.co', {}, 'x')).toBe(true);
    expect(isAutomatic('support@beamwall.app', {}, 'x')).toBe(true);
    expect(isAutomatic('a@b.co', {}, 'Out of office: back Monday')).toBe(true);
    expect(isAutomatic('noreen@b.co', null, 'Help')).toBe(false);
  });
  it('finds the conversation in the subject', () => {
    expect(refIn('Re: Wall is blank (BW-7K3QD2)')).toBe('BW-7K3QD2');
    expect(refIn('[bw-7k3qd2] reply')).toBe('BW-7K3QD2');
    expect(refIn('BW-7K3QD21')).toBeNull();
    expect(refIn('BW-000000')).toBeNull();
    expect(cleanSubject('Re: FW:  Your booth ')).toBe('Your booth');
    expect(cleanSubject('Re:')).toBe('Email from a host');
  });
  it('keeps what they wrote and drops the quote', () => {
    expect(ownWords('It froze.\r\n\r\nOn Mon, Jan 4, 2027 at 9:12 AM Beamwall <hello@beamwall.app> wrote:\r\n> Hi')).toBe('It froze.');
    expect(ownWords('It froze.\n\nOn Mon, Jan 4, 2027 at 9:12 AM Beamwall\n<hello@beamwall.app> wrote:\n> Hi')).toBe('It froze.');
    expect(ownWords('Thanks!\n-- \nAda')).toBe('Thanks!');
    expect(ownWords('On the night it froze.\nPlease help')).toBe('On the night it froze.\nPlease help');
    expect(ownWords('> only a quote')).toBe('> only a quote');
  });
  it('turns HTML into plain text', () => {
    expect(ownWords(htmlToText('<style>p{}</style><p>Hi &amp; bye</p><blockquote>old</blockquote>'))).toBe('Hi & bye');
  });
  it('knows proven, unknown and forged senders apart', () => {
    expect([senderProven({ dmarc: 'pass' }), senderForged({ dmarc: 'pass' })]).toEqual([true, false]);
    expect([senderProven({ dmarc: 'gray' }), senderForged({ dmarc: 'gray' })]).toEqual([false, false]);
    expect(senderForged({ dmarc: 'fail' })).toBe(true);
    expect(senderProven(null)).toBe(false);
  });
});
