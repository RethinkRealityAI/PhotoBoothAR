/**
 * Writes the six Supabase Auth emails (supabase/email-templates/*.html) from
 * one layout, so they cannot drift apart. Run: node scripts/build-auth-emails.mjs
 *
 * Supabase has no API for these from here: after a change they are pasted by
 * hand (docs/DEPLOYMENT-CHECKLIST.md 1b has the links and subject lines).
 *
 * Email rules kept: tables + inline styles, solid colours behind everything
 * (clients strip gradients), no webfonts, art as PNG with fixed sizes, and the
 * action is a real text link, never only an image. Colours are the platform's
 * dusk (src/styles/platform.css).
 */
import { writeFileSync } from 'node:fs';

const ART = 'https://beamwall.app/email/v1';
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
const C = { bg: '#262566', card: '#312F7E', line: '#4E4CA0', ink: '#FFFFFF', soft: '#D4D6FF', button: '#FFFFFF', buttonInk: '#262566' };

const strong = (v) => `<strong style="color:${C.ink};font-weight:600;">${v}</strong>`;

const EMAILS = {
  'confirm-signup': {
    preview: 'One tap and your photo booth is ready to set up.',
    title: 'Welcome to Beamwall',
    body: 'Confirm your email and you can start your first event. It only needs a name, and the link is ready to share in under a minute.',
    action: 'Confirm my email',
    footer: `This was sent to {{ .Email }} because someone signed up for Beamwall with it. Not you? Ignore this email and nothing happens.`,
  },
  invite: {
    preview: 'You have been invited to help run an event on Beamwall.',
    title: 'You are invited',
    body: 'Someone would like your help with an event on Beamwall, the photo booth and live wall that opens in any phone browser. Accept to set your password and join in.',
    action: 'Accept the invitation',
    footer: 'Not expecting this? You can ignore this email.',
  },
  'magic-link': {
    preview: 'Your sign-in link for Beamwall.',
    title: 'Here is your sign-in link',
    body: `Tap below to sign in as ${strong('{{ .Email }}')}. No password needed. The link works once and expires soon.`,
    action: 'Sign in to Beamwall',
    footer: 'Did not ask to sign in? Ignore this email and the link will expire by itself.',
  },
  'change-email': {
    preview: 'Confirm your new Beamwall email address.',
    title: 'Confirm your new email',
    body: `You asked to change your Beamwall sign-in email from ${strong('{{ .Email }}')} to ${strong('{{ .NewEmail }}')}. Confirm to make the switch.`,
    action: 'Confirm new email',
    footer: 'Did not ask for this? Do not confirm. Your current email stays in place, and it is worth changing your password.',
  },
  'reset-password': {
    preview: 'Choose a new Beamwall password.',
    title: 'Choose a new password',
    body: `We got a request to reset the password for ${strong('{{ .Email }}')}. The link works once and expires soon.`,
    action: 'Choose a new password',
    footer: 'Did not ask for this? Your password has not changed and you can ignore this email.',
  },
  reauthentication: {
    preview: 'Your Beamwall verification code.',
    title: 'Your verification code',
    body: 'Enter this code in Beamwall to confirm it is you. It expires soon.',
    code: '{{ .Token }}',
    footer: 'Never share this code. Beamwall will never ask you for it. Did not request it? You can ignore this email.',
  },
};

const actionBlock = (label) => `
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:28px auto 0;">
                <tr>
                  <td align="center" bgcolor="${C.button}" style="background-color:${C.button};border-radius:999px;">
                    <a href="{{ .ConfirmationURL }}" target="_blank" style="display:inline-block;padding:16px 34px;font-family:${FONT};font-size:16px;font-weight:600;line-height:20px;color:${C.buttonInk};text-decoration:none;border-radius:999px;">${label}</a>
                  </td>
                </tr>
              </table>
              <p style="margin:28px 0 0;text-align:center;font-family:${FONT};font-size:13px;line-height:1.6;color:${C.soft};">Button not working? Copy this link into your browser:<br><a href="{{ .ConfirmationURL }}" style="color:${C.ink};text-decoration:underline;word-break:break-all;">{{ .ConfirmationURL }}</a></p>`;

const codeBlock = (code) => `
              <p style="margin:26px 0 0;text-align:center;font-family:'SF Mono', Menlo, Consolas, monospace;font-size:34px;font-weight:700;letter-spacing:8px;line-height:1.3;color:${C.ink};">${code}</p>`;

const page = (e) => `<!-- Beamwall sign-in email. Written by scripts/build-auth-emails.mjs: change it there, not here. -->
<html>
<head><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="dark"></head>
<body style="margin:0;padding:0;background-color:${C.bg};">
  <div style="display:none;max-height:0;overflow:hidden;mso-hide:all;">${e.preview}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.bg}" style="background-color:${C.bg};">
    <tr>
      <td align="center" style="padding:36px 16px 44px;">
        <table role="presentation" width="520" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:520px;">
          <tr>
            <td align="center" style="padding:0 0 22px;font-family:${FONT};font-size:22px;font-weight:700;color:${C.ink};">Beamwall</td>
          </tr>
          <tr>
            <td bgcolor="${C.card}" style="background-color:${C.card};border:1px solid ${C.line};border-radius:28px;padding:32px 28px 34px;">
              <p style="margin:0;text-align:center;"><img src="${ART}/beamy-hello.png" width="112" height="100" alt="" style="display:inline-block;border:0;width:112px;height:100px;"></p>
              <h1 style="margin:16px 0 0;text-align:center;font-family:${FONT};font-size:26px;line-height:1.25;font-weight:700;color:${C.ink};">${e.title}</h1>
              <p style="margin:14px 0 0;text-align:center;font-family:${FONT};font-size:16px;line-height:1.6;color:${C.soft};">${e.body}</p>${e.code ? codeBlock(e.code) : actionBlock(e.action)}
            </td>
          </tr>
          <tr>
            <td align="center" style="padding:22px 20px 0;font-family:${FONT};font-size:13px;line-height:1.6;color:${C.soft};">${e.footer}<br><br><a href="https://beamwall.app" style="color:${C.soft};text-decoration:none;">beamwall.app</a></td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
`;

for (const [name, email] of Object.entries(EMAILS)) {
  writeFileSync(new URL(`../supabase/email-templates/${name}.html`, import.meta.url), page(email));
}
console.log(`wrote ${Object.keys(EMAILS).length} emails`);
