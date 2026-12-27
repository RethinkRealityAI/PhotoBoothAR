/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Theme packs — a FULL event theme, not a tint. A pack re-skins every guest
 * surface of a platform event in the client's own branding: the welcome
 * page, the booth splash, the booth chrome (glass, tabs, shutter), the
 * send-off screen and the live wall, including the CTAs. Beamwall's
 * periwinkle never shows on an event wearing a pack.
 *
 * Stored in jsonb that already exists (no migration):
 *   events.config.theme = { pack: 'island-golden-hour', colors?: {...} }
 * Absent/unknown = today's behaviour, byte-for-byte. Coded legacy events
 * never read it (runtime.ts only builds DB rows; EventContext gates on
 * source === 'db').
 *
 * A pack is DATA: tokens + chrome vars + fonts + a backdrop id. The CSS that
 * consumes the `--tp-*` vars is generic (src/styles/themePacks.css) and the
 * backdrop is looked up by id (components/theme/ThemePackBackdrop.tsx), so a
 * new pack = one entry here + one backdrop component. Every pack's text,
 * glass and CTA pairs are contrast-tested in themePacks.test.ts.
 *
 * PURE: no React, no DOM, no supabase import.
 */
import type { BrandingColors } from '../types';
import { brandingCssVars } from './branding';
import { normalizeHex } from './themeDerive';

export type ThemePackTone = 'dark' | 'light';

/** The pack's own chrome, as `--tp-*` CSS custom properties. */
export interface ThemePackChrome {
  /** Glass panel fill (cards, chips, the booth bars). */
  glass: string;
  /** Denser glass for sheets and the phone bezel. */
  glassStrong: string;
  /** Hairline edge on glass. */
  hair: string;
  /** The lit top rim of glass. */
  rim: string;
  /** Drop shadow colour under floating things. */
  shadow: string;
  /** Legibility scrim over busy backgrounds. */
  scrim: string;
  /** The primary CTA's fill (may be a gradient — the molten metal). */
  ctaBg: string;
  /** The DARKEST colour inside ctaBg: what the CTA ink is tested against. */
  ctaSolid: string;
  /** Text/icons on the CTA. */
  ctaInk: string;
  /** Halo round the CTA. */
  ctaGlow: string;
  /** The booth shutter's core. */
  shutterCore: string;
  /** The booth preview's empty screen (before anyone has snapped). */
  screen: string;
}

export interface ThemePackFonts {
  /** Names and headlines (e.g. the couple's names). */
  display: string;
  /** Weight the display face exists in (script faces have one; never fake bold). */
  displayWeight: number;
  /** Letter-spacing for the display face. */
  displayTracking: string;
  /** Taglines, eyebrows and small flourishes. */
  accent: string;
  /** Self-hosted @font-face sheet (root-relative). Never a remote URL:
   *  guest pages must not block on fonts.gstatic.com at a venue. */
  href: string;
}

export interface ThemePack {
  id: string;
  name: string;
  /** One line for the host's picker. */
  blurb: string;
  tone: ThemePackTone;
  /** The 7 colour tokens, in the BrandingColors shape so the SAME mapper
   *  (branding.brandingCssVars) fans them out to the legacy scale tokens
   *  (gold-*, noir-*, ivory, champagne) the booth's older screens name. */
  colors: Required<BrandingColors>;
  chrome: ThemePackChrome;
  fonts: ThemePackFonts;
  /** Backdrop component id (components/theme/ThemePackBackdrop.tsx). */
  backdrop: string;
  /** Picker swatches, left → right. */
  swatches: string[];
  /** The colours page text may sit directly over (the scene's darkest-lit
   *  text zones after its own shade), for the contrast test. */
  textFields: string[];
}

/* ── The packs ─────────────────────────────────────────────────────────── */

export const THEME_PACKS: readonly ThemePack[] = [
  {
    id: 'island-golden-hour',
    name: 'Island Golden Hour',
    blurb: 'A paper-cut island at sunset in molten gold, copper and verdigris.',
    tone: 'dark',
    colors: {
      accent: '#E2B04A', // molten gold
      accent2: '#F3D58A', // light gold
      accent3: '#B8742F', // copper
      brandBg: '#1A0F0B', // umber dusk
      brandSurface: '#2A1A12', // bronze shadow
      brandFg: '#FBF3E4', // ivory
      brandMuted: '#E6D2B4', // sand
    },
    chrome: {
      glass: 'rgba(40, 22, 14, 0.52)',
      glassStrong: 'rgba(30, 16, 10, 0.78)',
      hair: 'rgba(243, 213, 138, 0.24)',
      rim: 'rgba(255, 236, 196, 0.48)',
      shadow: 'rgba(24, 10, 4, 0.55)',
      scrim: 'rgba(22, 11, 6, 0.6)',
      ctaBg: 'linear-gradient(135deg, #F7DE98 0%, #E8B954 30%, #D29A3C 62%, #F1CB76 100%)',
      ctaSolid: '#D29A3C',
      ctaInk: '#241309',
      ctaGlow: 'rgba(232, 185, 84, 0.62)',
      shutterCore: 'radial-gradient(circle at 34% 28%, #FBE6A8 0%, #E2B04A 36%, #B8742F 68%, #5E3418 100%)',
      screen: 'radial-gradient(circle at 50% 34%, rgba(242, 176, 78, 0.42), transparent 62%), linear-gradient(180deg, #3B2216 0%, #150B07 100%)',
    },
    fonts: {
      display: '"Pinyon Script", "Instrument Serif", Georgia, serif',
      displayWeight: 400,
      displayTracking: '0',
      accent: '"Instrument Serif", Georgia, serif',
      href: '/fonts/theme-packs.css',
    },
    backdrop: 'island-golden-hour',
    swatches: ['#3D1A1F', '#C8662E', '#F2B04E', '#E2B04A', '#3F8577'],
    // The upper dusk sky (title zone on phones) and the left dusk shade the
    // scene lays under the desktop title column.
    textFields: ['#2E1419', '#4A1F1C', '#5A2A20'],
  },
  /* ── Event-kit packs (lib/wizard/eventKits): painted backdrops ─────────
     PaintedBackdrop (components/theme/packs) paints public/theme-packs/<id>/.
     textFields are sampled from each painting's upper sky, where the
     welcome title sits. */
  {
    id: 'christmas-village',
    name: 'Christmas Village',
    blurb: 'A paper-cut snowy village on Christmas Eve, in evergreen, cranberry and gold.',
    tone: 'dark',
    colors: {
      accent: '#E8BE62', // warm gold
      accent2: '#F6DC9A', // candlelight
      accent3: '#C8413F', // cranberry
      brandBg: '#0C211F', // night pine
      brandSurface: '#13302B', // evergreen
      brandFg: '#FBF6EA', // snow
      brandMuted: '#D9D3BE', // frost
    },
    chrome: {
      glass: 'rgba(8, 30, 27, 0.55)',
      glassStrong: 'rgba(6, 24, 22, 0.8)',
      hair: 'rgba(246, 220, 154, 0.24)',
      rim: 'rgba(255, 242, 210, 0.45)',
      shadow: 'rgba(2, 12, 10, 0.55)',
      scrim: 'rgba(5, 20, 18, 0.6)',
      ctaBg: 'linear-gradient(135deg, #FAE3A6 0%, #EBC067 34%, #D4A04A 66%, #F3D489 100%)',
      ctaSolid: '#D4A04A',
      ctaInk: '#1C1306',
      ctaGlow: 'rgba(235, 192, 103, 0.55)',
      shutterCore: 'radial-gradient(circle at 34% 28%, #FFF1C4 0%, #E8BE62 38%, #B8862F 70%, #5A3E12 100%)',
      screen: 'radial-gradient(circle at 50% 34%, rgba(232, 190, 98, 0.32), transparent 62%), linear-gradient(180deg, #17372F 0%, #081814 100%)',
    },
    fonts: {
      display: '"Cormorant Garamond", "Instrument Serif", Georgia, serif',
      displayWeight: 600,
      displayTracking: '0.01em',
      accent: '"Instrument Serif", Georgia, serif',
      href: '/fonts/theme-packs.css',
    },
    backdrop: 'christmas-village',
    swatches: ['#0C211F', '#1F5A44', '#C8413F', '#E8BE62', '#FBF6EA'],
    textFields: ['#0E2C2B', '#143532', '#1A3D38'],
  },
  /* A painted 70s beach-house Christmas (first worn by the Eden Christmas
     Beach Party): palette-knife impasto in peach, pool blue, cream and
     butter yellow with a Christmas red. textFields are sampled from the
     painting's dusk sky, where the welcome title sits. */
  {
    id: 'riviera-christmas',
    name: 'Riviera Christmas',
    blurb: 'A painted 70s beach-house Christmas: fringed parasols, palms in baubles, a cheetah and a glowing pool.',
    tone: 'dark',
    colors: {
      accent: '#F6A889', // peach
      accent2: '#F6D98B', // butter yellow
      accent3: '#D2414A', // Christmas red
      brandBg: '#14282C', // lagoon at dusk
      brandSurface: '#1F3A3F', // deep pool
      brandFg: '#FFF6EC', // cream linen
      brandMuted: '#F2DCCF', // blush
    },
    chrome: {
      glass: 'rgba(16, 38, 42, 0.55)',
      glassStrong: 'rgba(12, 30, 34, 0.82)',
      hair: 'rgba(246, 168, 137, 0.28)',
      rim: 'rgba(255, 236, 220, 0.45)',
      shadow: 'rgba(4, 14, 16, 0.55)',
      scrim: 'rgba(10, 24, 27, 0.6)',
      ctaBg: 'linear-gradient(135deg, #FFDDBF 0%, #F8B394 36%, #EC8A70 68%, #F9C9A4 100%)',
      ctaSolid: '#EC8A70',
      ctaInk: '#2A1208',
      ctaGlow: 'rgba(246, 168, 137, 0.55)',
      shutterCore: 'radial-gradient(circle at 34% 28%, #FFF1DE 0%, #F6A889 40%, #C9654E 72%, #5A2418 100%)',
      screen: 'radial-gradient(circle at 50% 34%, rgba(246, 168, 137, 0.3), transparent 62%), linear-gradient(180deg, #24444A 0%, #0B1A1D 100%)',
    },
    fonts: {
      display: '"Bodoni Moda", "Cormorant Garamond", Georgia, serif',
      displayWeight: 500,
      displayTracking: '0.02em',
      accent: '"Cormorant Garamond", "Instrument Serif", Georgia, serif',
      href: '/fonts/theme-packs.css',
    },
    backdrop: 'riviera-christmas',
    swatches: ['#14282C', '#7FB7C9', '#F6A889', '#F6D98B', '#D2414A'],
    textFields: ['#304D53', '#39555F', '#2C4D57'],
  },
  /* A holiday voyage through South East Asia (the cruise showcase): a white
     ship between limestone karsts at dusk, sky lanterns rising. Midnight navy
     and gold foil with lantern coral. textFields are sampled from the
     painting's upper sky, where the welcome title sits. */
  {
    id: 'voyage-horizon',
    name: 'Voyage Horizon',
    blurb: 'A travel-poster voyage at dusk: a white ship among emerald karsts, sky lanterns and gold foil on midnight navy.',
    tone: 'dark',
    colors: {
      accent: '#E9C77B', // gold foil
      accent2: '#F7E3AE', // champagne
      accent3: '#F08A5D', // lantern coral
      brandBg: '#0B1730', // midnight sea
      brandSurface: '#14274A', // deep navy
      brandFg: '#FBF3E0', // sailcloth cream
      brandMuted: '#D9D2C0', // sea mist
    },
    chrome: {
      glass: 'rgba(11, 23, 48, 0.55)',
      glassStrong: 'rgba(8, 17, 38, 0.82)',
      hair: 'rgba(233, 199, 123, 0.28)',
      rim: 'rgba(255, 243, 214, 0.45)',
      shadow: 'rgba(3, 8, 20, 0.55)',
      scrim: 'rgba(7, 14, 32, 0.6)',
      ctaBg: 'linear-gradient(135deg, #FFF3C9 0%, #F1D389 36%, #D3A552 68%, #F6E2A8 100%)',
      ctaSolid: '#D3A552',
      ctaInk: '#1B1405',
      ctaGlow: 'rgba(233, 199, 123, 0.55)',
      shutterCore: 'radial-gradient(circle at 34% 28%, #FFF6DC 0%, #E9C77B 40%, #B5843A 72%, #4E3610 100%)',
      screen: 'radial-gradient(circle at 50% 34%, rgba(240, 138, 93, 0.28), transparent 62%), linear-gradient(180deg, #1A2F57 0%, #070F22 100%)',
    },
    fonts: {
      display: '"Bodoni Moda", "Cormorant Garamond", Georgia, serif',
      displayWeight: 500,
      displayTracking: '0.03em',
      accent: '"Cormorant Garamond", "Instrument Serif", Georgia, serif',
      href: '/fonts/theme-packs.css',
    },
    backdrop: 'voyage-horizon',
    swatches: ['#0B1730', '#1F6F6B', '#F08A5D', '#E9C77B', '#FBF3E0'],
    textFields: ['#121F38', '#1B2B45', '#2E3752'],
  },
  {
    id: 'garden-romance',
    name: 'Garden Romance',
    blurb: 'Paper-cut peonies and roses on deep sage, lit with champagne gold.',
    tone: 'dark',
    colors: {
      accent: '#E6C88A', // champagne gold
      accent2: '#F3E2B8', // ivory gold
      accent3: '#E3A9A0', // blush
      brandBg: '#101B16', // deep sage
      brandSurface: '#182821', // eucalyptus
      brandFg: '#FBF7EF', // ivory
      brandMuted: '#D8D3C2', // linen
    },
    chrome: {
      glass: 'rgba(14, 26, 20, 0.55)',
      glassStrong: 'rgba(10, 20, 15, 0.8)',
      hair: 'rgba(243, 226, 184, 0.24)',
      rim: 'rgba(255, 246, 226, 0.45)',
      shadow: 'rgba(4, 10, 7, 0.55)',
      scrim: 'rgba(8, 16, 12, 0.6)',
      ctaBg: 'linear-gradient(135deg, #FBEFCF 0%, #EBD29B 34%, #D6B472 66%, #F4E2B3 100%)',
      ctaSolid: '#D6B472',
      ctaInk: '#1E1709',
      ctaGlow: 'rgba(230, 200, 138, 0.55)',
      shutterCore: 'radial-gradient(circle at 34% 28%, #FFF6DE 0%, #E6C88A 40%, #B3904F 70%, #5E4A22 100%)',
      screen: 'radial-gradient(circle at 50% 34%, rgba(227, 169, 160, 0.3), transparent 62%), linear-gradient(180deg, #22342B 0%, #0B140F 100%)',
    },
    fonts: {
      display: '"Pinyon Script", "Instrument Serif", Georgia, serif',
      displayWeight: 400,
      displayTracking: '0',
      accent: '"Instrument Serif", Georgia, serif',
      href: '/fonts/theme-packs.css',
    },
    backdrop: 'garden-romance',
    swatches: ['#101B16', '#4F6B57', '#E3A9A0', '#E6C88A', '#FBF7EF'],
    textFields: ['#131E18', '#1A2823', '#26342C'],
  },
  {
    id: 'balloon-party',
    name: 'Balloon Party',
    blurb: 'Paper-cut balloons, streamers and a candlelit cake on festive plum.',
    tone: 'dark',
    colors: {
      accent: '#FFC94D', // sunny gold
      accent2: '#FF9CCB', // bubblegum
      accent3: '#FF7A6B', // coral
      brandBg: '#2A1430', // plum night
      brandSurface: '#3A1D41', // plum
      brandFg: '#FFFFFF',
      brandMuted: '#F1DDEB', // lilac mist
    },
    chrome: {
      glass: 'rgba(42, 16, 46, 0.58)',
      glassStrong: 'rgba(32, 12, 36, 0.82)',
      hair: 'rgba(255, 201, 77, 0.26)',
      rim: 'rgba(255, 236, 246, 0.45)',
      shadow: 'rgba(16, 4, 18, 0.55)',
      scrim: 'rgba(30, 10, 34, 0.6)',
      ctaBg: 'linear-gradient(135deg, #FFE7A3 0%, #FFCE5C 36%, #F2AE3A 68%, #FFDA7E 100%)',
      ctaSolid: '#F2AE3A',
      ctaInk: '#2A1206',
      ctaGlow: 'rgba(255, 201, 77, 0.6)',
      shutterCore: 'radial-gradient(circle at 34% 28%, #FFF3C4 0%, #FFC94D 36%, #FF7A6B 70%, #7A2B4E 100%)',
      screen: 'radial-gradient(circle at 50% 34%, rgba(255, 111, 174, 0.38), transparent 62%), linear-gradient(180deg, #4B2550 0%, #1C0B21 100%)',
    },
    fonts: {
      display: '"Bricolage Grotesque Variable", "Bricolage Grotesque", ui-sans-serif, system-ui, sans-serif',
      displayWeight: 700,
      displayTracking: '-0.01em',
      accent: '"Instrument Serif", Georgia, serif',
      href: '/fonts/theme-packs.css',
    },
    backdrop: 'balloon-party',
    swatches: ['#2A1430', '#C9A8FF', '#FF7A6B', '#FF9CCB', '#FFC94D'],
    textFields: ['#774C6C', '#724768', '#6F4363'],
  },
  {
    id: 'midnight-sparkle',
    name: 'Midnight Sparkle',
    blurb: 'Paper-cut rooftop fireworks and string lights in midnight navy and champagne.',
    tone: 'dark',
    colors: {
      accent: '#E9C877', // champagne
      accent2: '#F7E3AE', // pale gold
      accent3: '#B9C3D9', // silver
      brandBg: '#0B1230', // midnight
      brandSurface: '#131C42', // navy
      brandFg: '#F8F6F0', // pearl
      brandMuted: '#D3D7E6', // frost silver
    },
    chrome: {
      glass: 'rgba(10, 16, 44, 0.56)',
      glassStrong: 'rgba(8, 12, 34, 0.82)',
      hair: 'rgba(247, 227, 174, 0.24)',
      rim: 'rgba(240, 244, 255, 0.45)',
      shadow: 'rgba(2, 4, 16, 0.55)',
      scrim: 'rgba(6, 10, 30, 0.6)',
      ctaBg: 'linear-gradient(135deg, #FBEAB9 0%, #EBCB7C 34%, #D3AC56 66%, #F5DD99 100%)',
      ctaSolid: '#D3AC56',
      ctaInk: '#171204',
      ctaGlow: 'rgba(233, 200, 119, 0.55)',
      shutterCore: 'radial-gradient(circle at 34% 28%, #FFF4CF 0%, #E9C877 38%, #A98A3E 70%, #2C2A3E 100%)',
      screen: 'radial-gradient(circle at 50% 34%, rgba(233, 200, 119, 0.3), transparent 62%), linear-gradient(180deg, #1C2756 0%, #070B22 100%)',
    },
    fonts: {
      display: '"Cormorant Garamond", "Instrument Serif", Georgia, serif',
      displayWeight: 500,
      displayTracking: '0.04em',
      accent: '"Instrument Serif", Georgia, serif',
      href: '/fonts/theme-packs.css',
    },
    backdrop: 'midnight-sparkle',
    swatches: ['#0B1230', '#2A3A78', '#B9C3D9', '#E9C877', '#F8F6F0'],
    textFields: ['#021933', '#07213D', '#122033'],
  },
  {
    id: 'pink-noir',
    name: 'Pink Noir',
    blurb: 'A magazine-cover soirée in hot pink and gold: black velvet, gilded light and roses.',
    tone: 'dark',
    colors: {
      accent: '#FF1493', // hot pink (the client's cover pink)
      accent2: '#F5C451', // gilded gold
      accent3: '#FFD98A', // champagne gold
      brandBg: '#0A0507', // black velvet
      brandSurface: '#1C0C14', // aubergine shadow
      brandFg: '#FFF4F8', // pearl
      brandMuted: '#F3D6B0', // champagne
    },
    chrome: {
      glass: 'rgba(22, 8, 16, 0.56)',
      glassStrong: 'rgba(14, 5, 10, 0.84)',
      hair: 'rgba(245, 196, 81, 0.34)',
      rim: 'rgba(245, 196, 81, 0.55)',
      shadow: 'rgba(4, 0, 2, 0.6)',
      scrim: 'rgba(8, 2, 6, 0.62)',
      ctaBg: 'linear-gradient(135deg, #FF1493 0%, #E0117F 50%, #B8126A 100%)',
      ctaSolid: '#E0117F',
      ctaInk: '#FFFFFF',
      ctaGlow: 'rgba(245, 196, 81, 0.55)',
      shutterCore: 'radial-gradient(circle at 34% 28%, #FFF1C9 0%, #F5C451 30%, #FF1493 62%, #3A0A22 100%)',
      screen: 'radial-gradient(circle at 30% 24%, rgba(245, 196, 81, 0.26), transparent 52%), radial-gradient(circle at 66% 62%, rgba(255, 20, 147, 0.34), transparent 60%), linear-gradient(180deg, #24101A 0%, #070305 100%)',
    },
    fonts: {
      display: '"Playfair Display", "Instrument Serif", Georgia, serif',
      displayWeight: 700,
      displayTracking: '0.01em',
      accent: '"Playfair Display", "Instrument Serif", Georgia, serif',
      href: '/fonts/theme-packs.css',
    },
    backdrop: 'pink-noir',
    swatches: ['#0A0507', '#FF1493', '#E0117F', '#F5C451', '#FFD98A'],
    textFields: ['#120509', '#1E0A12', '#2A0C18'],
  },
  /* Lavender alpenglow over coastal mountains and a still lake (first worn
     by Ash's Hyrox Queen 35th): pines, a paddle board, a gold finish-line
     ribbon, a coffee and a doodle by the water, the Sagittarius stars in gold.
     textFields are sampled from the painting's upper sky. */
  {
    id: 'alpine-lavender',
    name: 'Alpine Lavender',
    blurb: 'Lavender alpenglow over mountains and a still lake: pines, a paddle board and a gold finish-line ribbon.',
    tone: 'dark',
    colors: {
      accent: '#B9A6F0', // lavender
      accent2: '#F1CF77', // finish-line gold
      accent3: '#F4A9B8', // alpenglow pink
      brandBg: '#15102A', // night over the lake
      brandSurface: '#241B42', // deep dusk
      brandFg: '#FBF8FF', // snow
      brandMuted: '#D8CFF3', // lilac mist
    },
    chrome: {
      glass: 'rgba(20, 14, 42, 0.58)',
      glassStrong: 'rgba(14, 10, 32, 0.84)',
      hair: 'rgba(185, 166, 240, 0.3)',
      rim: 'rgba(232, 224, 255, 0.45)',
      shadow: 'rgba(6, 3, 16, 0.6)',
      scrim: 'rgba(12, 8, 28, 0.62)',
      ctaBg: 'linear-gradient(135deg, #E4DAFF 0%, #BFA9F5 38%, #9C84E6 70%, #D6C8FF 100%)',
      ctaSolid: '#9C84E6',
      ctaInk: '#140C2C',
      ctaGlow: 'rgba(185, 166, 240, 0.55)',
      shutterCore: 'radial-gradient(circle at 34% 28%, #FFF6D6 0%, #F1CF77 34%, #B98A35 66%, #3A2A10 100%)',
      screen: 'radial-gradient(circle at 50% 34%, rgba(185, 166, 240, 0.32), transparent 62%), linear-gradient(180deg, #2A2050 0%, #0B0818 100%)',
    },
    fonts: {
      display: '"Bodoni Moda", "Cormorant Garamond", Georgia, serif',
      displayWeight: 500,
      displayTracking: '0.01em',
      accent: '"Cormorant Garamond", "Instrument Serif", Georgia, serif',
      href: '/fonts/theme-packs.css',
    },
    backdrop: 'alpine-lavender',
    swatches: ['#15102A', '#433870', '#9C84E6', '#B9A6F0', '#F1CF77'],
    textFields: ['#493D76', '#5D4A85', '#6E5794'],
  },
  /* The Southern Cross over a calm sea, seen from a captain's bridge (first
     worn by Captain Brendan's 39th): a lit cruise ship, a brass wheel, gold
     stars. textFields are sampled from the painting's upper sky. */
  {
    id: 'southern-cross',
    name: 'Southern Cross',
    blurb: 'A clear night at sea under the Southern Cross: a lit cruise ship, a brass captain’s wheel and gold stars on deep navy.',
    tone: 'dark',
    colors: {
      accent: '#E9C77B', // gold foil
      accent2: '#F7E3AE', // champagne
      accent3: '#4FD1C5', // tropical turquoise
      brandBg: '#071429', // night sea
      brandSurface: '#10284A', // deep navy
      brandFg: '#FBF3E0', // sailcloth cream
      brandMuted: '#D9D2C0', // sea mist
    },
    chrome: {
      glass: 'rgba(11, 23, 48, 0.55)',
      glassStrong: 'rgba(8, 17, 38, 0.82)',
      hair: 'rgba(233, 199, 123, 0.28)',
      rim: 'rgba(255, 243, 214, 0.45)',
      shadow: 'rgba(3, 8, 20, 0.55)',
      scrim: 'rgba(7, 14, 32, 0.6)',
      ctaBg: 'linear-gradient(135deg, #FFF3C9 0%, #F1D389 36%, #D3A552 68%, #F6E2A8 100%)',
      ctaSolid: '#D3A552',
      ctaInk: '#1B1405',
      ctaGlow: 'rgba(233, 199, 123, 0.55)',
      shutterCore: 'radial-gradient(circle at 34% 28%, #FFF6DC 0%, #E9C77B 40%, #B5843A 72%, #4E3610 100%)',
      screen: 'radial-gradient(circle at 50% 34%, rgba(79, 209, 197, 0.24), transparent 62%), linear-gradient(180deg, #1A2F57 0%, #070F22 100%)',
    },
    fonts: {
      display: '"Bodoni Moda", "Cormorant Garamond", Georgia, serif',
      displayWeight: 500,
      displayTracking: '0.03em',
      accent: '"Cormorant Garamond", "Instrument Serif", Georgia, serif',
      href: '/fonts/theme-packs.css',
    },
    backdrop: 'southern-cross',
    swatches: ['#071429', '#1B4B6B', '#4FD1C5', '#E9C77B', '#FBF3E0'],
    textFields: ['#202736', '#454D64', '#555F71'],
  },
];

export function themePackById(id: unknown): ThemePack | undefined {
  return typeof id === 'string' ? THEME_PACKS.find((p) => p.id === id) : undefined;
}

/* ── Stored shape ─────────────────────────────────────────────────────── */

/** `events.config.theme`: the pack plus optional host colour overrides. */
export interface EventTheme {
  pack: string;
  /** Per-event tweaks on top of the pack (validated hex only). */
  colors?: BrandingColors;
}

const COLOR_KEYS: readonly (keyof BrandingColors)[] = [
  'accent', 'accent2', 'accent3', 'brandBg', 'brandSurface', 'brandFg', 'brandMuted',
];

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Total coercion of a stored `events.config.theme`. Unknown pack, wrong
 * shape or `null` → undefined (the caller keeps today's look). Invalid colour
 * overrides are dropped one by one; an empty override set is not stored.
 */
export function normalizeEventTheme(raw: unknown): EventTheme | undefined {
  if (!isRecord(raw)) return undefined;
  const pack = themePackById(raw.pack);
  if (!pack) return undefined;
  const colors: BrandingColors = {};
  if (isRecord(raw.colors)) {
    for (const k of COLOR_KEYS) {
      const hex = normalizeHex(raw.colors[k]);
      if (hex !== null) colors[k] = hex;
    }
  }
  return Object.keys(colors).length > 0 ? { pack: pack.id, colors } : { pack: pack.id };
}

/**
 * Every CSS custom property a theme sets on `:root[data-event=…]`: the 8
 * semantic tokens (+ the legacy scale tokens and `--on-accent`, through the
 * same mapper Branding uses), the pack chrome as `--tp-*`, and the fonts.
 * null for an unknown pack.
 */
export function themePackVars(theme: EventTheme | undefined): Record<string, string> | null {
  const pack = theme ? themePackById(theme.pack) : undefined;
  if (!pack || !theme) return null;
  const colors: BrandingColors = { ...pack.colors, ...(theme.colors ?? {}) };
  const c = pack.chrome;
  return {
    ...brandingCssVars({ colors }),
    '--tp-glass': c.glass,
    '--tp-glass-strong': c.glassStrong,
    '--tp-hair': c.hair,
    '--tp-rim': c.rim,
    '--tp-shadow': c.shadow,
    '--tp-scrim': c.scrim,
    '--tp-cta-bg': c.ctaBg,
    '--tp-cta-ink': c.ctaInk,
    '--tp-cta-glow': c.ctaGlow,
    '--tp-shutter-core': c.shutterCore,
    '--tp-screen': c.screen,
    '--tp-font-display': pack.fonts.display,
    '--tp-font-display-weight': String(pack.fonts.displayWeight),
    '--tp-font-display-tracking': pack.fonts.displayTracking,
    '--tp-font-accent': pack.fonts.accent,
    // The classic serif utility (font-serif) takes the pack's accent face,
    // so every older headline in the booth wears it too.
    '--font-serif': pack.fonts.accent,
    '--font-script': pack.fonts.display,
  };
}

/** The tone a theme's guest pages take (welcome, splash, wall chrome). */
export function themeTone(theme: EventTheme | undefined): ThemePackTone | undefined {
  return theme ? themePackById(theme.pack)?.tone : undefined;
}
