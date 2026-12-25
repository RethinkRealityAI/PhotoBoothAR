/**
 * Pictures for the new-host emails: real product screens beside Beamy on the
 * brand's dusk field. Writes public/email/journey/v1/<id>.jpg (1120x640).
 *   node scripts/host-email-art/make.cjs   (CHROMIUM=<path> to use an installed browser)
 * Sent emails keep pointing at these files: never repaint one in place, make a
 * v2 folder and bump ART.version in supabase/functions/host-journey/journey.ts.
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '../..');
const out = path.join(root, 'public/email/journey/v1');
const uri = (p, type) => `data:${type};base64,${fs.readFileSync(path.join(root, p)).toString('base64')}`;
const shot = (n) => uri(`public/guides/screens/${n}.webp`, 'image/webp');
const beamy = uri('public/mascot/beamy-greet.webp', 'image/webp');

const phone = (n, x, y, w, r) => `<div class="phone" style="left:${x}px;top:${y}px;width:${w}px;transform:rotate(${r}deg)"><img src="${shot(n)}"></div>`;
const screen = (n, x, y, w, r = 0) => `<div class="screen" style="left:${x}px;top:${y}px;width:${w}px;transform:rotate(${r}deg)"><img src="${shot(n)}"></div>`;
const mascot = (x, y, w, flip = false) => `<div class="floor" style="left:${x + w * 0.2}px;top:${y + w * 0.82}px;width:${w * 0.6}px;height:${w * 0.13}px"></div><img class="beamy" src="${beamy}" style="left:${x}px;top:${y}px;width:${w}px;${flip ? 'transform:scaleX(-1)' : ''}">`;

const scenes = {
  welcome: phone('guest-welcome', 650, 60, 330, 5) + mascot(150, 150, 440),
  looks: phone('guest-crown', 165, 110, 280, -7) + phone('guest-scenes', 675, 110, 280, 7) + phone('guest-frame', 405, 50, 310, 0),
  send: phone('guest-send', 170, 55, 330, -5) + mascot(600, 170, 410, true),
  wall: screen('wall-gallery', 70, 55, 770) + mascot(740, 270, 370, true),
  prints: screen('wall-grid', 330, 60, 760, 3) + mascot(40, 200, 400),
};

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
  const page = await browser.newPage({ viewport: { width: 1120, height: 640 } });
  for (const [id, body] of Object.entries(scenes)) {
    await page.setContent(`<style>
      body{margin:0;width:1120px;height:640px;overflow:hidden;position:relative;
        background:radial-gradient(60% 70% at 26% 30%,#8A86F0 0,transparent 70%),radial-gradient(50% 60% at 82% 82%,#F2A7C6 0,transparent 72%),linear-gradient(150deg,#4A46BC,#2F2C86)}
      .phone,.screen{position:absolute;overflow:hidden;background:#14122F;box-shadow:0 30px 60px rgba(16,12,60,.45)}
      .phone{border-radius:44px;border:9px solid #14122F}
      .screen{border-radius:22px;border:10px solid #14122F}
      .phone img,.screen img{display:block;width:100%}
      .beamy{position:absolute}
      .floor{position:absolute;border-radius:50%;background:rgba(20,14,70,.5);filter:blur(14px)}
    </style>${body}`, { waitUntil: 'load' });
    await page.screenshot({ path: path.join(out, `${id}.jpg`), type: 'jpeg', quality: 84 });
  }
  await browser.close();
})();
