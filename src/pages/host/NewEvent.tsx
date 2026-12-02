/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * /host/new — event creation, two ways into the same wizard state:
 *   ✨ Concierge (default): describe the event in chat; the AI (or the local
 *      keyword planner when AI is unprovisioned) fills name/style/link/date,
 *      then jump straight to review.
 *   Manual: the classic three steps —
 *   1. Basics (name, type, optional date)
 *   2. Slug (auto-suggested, live-validated; server has the final word)
 *   3. Create → success screen with guest link + QR + Open studio.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useReducedMotion } from 'motion/react';
import { ArrowLeft, ArrowRight, Check, ImagePlus, Info, Loader2, Printer, Rocket, Settings2, Sparkles } from 'lucide-react';
import { slugify, SLUG_RE, RESERVED_SLUGS } from '../../lib/slug';
import { createEvent, updateEventConfig, goLive as takeEventLive, fetchEventStatus, isSlugVisiblyTaken, type CreateEventError, type HostEventRow } from '../../lib/host';
import { themeMagic } from '../../components/magic/Magic';
import { BeamyBeside, GoLiveBurst } from '../../components/magic/moments/hostWizard';
import { wizardLook } from './wizard/wizardTheme';
import { accentThemePatch, EVENT_TEMPLATES, paletteThemePatch, templateById, templateConfigPatch } from '../../lib/eventTemplates';
import { deriveTheme, type ExtractedPalette } from '../../lib/themeDerive';
import { accentHexesFor, seededLooks } from '../../lib/themeMatch';
import { humanDate } from '../../lib/eventList';
import { lockedReason, resolveFeatures } from '../../lib/features';
import { uploadAsset } from '../../lib/db';
import LooksPicker from '../../components/host/LooksPicker';
import ShareActions from '../../components/host/ShareActions';
import ColourChooser from '../../components/host/ColourChooser';
import { designEvent, fillPlanGaps, normalizePlan, secondAccentFromPalette, type ChatMessage, type DesignImage, type EventPlan } from '../../lib/eventDesigner';
import { executeAction, offlineReplyFor, type CopilotCtx } from '../../lib/copilot';
import type { EventBrief } from '../../lib/eventBrief';
import { conciergeSuggestionsFor, greetingFor } from '../../lib/hostChips';
import { checklistFromSnapshot, computeChecklist, missingIds } from '../../lib/eventChecklist';
import { packAction, packForEventType } from '../../lib/contentPacks';
import { generateEventCopy } from '../../lib/eventCopy';
import { fetchChallengesResult } from '../../lib/db';
import { fileToImagePart } from '../../lib/imageInput';
import CopilotChat from '../../components/copilot/CopilotChat';
import ChatComposer from '../../components/copilot/ChatComposer';
import { loadEventSnapshot, snapshotMetaFromRow, type EventSnapshot } from '../../lib/eventSnapshot';
import { useKeyboardInset } from '../../components/copilot/useKeyboardInset';
import { applySurfaceMessages, getPath, setPath, type A2uiActionEvent, type SurfaceState } from '../../lib/a2ui';
import A2uiSurface from '../../components/a2ui/A2uiSurface';
import TemplatePreview from '../../components/ui/TemplatePreview';

const inputClass =
  'w-full rounded-xl bg-white/[0.04] border border-white/10 px-4 py-3 text-sm text-brand-fg ' +
  'placeholder:text-brand-muted/40 outline-none transition focus:border-[color:var(--color-accent)]/60 ' +
  'focus:bg-white/[0.06]';

type SlugHint =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'ok' }
  | { kind: 'invalid'; message: string }
  | { kind: 'taken' };

function slugClientError(slug: string): string | null {
  if (!slug) return 'Pick a link for your event.';
  if (!SLUG_RE.test(slug)) return 'Use 2–63 lowercase letters, numbers and dashes, starting with a letter or number.';
  if (RESERVED_SLUGS.has(slug)) return 'That link is reserved — try another.';
  return null;
}

const CHAT_STORE_KEY = 'beamwall:concierge:v1';

// Greeting + suggestion chips come from the shared registry (hostChips.ts);
// the build-phase greeting is computed per event below, from what the
// checklist says is still missing.
const CHAT_GREETING = greetingFor({ mode: 'concierge' });
const CHAT_SUGGESTIONS = conciergeSuggestionsFor();

/** A brand-new event is created on the free plan. When that plan has no
 *  keepsake cards, a remote event (which IS a keepsake card) would hit an
 *  upgrade prompt straight after create — say so before, not after. */
const NEW_EVENT_HAS_CARDS = resolveFeatures({ eventTier: 'free' }).cardsStandard;
const REMOTE_PLAN_NOTE = NEW_EVENT_HAS_CARDS
  ? null
  : `${lockedReason('cardsStandard')} A remote event is a shared keepsake card, so you’ll be asked to upgrade before guests can add to it.`;

/** What the starter-pack seed did, for the success banner. `null` = nothing
 *  to say (the host unticked it, or the event already had challenges). */
type SeedNote = { tone: 'ok' | 'warn'; text: string } | null;

/**
 * Seed the pack + keepsake card for a freshly created event through the SAME
 * `executeAction` path the copilot's confirm cards use (RLS-scoped inserts).
 * Idempotent: an event that already has challenges is left alone. Sequential
 * on purpose — a midway failure still leaves N real rows, and the banner says
 * exactly how many landed.
 */
async function seedStarterPack(ev: HostEventRow, ctx: CopilotCtx): Promise<SeedNote> {
  const existing = await fetchChallengesResult(ev.slug);
  if (existing.failed) {
    return { tone: 'warn', text: 'We couldn’t check your challenges, so the starter pack was skipped — it’s one tap away in Challenges.' };
  }
  if (existing.rows.length > 0) return null;
  const pack = packForEventType(ev.event_type);
  const total = pack.challenges.length;
  const packRes = await executeAction(packAction(pack), ctx);
  // Count what actually landed rather than parsing the summary line: the
  // re-read is the truth a midway failure cannot fake.
  const after = await fetchChallengesResult(ev.slug);
  const added = packRes.ok && !after.failed ? after.rows.length : 0;
  if (added === 0) {
    return { tone: 'warn', text: 'We couldn’t add the starter pack — it’s one tap away in Challenges.' };
  }
  const cardRes = await executeAction(
    { tool: 'create_card', proposal: { cardTitle: pack.cardTitle(ev.name), recipientName: '', cardTemplate: pack.cardTemplate, deadline: '' } },
    ctx,
  );
  const cardText = cardRes.ok ? ' and a keepsake card' : '';
  const cardWarn = cardRes.ok ? '' : ' The keepsake card didn’t save — make one in Cards.';
  if (added < total) {
    return { tone: 'warn', text: `Added ${added} of ${total} starter challenges${cardText} — the rest are one tap away in Challenges.${cardWarn}` };
  }
  return { tone: cardRes.ok ? 'ok' : 'warn', text: `Starter pack added: ${added} challenges${cardText}.${cardWarn}` };
}

/** A transcript entry: the wire ChatMessage plus the id of the A2UI surface
 *  (generative UI card) streamed with that assistant turn, if any.
 *  `localOnly` marks client-injected nudges (e.g. "name it first") that must
 *  NOT be sent to the agent — two adjacent assistant turns violate Gemini's
 *  user/model role alternation and 400 the whole conversation. */
interface ChatItem extends ChatMessage {
  surfaceId?: string;
  localOnly?: boolean;
  /** Object URL of a photo the host attached to this turn (thumbnail only;
   *  never sent on the wire, dropped on restore — it dies with the page). */
  imageUrl?: string;
}

export default function NewEvent() {
  const navigate = useNavigate();
  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Step 1
  const [name, setName] = useState('');
  const [templateId, setTemplateId] = useState('wedding');
  const [remote, setRemote] = useState(false);
  const [accent, setAccent] = useState<string | null>(null);
  /** "Build a look from my colour": the whole theme derives from the accent. */
  const [derivedLook, setDerivedLook] = useState(false);
  const [date, setDate] = useState('');
  /** Read off an uploaded poster/invitation (absent until the edge fn ships it). */
  const [venue, setVenue] = useState<string | null>(null);
  const [palette, setPalette] = useState<ExtractedPalette | null>(null);
  /** The invitation/poster the host designed from — uploaded after create. */
  const [poster, setPoster] = useState<File | null>(null);
  const template = templateById(templateId) ?? EVENT_TEMPLATES[0];
  // One theme source for the preview AND the create patch, so what the host
  // previews is what the event gets: a poster's palette, else a look built
  // from the chosen colour, else the template's own tokens (+ accent patch).
  const themeOverride: Record<string, string> | null = (() => {
    const fromPoster = paletteThemePatch(palette);
    if (Object.keys(fromPoster).length > 0) return fromPoster;
    if (derivedLook && accent) return deriveTheme(accent, 'dark');
    return null;
  })();
  const effectiveAccent = accent ?? palette?.accent ?? null;

  // Step 2
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [slugHint, setSlugHint] = useState<SlugHint>({ kind: 'idle' });
  const checkSeq = useRef(0);

  // Step 3
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [created, setCreated] = useState<HostEventRow | null>(null);
  /** Both template-seed attempts failed — the event exists but opened plain. */
  const [seedFailed, setSeedFailed] = useState(false);
  const [goingLive, setGoingLive] = useState(false);
  const [wentLive, setWentLive] = useState(false);
  /** Bumps when going live succeeds here: the burst and Beamy's dance. */
  const [liveBeat, setLiveBeat] = useState(0);
  const [goLiveError, setGoLiveError] = useState<string | null>(null);
  /** Outcome of the starter-pack seed, shown beside the seed-failed line. */
  const [seedNote, setSeedNote] = useState<SeedNote>(null);
  /** The config the create flow wrote — what LooksPicker starts from. */
  const [createdConfig, setCreatedConfig] = useState<Record<string, unknown> | null>(null);
  const [posterNote, setPosterNote] = useState<string | null>(null);
  const reduced = useReducedMotion() ?? false;

  // ── What the concierge learned (who / mood / colours / avoid) and whether
  //    to seed the starter pack + keepsake card on create. The brief is
  //    written to events.config.brief so every later agent shares it. ──
  const [brief, setBrief] = useState<EventBrief | null>(null);
  const [seedPack, setSeedPack] = useState(true);

  // ── Post-create build phase: the same chat continues, now event-aware, so
  //    the host adds frame/filter/3D/challenges, tests, and goes live inline. ──
  const [buildSnapshot, setBuildSnapshot] = useState<EventSnapshot | null>(null);
  /** The build-phase snapshot load threw — show a retry, never an endless spinner. */
  const [buildFailed, setBuildFailed] = useState(false);

  // ── Concierge chat (default path; the greeting lives outside the
  //    transcript so the edge fn always sees a user-first conversation) ──
  const [concierge, setConcierge] = useState(true);
  const [chatMessages, setChatMessages] = useState<ChatItem[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const chatInputRef = useRef<HTMLTextAreaElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const kbInset = useKeyboardInset();

  // ── A2UI surfaces (generative UI): each concierge turn streams an A2UI
  //    plan-editor card; the reducer folds the messages into surface state
  //    and the chat renders each surface under its assistant bubble. ──
  const [surfaces, setSurfaces] = useState<Record<string, SurfaceState>>({});

  // Persist the conversation across accidental refreshes (session-scoped;
  // cleared on successful create). Everything stored is plain JSON.
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(CHAT_STORE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as { chat?: ChatItem[]; surfaces?: Record<string, SurfaceState> };
      // A saved object URL is dead after a reload — drop it, keep the text.
      if (Array.isArray(saved.chat) && saved.chat.length > 0) setChatMessages(saved.chat.map(({ imageUrl: _dead, ...m }) => m));
      if (saved.surfaces && typeof saved.surfaces === 'object') setSurfaces(saved.surfaces);
    } catch { /* corrupt entry → start fresh */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    try {
      if (chatMessages.length > 0) {
        sessionStorage.setItem(CHAT_STORE_KEY, JSON.stringify({ chat: chatMessages, surfaces }));
      }
    } catch { /* storage full/blocked — persistence is best-effort */ }
  }, [chatMessages, surfaces]);

  const handleSurfaceData = useCallback((surfaceId: string, path: string, value: unknown) => {
    setSurfaces((s) => {
      const surf = s[surfaceId];
      if (!surf) return s;
      const model = setPath(surf.dataModel, path, value);
      const dataModel =
        model !== null && typeof model === 'object' && !Array.isArray(model)
          ? (model as Record<string, unknown>)
          : {};
      return { ...s, [surfaceId]: { ...surf, dataModel } };
    });
  }, []);

  /** Local nudge from the concierge UI — never sent to the agent. */
  const nudge = useCallback((content: string) => {
    setChatMessages((m) => [...m, { role: 'assistant', content, localOnly: true }]);
  }, []);

  /**
   * THE single confirm path: every route into review (card button, bottom
   * button) validates and applies the same plan the same way, so edits can
   * never be silently dropped and invalid slugs are caught before create.
   */
  const confirmPlan = useCallback((plan: ReturnType<typeof normalizePlan>, opts?: { seedPack?: boolean }) => {
    if (!plan.name) {
      nudge('Give your event a name first — type it in the card or tell me here.');
      return;
    }
    const finalSlug = plan.slug ?? slugify(plan.name);
    const slugErr = slugClientError(finalSlug);
    if (slugErr) {
      nudge(`That guest link won't work: ${slugErr} Edit the link in the card and confirm again.`);
      return;
    }
    // Confirm is authoritative: the (card-edited) plan replaces the wizard state.
    setName(plan.name);
    setTemplateId(plan.templateId);
    setRemote(plan.remote);
    setAccent(plan.accent);
    setDate(plan.date ?? '');
    setSlug(finalSlug);
    setSlugTouched(true);
    // The latest NON-null brief wins — a card confirmed after a plain turn must
    // not erase what an earlier turn learned.
    if (plan.brief) setBrief(plan.brief);
    // Poster facts follow the same latest-non-null rule: a later plain turn's
    // card has no palette and must not erase what the photo turn read.
    if (plan.venue) setVenue(plan.venue);
    if (plan.palette) setPalette(plan.palette);
    if (opts?.seedPack !== undefined) setSeedPack(opts.seedPack);
    setStep(3);
  }, [nudge]);

  /** The card's `/plan` model carries `seedPack` beside the plan fields
   *  (default ON); absent reads as ON, only an explicit untick turns it off. */
  const seedPackFromContext = (raw: unknown): boolean =>
    !(raw !== null && typeof raw === 'object' && (raw as { seedPack?: unknown }).seedPack === false);

  const handleSurfaceAction = useCallback((event: A2uiActionEvent) => {
    if (event.name === 'confirm_plan') {
      confirmPlan(normalizePlan(event.context.plan), { seedPack: seedPackFromContext(event.context.plan) });
      return;
    }
    if (event.name === 'set_it_all_up') {
      // "Set it all up for me": fill every open field from the brief, force
      // the starter pack on, and go straight to review — no further questions.
      const plan = normalizePlan(event.context.plan);
      confirmPlan(fillPlanGaps(plan, plan.brief ?? brief), { seedPack: true });
    }
  }, [confirmPlan, brief]);

  useEffect(() => {
    chatScrollRef.current?.scrollTo({ top: chatScrollRef.current.scrollHeight, behavior: reduced ? 'auto' : 'smooth' });
  }, [chatMessages, chatBusy, reduced]);

  /** Chat drives the SAME wizard state as the manual form — only fields the
   *  planner actively decided this turn overwrite what the host set by hand
   *  (the local fallback defaults templateId/remote when it finds no signal). */
  const applyPlan = (plan: EventPlan, decided: { template: boolean; remote: boolean }) => {
    if (decided.template) setTemplateId(plan.templateId);
    if (decided.remote) setRemote(plan.remote);
    if (plan.accent) setAccent(plan.accent); // AI-extracted colour restyles the preview live
    if (plan.name) setName(plan.name);
    if (plan.date) setDate(plan.date);
    if (plan.brief) setBrief(plan.brief);
    if (plan.venue) setVenue(plan.venue);
    if (plan.palette) setPalette(plan.palette);
    if (plan.slug) {
      setSlug(plan.slug);
      setSlugTouched(true);
    }
  };

  const sendChat = async (text: string, image?: DesignImage, imageUrl?: string) => {
    const content = text.trim();
    if ((!content && !image) || chatBusy) return;
    const userContent = content || 'Design my event from this photo.';
    const next: ChatItem[] = [...chatMessages, { role: 'user', content: userContent, ...(imageUrl ? { imageUrl } : {}) }];
    setChatMessages(next);
    setChatInput('');
    setChatBusy(true);
    // Strip client-injected nudges: the agent must see strictly alternating
    // user/model turns or Gemini rejects the request.
    const history: ChatMessage[] = next
      .filter((m) => !m.localOnly)
      .map(({ role, content: c }) => ({ role, content: c }));
    const res = await designEvent(history, image); // never throws — falls back to the local planner
    // Honesty: when the AI was unreachable and the local keyword planner answered,
    // say so instead of passing the template match off as the AI designer —
    // per failure code (rate limit / capacity / service down) via the same
    // customer-safe copy the copilot uses, then what happened instead.
    const reply = res.source === 'local'
      ? `${res.reply}\n\n(${res.reason !== undefined ? offlineReplyFor(res.reason) : 'Heads up: our AI designer is offline right now.'} I used a quick template match instead — you can restyle everything in the studio.)`
      : res.reply;
    applyPlan(res.plan, res.decided);
    setSurfaces((s) => {
      let merged = applySurfaceMessages(s, res.a2ui);
      // Carry the host's accent choice into the fresh card (the planner never
      // decides accent, so a new turn must not reset it to template default).
      if (accent && !res.plan.accent) {
        const surf = merged[res.surfaceId];
        if (surf) {
          const model = setPath(surf.dataModel, '/plan/accent', accent);
          merged = {
            ...merged,
            [res.surfaceId]: { ...surf, dataModel: model as Record<string, unknown> },
          };
        }
      }
      return merged;
    });
    setChatMessages([...next, { role: 'assistant', content: reply, surfaceId: res.surfaceId }]);
    setChatBusy(false);
  };

  /** "Design from a photo": downscale the picked image and let Gemini vision
   *  read the invitation / mood board / venue to seed the whole plan. */
  const onPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-picking the same file
    if (!file || chatBusy || photoBusy) return;
    if (!file.type.startsWith('image/')) {
      nudge('That file isn’t an image — share a JPG or PNG of your invitation, mood board, or venue.');
      return;
    }
    setPhotoBusy(true);
    const part = await fileToImagePart(file);
    setPhotoBusy(false);
    if (!part) {
      nudge('I couldn’t read that image — try a JPG or PNG (HEIC photos sometimes don’t decode).');
      return;
    }
    // Keep the original: it is uploaded as the event's poster after create,
    // and its thumbnail shows in the chat so the host sees what was read.
    setPoster(file);
    let thumb: string | undefined;
    try { thumb = URL.createObjectURL(file); } catch { thumb = undefined; }
    await sendChat(chatInput.trim() || 'Design my event from this photo.', part, thumb);
  };

  /** Bottom "Review & create": prefer the LATEST card's (possibly edited)
   *  plan over the wizard snapshot so in-card edits are never dropped. */
  const reviewAndCreate = () => {
    const latest = [...chatMessages].reverse().find((m) => m.surfaceId)?.surfaceId;
    const surf = latest ? surfaces[latest] : undefined;
    const rawPlan = surf ? getPath(surf.dataModel, '/plan') : undefined;
    const plan = surf
      ? normalizePlan(rawPlan)
      : normalizePlan({ name, templateId, remote, date: date || null, slug, accent });
    confirmPlan(plan, surf ? { seedPack: seedPackFromContext(rawPlan) } : undefined);
  };

  // Auto-suggest the slug from the name until the user edits it themselves.
  useEffect(() => {
    if (!slugTouched) setSlug(slugify(name));
  }, [name, slugTouched]);

  // Debounced availability hint (client-side; RLS hides other orgs' drafts,
  // so the create-event function still has the final word).
  useEffect(() => {
    if (step !== 2) return;
    const err = slugClientError(slug);
    if (err) {
      setSlugHint({ kind: 'invalid', message: err });
      return;
    }
    setSlugHint({ kind: 'checking' });
    const seq = ++checkSeq.current;
    const tid = setTimeout(async () => {
      const taken = await isSlugVisiblyTaken(slug);
      if (checkSeq.current !== seq) return;
      setSlugHint(taken ? { kind: 'taken' } : { kind: 'ok' });
    }, 350);
    return () => clearTimeout(tid);
  }, [slug, step]);

  /** Reload the new event's snapshot for the build chat — re-reads status so an
   *  in-chat "go live" flips the Test card + checklist to live. */
  const reloadBuild = useCallback(async () => {
    if (!created) return;
    setBuildFailed(false);
    try {
      const status = (await fetchEventStatus(created.id)) ?? created.status;
      const snap = await loadEventSnapshot(snapshotMetaFromRow(created, status));
      setBuildSnapshot(snap);
    } catch (e) {
      // Nothing here used to catch: one rejected promise left buildSnapshot null
      // forever, and the branch below renders an indefinite spinner — "Preparing
      // your build studio…" spinning for the rest of the session, right after the
      // host paid us their attention to create the event.
      console.error('[new-event] reloadBuild', e);
      setBuildFailed(true);
    }
  }, [created]);

  useEffect(() => { if (created) void reloadBuild(); }, [created, reloadBuild]);

  const doCreate = async () => {
    setCreating(true);
    setCreateError(null);
    const startsAt = date ? new Date(`${date}T00:00:00`).toISOString() : undefined;
    const res = await createEvent({ eventName: name.trim(), slug, eventType: remote ? 'remote' : template.eventType, startsAt });
    if (res.event) {
      // Seed the chosen template's complete look (theme, frames, effects, copy)
      // into events.config so the event is beautiful the moment it opens.
      // Best-effort client-side merge (member RLS permits it) with one retry;
      // if it still fails the event is created plain and the studio's go-live
      // checklist guides the host to set a look in Branding.
      const patch = templateConfigPatch(template, name.trim());
      // Colour: the SAME theme the preview showed — a poster palette or a look
      // built from the chosen colour replaces the tokens; a bare accent just
      // re-accents the template's own theme.
      if (themeOverride) {
        patch.themeVars = { ...(patch.themeVars as Record<string, string>), ...themeOverride };
      } else if (accent) {
        patch.themeVars = { ...(patch.themeVars as Record<string, string>), ...accentThemePatch(accent) };
      } else if (!effectiveAccent) {
        // No colour chosen (the same test TemplatePreview uses, so the
        // preview matches): the event starts in the brand look on every guest
        // surface (config.look, src/styles/platform.css); the occasion still
        // seeds its frames, effects and copy. Branding can switch it later.
        delete patch.themeVars;
        patch.look = 'beamwall';
      }
      // Frames & filters: the template's set in best-match order; with a
      // colour, the recolourable frames take it on in the booth (framePalette).
      // A second colour the host named ("red and green") or the poster carried
      // rides as framePalette.accent2 — the plan holds one accent, and the
      // second used to be dropped on the floor.
      const accent2 = palette?.accent2 ?? (brief?.palette ? secondAccentFromPalette(brief.palette) : null);
      patch.arContent = seededLooks(template, effectiveAccent, accent2).arContent;
      // The chosen colour leads the palette other readers take (booth accent,
      // send-off confetti, AI frame fallback) — not only the theme tokens.
      if (effectiveAccent) patch.accentHexes = accentHexesFor(effectiveAccent, template.accentHexes, accent2);
      if (venue) patch.copy = { ...(patch.copy as Record<string, unknown>), venue };
      // The concierge's brief rides in config so the copilot, the Scene
      // Director and the copy generator all start from the same facts.
      if (brief) patch.brief = brief;
      // Both attempts failing is surfaced on the success screen — the event
      // exists but opened plain, and silence here left the host to discover
      // an unstyled booth at the venue.
      const seeded = (await updateEventConfig(res.event.id, patch)) || (await updateEventConfig(res.event.id, patch));
      if (!seeded) setSeedFailed(true);
      let nextConfig: Record<string, unknown> = { ...((res.event.config ?? {}) as Record<string, unknown>), ...(seeded ? patch : {}) };
      // The poster the host designed from becomes the event's poster. Never
      // blocks the event: a failed upload is one line on the success screen.
      if (poster) {
        const url = await uploadAsset(res.event.slug, poster, 'poster');
        const saved = url !== null && (await updateEventConfig(res.event.id, { posterUrl: url }));
        if (saved) nextConfig = { ...nextConfig, posterUrl: url };
        else setPosterNote('We couldn’t save your invitation image — the event is fine; add it again from Branding.');
      }
      setCreatedConfig(nextConfig);
      // Starter content (pack + keepsake card) BEFORE the build chat mounts, so
      // its first snapshot — and greeting — already know the challenges exist.
      // The event is created either way; anything short of full is said on
      // the banner in plain numbers.
      if (seedPack) {
        const ctx: CopilotCtx = { slug: res.event.slug, eventUuid: res.event.id, origin: window.location.origin, brief };
        try {
          setSeedNote(await seedStarterPack(res.event, ctx));
        } catch (e) {
          console.error('[new-event] seedStarterPack', e);
          setSeedNote({ tone: 'warn', text: 'We couldn’t add the starter pack — it’s one tap away in Challenges.' });
        }
      }
      // Guest copy from the brief, once (idempotent on copy.generatedAt, never
      // throws). No brief → host.goLive generates it at go-live instead.
      if (brief) void generateEventCopy(res.event.id); // fire-and-forget
    }
    setCreating(false);
    if (res.event) {
      try { sessionStorage.removeItem(CHAT_STORE_KEY); } catch { /* best-effort */ }
    }
    if (res.error) {
      const slugErrors: CreateEventError[] = ['slug_taken', 'reserved_slug', 'invalid_slug'];
      if (slugErrors.includes(res.error)) {
        setStep(2);
        setSlugHint(
          res.error === 'slug_taken'
            ? { kind: 'taken' }
            : { kind: 'invalid', message: res.error === 'reserved_slug' ? 'That link is reserved — try another.' : 'That link isn’t valid — try another.' },
        );
        return;
      }
      setCreateError(
        res.error === 'unauthorized'
          ? 'Your session expired — sign in again and retry.'
          : 'Something went wrong creating the event. Please try again.',
      );
      return;
    }
    setCreated(res.event);
  };

  /** Go live straight from the success screen — the next thing every host
   *  does anyway, and until now it required a detour through the events list. */
  const goLive = async () => {
    if (!created || goingLive || wentLive) return;
    setGoingLive(true);
    setGoLiveError(null);
    const ok = await takeEventLive(created.id);
    setGoingLive(false);
    if (ok) {
      setWentLive(true);
      // Updating `created` re-runs reloadBuild, so the build chat's Test card
      // and checklist flip to live too.
      setCreated((c) => (c ? { ...c, status: 'live' } : c));
      // The card's status line announces it; the burst and Beamy celebrate it.
      setLiveBeat((n) => n + 1);
    } else {
      setGoLiveError('Couldn’t go live — check your connection and try again.');
    }
  };

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  // Same shape as the link EventsList hands out — two different "guest links"
  // for one event is how a host ends up printing the wrong QR.
  const guestUrl = created ? `${origin}/e/${created.slug}/welcome` : '';

  /* ── Post-create build phase: the concierge conversation continues, now
        event-aware, so the host builds the whole experience inline. ── */
  if (created) {
    const isLive = wentLive || created.status === 'live';
    const riseIn = reduced ? '' : 'animate-rise-in';
    // The build greeting names the event and what the checklist says is still
    // missing — computed from the snapshot that just loaded, never a constant.
    const buildGreeting = buildSnapshot
      ? greetingFor({
          mode: 'build',
          eventType: buildSnapshot.eventType,
          name: buildSnapshot.name,
          missing: missingIds(computeChecklist(checklistFromSnapshot(buildSnapshot), 'build')),
        })
      : '';
    // The event's own particles and colours, from the config it was created with.
    const createdLook = wizardLook(createdConfig ?? created.config);
    const createdMagic = themeMagic(createdLook.theme, createdLook.accents);
    return (
      <div className="ui-scalable h-full overflow-y-auto">
      <GoLiveBurst fire={liveBeat} magic={createdMagic} />
      <div className="flex flex-col gap-3 p-4 md:p-6 max-w-3xl mx-auto w-full">
        {/* 1 · Created — Beamy, the name and the status. */}
        <div className={`qc-root liquid-glass rounded-2xl p-3.5 md:p-4 ${riseIn}`} style={createdMagic.vars}>
          <BeamyBeside
            line={isLive ? (wentLive ? 'Ta-da! Your booth is live.' : 'Your booth is live. Time to share it!') : 'Ta-da! Your event is ready.'}
            live3d={wentLive}
            beat={liveBeat}
          >
            <h1 className="font-serif text-lg md:text-xl text-foil-static break-words">{created.name}</h1>
            {/* Events are always created as drafts, but this screen hands over
                a link and a QR with no hint that guests can't open them yet —
                exactly the thing a host would print. EventsList already warns.
                A live region from the first paint, so going live is announced. */}
            <div role="status">
              {isLive ? (
                <p className={`mt-0.5 font-sans ui-caption text-emerald-300/90 leading-snug ${riseIn}`}>
                  Live — guests can scan and join right now.
                </p>
              ) : (
                <p className="mt-0.5 font-sans ui-caption text-amber-300/80 leading-snug">
                  Draft — this link won’t open for guests until you go live.
                </p>
              )}
            </div>
            {goLiveError && (
              <p role="alert" className="mt-0.5 font-sans ui-caption text-red-400 leading-snug">{goLiveError}</p>
            )}
            {seedFailed && (
              <p className="mt-0.5 font-sans ui-caption text-amber-300/80 leading-snug">
                We couldn’t apply the template look — pick frames below, and set colours in your event’s Branding settings.
              </p>
            )}
            {seedNote !== null && (
              <p className={`mt-0.5 font-sans ui-caption leading-snug ${seedNote.tone === 'ok' ? 'text-emerald-300/90' : 'text-amber-300/80'}`}>
                {seedNote.text}
              </p>
            )}
            {posterNote !== null && (
              <p className="mt-0.5 font-sans ui-caption text-amber-300/80 leading-snug">{posterNote}</p>
            )}
          </BeamyBeside>
        </div>

        {/* 2 · Go live — THE action on this screen, so it sits above the fold
            on a phone (it used to be below the whole frames grid). */}
        {!isLive && (
          <button
            onClick={goLive}
            disabled={goingLive}
            className="w-full min-h-[52px] rounded-full bg-foil glow-accent px-6 font-label uppercase tracking-luxe ui-btn font-bold text-[color:var(--on-accent)] transition active:scale-[0.98] disabled:opacity-60 flex items-center justify-center gap-2"
          >
            {goingLive ? <Loader2 className="w-4 h-4 animate-spin" /> : <Rocket className="w-4 h-4" />} Go live
          </button>
        )}

        {/* 3 · Frames & filters, pre-selected with the recommended set the
            create flow just seeded — changeable now or any time later. */}
        <LooksPicker
          eventUuid={created.id}
          eventSlug={created.slug}
          config={createdConfig ?? created.config}
          eventType={template.id}
          accentHex={effectiveAccent}
          onSaved={(c) => { setCreatedConfig(c); void reloadBuild(); }}
          library={{
            eventSlug: created.slug,
            occasion: created.event_type,
            text: [created.name, brief?.occasion, brief?.tone, brief?.notes]
              .filter((s): s is string => typeof s === 'string' && s !== '')
              .join(' · '),
            // The bare YYYY-MM-DD the host typed beats the UTC timestamp.
            date: date !== '' ? date : created.starts_at ?? null,
            hideWhenEmpty: true,
          }}
        />

        {/* 4 · Hand over the link (secondary to Go live above). */}
        <section aria-label="Share your event" className="liquid-glass rounded-2xl p-4 flex flex-col gap-4">
          {/* Shown on phones too: this is the screen a host reaches straight
              after creating an event, and it exists to hand over the QR. */}
          <ShareActions url={guestUrl} eventName={created.name} slug={created.slug} />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <Link
              to={`/host/events/${created.id}`}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-white/[0.06] px-4 text-[13px] font-semibold text-brand-fg hover:bg-white/[0.1] transition-colors"
            >
              <Settings2 className="h-4 w-4" aria-hidden /> Manage event
            </Link>
            <Link
              to={`/host/events/${created.id}/share`}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-white/15 px-4 text-[13px] font-semibold text-brand-fg hover:bg-white/[0.06] transition-colors"
            >
              <Printer className="h-4 w-4" aria-hidden /> Print signage
            </Link>
            <Link
              to="/host"
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-white/15 px-4 text-[13px] font-semibold text-brand-muted hover:text-brand-fg transition-colors"
            >
              All events
            </Link>
          </div>
        </section>

        {/* 5 · Keep building with the assistant (challenges, 3D props, cards…). */}
        <h2 className="mt-2 font-label uppercase tracking-luxe ui-caption text-brand-muted/70">Keep building with the assistant</h2>
        <div
          className="h-[70vh] min-h-[420px] liquid-glass rounded-3xl border border-white/10 flex flex-col overflow-hidden"
          style={{ backgroundColor: 'color-mix(in srgb, var(--color-brand-bg) 72%, transparent)' }}
        >
          {buildSnapshot ? (
            <CopilotChat
              key={created.id}
              snapshot={buildSnapshot}
              onMutated={reloadBuild}
              mode="build"
              greeting={buildGreeting}
            />
          ) : buildFailed ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center">
              <p className="font-sans text-xs text-amber-200/90 leading-relaxed max-w-sm">
                Your event is created and safe — we just couldn’t load its details for the
                assistant. Retry, or open your event and set it up there.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  onClick={() => void reloadBuild()}
                  className="inline-flex items-center rounded-full bg-white/[0.08] hover:bg-white/[0.14] px-5 min-h-11 font-label uppercase tracking-luxe ui-btn text-brand-fg/90 transition-colors"
                >
                  Retry
                </button>
                <button
                  onClick={() => navigate(`/host/events/${created.id}`)}
                  className="inline-flex items-center rounded-full border border-white/15 px-5 min-h-11 font-label uppercase tracking-luxe ui-btn text-brand-muted/70 hover:text-brand-fg transition-colors"
                >
                  Open your event
                </button>
              </div>
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center gap-2 text-brand-muted/60">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span className="font-sans text-xs">Preparing your build studio…</span>
            </div>
          )}
        </div>
      </div>
      </div>
    );
  }

  const canNext1 = Boolean(name.trim());
  const canNext2 = slugHint.kind === 'ok' || slugHint.kind === 'checking';

  // The concierge chat step fills the host viewport so nothing scrolls off
  // screen — the transcript flexes and only IT scrolls internally. Other
  // steps keep their natural (short) height.
  const conciergeStep = step === 1 && concierge;

  return (
    <div
      className={`ui-scalable p-4 md:p-8 max-w-6xl mx-auto ${conciergeStep ? 'h-full flex flex-col min-h-0' : ''}`}
      /* The concierge step is a full-height flex column whose input row sits at
         the bottom — on a phone the soft keyboard covered the very field the
         host had just tapped. Lift the whole column above it. Desktop reads 0. */
      style={kbInset > 0 ? { paddingBottom: `calc(1rem + ${kbInset}px)` } : undefined}
    >
      <Link to="/host" className="inline-flex items-center gap-1.5 mb-4 min-h-11 font-label uppercase tracking-luxe ui-btn text-brand-muted/60 hover:text-brand-fg transition-colors shrink-0">
        <ArrowLeft className="w-3.5 h-3.5" /> Events
      </Link>

      <div className={`grid gap-6 items-start lg:grid-cols-[minmax(0,1fr)_280px] ${conciergeStep ? 'flex-1 min-h-0' : ''}`}>
      <div className={`liquid-glass rounded-3xl ${reduced ? '' : 'animate-rise-in'} ${conciergeStep ? 'p-5 md:p-6 flex flex-col min-h-0 overflow-hidden' : 'p-8'}`}>
        {/* Step dots — the concierge path really has two steps (describe →
            review), so it renders two dots; three dots that visibly skipped
            the middle one read as a broken wizard. */}
        <div className={`flex items-center justify-center gap-2 ${conciergeStep ? 'mb-4 shrink-0' : 'mb-8'}`}>
          {(concierge ? [1, 3] : [1, 2, 3]).map((s) => (
            <span
              key={s}
              className={`h-1.5 rounded-full transition-all ${s === step ? 'w-6 bg-[color:var(--color-accent)]' : 'w-1.5 bg-white/15'}`}
            />
          ))}
        </div>

        {step === 1 && concierge && (
          <div className="flex flex-col gap-3 flex-1 min-h-0">
            <div className="flex items-start justify-between gap-3 shrink-0">
              <div>
                <h1 className="font-serif text-2xl text-foil-static flex items-center gap-2">
                  <Sparkles className="w-5 h-5 text-[color:var(--color-accent)]" /> Event Concierge
                </h1>
                <p className="mt-1 font-sans text-xs text-brand-muted/60">Describe your event — I'll build it while you watch the preview.</p>
              </div>
              <button
                onClick={() => setConcierge(false)}
                className="shrink-0 min-h-11 font-label uppercase tracking-luxe ui-caption text-brand-muted/60 hover:text-brand-fg transition-colors underline underline-offset-4 decoration-white/20"
              >
                Fill in manually
              </button>
            </div>

            {/* A live log: screen readers hear each new turn as it lands,
                without re-reading the whole transcript. */}
            <div
              ref={chatScrollRef}
              role="log"
              aria-live="polite"
              aria-relevant="additions"
              className="flex-1 min-h-0 overflow-y-auto rounded-2xl bg-white/[0.02] border border-white/10 p-4 flex flex-col gap-2.5"
            >
              <div className="max-w-[85%] self-start rounded-2xl rounded-tl-md bg-white/[0.05] border border-white/10 px-3.5 py-2.5 font-sans ui-chat leading-relaxed text-brand-fg/90">
                {CHAT_GREETING}
              </div>
              {chatMessages.map((m, i) =>
                m.role === 'user' ? (
                  <div key={i} className="max-w-[85%] self-end rounded-2xl rounded-tr-md bg-[color:var(--color-accent)]/15 border border-[color:var(--color-accent)]/30 px-3.5 py-2.5 font-sans ui-chat leading-relaxed text-brand-fg">
                    {m.imageUrl && (
                      <img src={m.imageUrl} alt="The photo you shared" className="mb-2 max-h-40 w-auto rounded-lg object-contain" />
                    )}
                    {m.content}
                  </div>
                ) : (
                  <div key={i} className="max-w-[92%] self-start flex flex-col gap-2">
                    <div className="rounded-2xl rounded-tl-md bg-white/[0.05] border border-white/10 px-3.5 py-2.5 font-sans ui-chat leading-relaxed text-brand-fg/90">
                      {m.content}
                    </div>
                    {m.surfaceId && surfaces[m.surfaceId] && (
                      <A2uiSurface
                        surface={surfaces[m.surfaceId]}
                        onAction={handleSurfaceAction}
                        onDataChange={handleSurfaceData}
                        busy={chatBusy}
                      />
                    )}
                  </div>
                ),
              )}
              {chatBusy && (
                <div role="status" className="self-start flex items-center gap-1.5 rounded-2xl rounded-tl-md bg-white/[0.05] border border-white/10 px-3.5 py-2.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-brand-muted/60" />
                  <span className="font-sans ui-caption text-brand-muted/60">Designing…</span>
                </div>
              )}
            </div>

            {chatMessages.length === 0 && (
              <div className="flex flex-wrap gap-2 shrink-0">
                <button
                  onClick={() => photoInputRef.current?.click()}
                  disabled={photoBusy}
                  className="rounded-full border border-[color:var(--color-accent)]/30 bg-[color:var(--color-accent)]/10 px-3 min-h-11 font-sans ui-caption text-brand-fg hover:bg-[color:var(--color-accent)]/15 transition-colors inline-flex items-center gap-1.5 disabled:opacity-40"
                >
                  <ImagePlus className="w-3 h-3" /> Start from your invitation
                </button>
                {CHAT_SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    onClick={() => sendChat(s)}
                    className="rounded-full border border-white/10 bg-white/[0.03] px-3 min-h-11 font-sans ui-caption text-brand-muted/80 hover:text-brand-fg hover:bg-white/[0.06] transition-colors"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}

            {/* The shared composer (ChatComposer): multiline, Enter sends,
                Shift+Enter adds a line, grows to ~4 lines, counter near the
                cap, dictation where the browser offers it. No `autoFocus`: on
                a phone it threw the keyboard up over the suggestion chips
                before the host had read a single word of the page. */}
            <ChatComposer
              value={chatInput}
              onChange={setChatInput}
              onSend={(text) => { void sendChat(text); }}
              disabled={chatBusy}
              inputRef={chatInputRef}
              placeholder="Describe your event, or add a photo of your invitation…"
              leading={
                <button
                  onClick={() => photoInputRef.current?.click()}
                  disabled={chatBusy || photoBusy}
                  aria-label="Design from a photo"
                  title="Design from a photo — invitation, mood board, or venue"
                  className="shrink-0 w-11 h-11 rounded-full bg-white/[0.04] border border-white/10 flex items-center justify-center text-brand-muted/70 hover:text-brand-fg transition active:scale-95 disabled:opacity-40"
                >
                  {photoBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />}
                </button>
              }
            />
            <input ref={photoInputRef} type="file" accept="image/*" className="hidden" onChange={onPhoto} />

            <button
              onClick={reviewAndCreate}
              disabled={!name.trim() || !slug}
              title={
                !name.trim()
                  ? 'Your event needs a name first — describe it above'
                  : !slug
                  ? 'Your event needs a guest link first — describe it above'
                  : 'Review the plan and create your event'
              }
              className="shrink-0 w-full rounded-full bg-foil px-6 py-3.5 font-label uppercase tracking-luxe ui-btn font-bold text-[color:var(--on-accent)] glow-accent transition active:scale-[0.98] disabled:opacity-40 flex items-center justify-center gap-2"
            >
              Review &amp; create <ArrowRight className="w-4 h-4" />
            </button>
            {(!name.trim() || !slug) && (
              <p className="shrink-0 -mt-1.5 text-center font-sans ui-caption text-brand-muted/50">
                {!name.trim()
                  ? 'Ready once your event has a name — describe it above and I’ll set one.'
                  : 'Ready once your event has a guest link — ask me to pick one, or edit it in the card.'}
              </p>
            )}
          </div>
        )}

        {step === 1 && !concierge && (
          <div className="flex flex-col gap-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h1 className="font-serif text-2xl text-foil-static">The basics</h1>
                <p className="mt-1 font-sans text-xs text-brand-muted/60">What are we celebrating?</p>
              </div>
              <button
                onClick={() => setConcierge(true)}
                className="shrink-0 inline-flex min-h-11 items-center gap-1 font-label uppercase tracking-luxe ui-caption text-brand-muted/60 hover:text-brand-fg transition-colors underline underline-offset-4 decoration-white/20"
              >
                <Sparkles className="w-3 h-3" /> Use the concierge
              </button>
            </div>
            <label className="flex flex-col gap-1.5">
              <span className="font-label uppercase tracking-luxe ui-caption text-brand-muted/70">Event name</span>
              <input
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={80}
                placeholder="Jenna & Jake's Wedding"
                className={inputClass}
              />
            </label>
            <div className="flex flex-col gap-2">
              <span className="font-label uppercase tracking-luxe ui-caption text-brand-muted/70">Choose a style</span>
              <div className="grid grid-cols-3 gap-2">
                {EVENT_TEMPLATES.map((t) => {
                  const on = t.id === templateId;
                  return (
                    <button
                      type="button"
                      key={t.id}
                      onClick={() => setTemplateId(t.id)}
                      aria-pressed={on}
                      title={t.label}
                      className={`group relative rounded-xl border p-2 text-left transition active:scale-[0.98] ${on ? 'border-[color:var(--color-accent)]/70 ring-1 ring-[color:var(--color-accent)]/40' : 'border-white/10 hover:border-white/25'}`}
                    >
                      <div className="h-9 rounded-lg mb-1.5 shadow-[inset_0_1px_8px_rgba(0,0,0,0.4)]" style={{ background: t.swatch }} />
                      {/* min-w-0 + truncate: at 390px "Corporate" in luxe
                          tracking is wider than its tile and ran into the next. */}
                      <div className="flex min-w-0 items-center gap-1">
                        <span className="min-w-0 truncate font-label uppercase tracking-wider ui-caption text-brand-fg">{t.label}</span>
                      </div>
                      {on && (
                        <span className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-[color:var(--color-accent)] flex items-center justify-center">
                          <Check className="w-2.5 h-2.5 text-white" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              <p className="font-sans ui-caption text-brand-muted/60 leading-relaxed min-h-[2.5em]">{template.blurb}</p>

              <label className="mt-0.5 flex items-start gap-2.5 rounded-xl border border-white/10 bg-white/[0.02] px-3.5 py-2.5 cursor-pointer hover:bg-white/[0.04] transition-colors">
                <input type="checkbox" checked={remote} onChange={(e) => setRemote(e.target.checked)} className="mt-0.5 accent-[color:var(--color-accent)]" />
                <span className="font-sans ui-caption leading-relaxed text-brand-muted/70">
                  <span className="text-brand-fg">Remote / virtual celebration.</span> Guests can’t attend in person — we’ll open your event on a shareable greeting card where anyone, anywhere adds photos, videos &amp; notes. Your chosen style still applies.
                </span>
              </label>
              {remote && REMOTE_PLAN_NOTE && (
                <p className="flex items-start gap-2 rounded-xl border border-amber-300/25 bg-amber-300/[0.06] px-3.5 py-2.5 font-sans ui-caption leading-relaxed text-amber-100/90">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span>{REMOTE_PLAN_NOTE}</span>
                </p>
              )}
            </div>
            <ColourChooser
              accent={accent}
              onAccent={setAccent}
              derivedLook={derivedLook}
              onDerivedLook={setDerivedLook}
            />
            <label className="flex flex-col gap-1.5">
              <span className="font-label uppercase tracking-luxe ui-caption text-brand-muted/70">Date (optional)</span>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
            </label>
            <button
              onClick={() => setStep(2)}
              disabled={!canNext1}
              className="mt-2 w-full rounded-full bg-foil px-6 py-3.5 font-label uppercase tracking-luxe ui-btn font-bold text-[color:var(--on-accent)] glow-accent transition active:scale-[0.98] disabled:opacity-40 flex items-center justify-center gap-2"
            >
              Next <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}

        {step === 2 && (
          <div className="flex flex-col gap-5">
            <div>
              <h1 className="font-serif text-2xl text-foil-static">Claim your link</h1>
              <p className="mt-1 font-sans text-xs text-brand-muted/60">Guests will open the booth at this address.</p>
            </div>
            <label className="flex flex-col gap-1.5">
              <span className="font-label uppercase tracking-luxe ui-caption text-brand-muted/70">Event link</span>
              <div className="flex items-center gap-0 rounded-xl bg-white/[0.04] border border-white/10 focus-within:border-[color:var(--color-accent)]/60 transition">
                <span className="pl-4 font-mono text-sm text-brand-muted/50 select-none">/e/</span>
                <input
                  autoFocus
                  value={slug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setSlug(e.target.value.toLowerCase());
                  }}
                  placeholder="jenna-jake-2026"
                  className="flex-1 bg-transparent px-1.5 py-3 font-mono text-sm text-brand-fg placeholder:text-brand-muted/30 outline-none"
                />
              </div>
            </label>
            <div className="min-h-[1.25rem] font-sans text-xs">
              {slugHint.kind === 'checking' && <span className="text-brand-muted/50">Checking availability…</span>}
              {slugHint.kind === 'ok' && <span className="text-emerald-400">Looks available.</span>}
              {slugHint.kind === 'taken' && <span className="text-red-400">That link is already taken — try another.</span>}
              {slugHint.kind === 'invalid' && <span className="text-red-400">{slugHint.message}</span>}
            </div>
            <p className="font-sans ui-caption text-brand-muted/40 leading-relaxed">
              Availability is a best-effort check — unpublished events from other hosts aren't visible here, so the final word comes when you create.
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => setStep(1)}
                className="flex-1 rounded-full border border-white/15 bg-white/[0.04] px-6 py-3.5 font-label uppercase tracking-luxe ui-btn font-semibold text-brand-fg transition hover:bg-white/[0.08]"
              >
                Back
              </button>
              <button
                onClick={() => setStep(3)}
                disabled={!canNext2}
                className="flex-1 rounded-full bg-foil px-6 py-3.5 font-label uppercase tracking-luxe ui-btn font-bold text-[color:var(--on-accent)] glow-accent transition active:scale-[0.98] disabled:opacity-40 flex items-center justify-center gap-2"
              >
                Next <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="flex flex-col gap-5">
            <div>
              <h1 className="font-serif text-2xl text-foil-static">Ready to create</h1>
              <p className="mt-1 font-sans text-xs text-brand-muted/60">Here’s the look — you can fine-tune everything later.</p>
            </div>
            <div className="flex gap-4 items-stretch">
              <div className="w-28 sm:w-32 shrink-0 lg:hidden">
                <TemplatePreview template={template} eventName={name.trim()} accent={effectiveAccent} themeVars={themeOverride} />
              </div>
              <div className="flex-1 rounded-2xl bg-white/[0.03] border border-white/10 p-4 sm:p-5 space-y-2.5 self-center">
              <div className="flex justify-between gap-4 text-sm">
                <span className="text-brand-muted/50">Name</span>
                <span className="text-brand-fg text-right">{name.trim()}</span>
              </div>
              <div className="flex justify-between gap-4 text-sm">
                <span className="text-brand-muted/50">Style</span>
                <span className="text-brand-fg text-right">{template.label}{remote ? ' · Remote' : ''}</span>
              </div>
              <div className="flex justify-between gap-4 text-sm">
                <span className="text-brand-muted/50">Link</span>
                <span className="font-mono text-brand-fg">/e/{slug}</span>
              </div>
              <div className="flex justify-between gap-4 text-sm">
                <span className="text-brand-muted/50">Colour</span>
                <span className="flex items-center gap-2 text-brand-fg text-right">
                  {effectiveAccent ? (
                    <>
                      <span className="inline-block h-4 w-4 rounded-full border border-white/30" style={{ background: effectiveAccent }} aria-hidden />
                      {palette ? 'From your invitation' : derivedLook ? 'Your colour · full look' : 'Your colour'}
                    </>
                  ) : (
                    `${template.label} colours`
                  )}
                </span>
              </div>
              {date && (
                <div className="flex justify-between gap-4 text-sm">
                  <span className="text-brand-muted/50">Date</span>
                  <span className="text-brand-fg text-right">{humanDate(date)}</span>
                </div>
              )}
              {venue && (
                <div className="flex justify-between gap-4 text-sm">
                  <span className="text-brand-muted/50">Venue</span>
                  <span className="text-brand-fg text-right break-words">{venue}</span>
                </div>
              )}
              </div>
            </div>
            {remote && REMOTE_PLAN_NOTE && (
              <p className="flex items-start gap-2 rounded-xl border border-amber-300/25 bg-amber-300/[0.06] px-3.5 py-2.5 font-sans ui-caption leading-relaxed text-amber-100/90">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                <span>{REMOTE_PLAN_NOTE}</span>
              </p>
            )}
            {createError && <p role="alert" className="text-sm text-red-400">{createError}</p>}
            <div className="flex gap-3">
              <button
                // The concierge path has no link step (the card edits the
                // link), so Back returns to the chat it came from.
                onClick={() => setStep(concierge ? 1 : 2)}
                disabled={creating}
                className="flex-1 rounded-full border border-white/15 bg-white/[0.04] px-6 py-3.5 font-label uppercase tracking-luxe ui-btn font-semibold text-brand-fg transition hover:bg-white/[0.08] disabled:opacity-40"
              >
                Back
              </button>
              <button
                onClick={doCreate}
                disabled={creating}
                className="flex-1 rounded-full bg-foil px-6 py-3.5 font-label uppercase tracking-luxe ui-btn font-bold text-[color:var(--on-accent)] glow-accent transition active:scale-[0.98] disabled:opacity-60 flex items-center justify-center gap-2"
              >
                {creating ? <><Loader2 className="w-4 h-4 animate-spin" /> Creating…</> : 'Create event'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Live preview pane — uses the desktop viewport so the event comes to
          life as it's built. Hidden on smaller screens (the confirm step shows
          a compact preview inline there). */}
      <aside className="hidden lg:flex flex-col gap-4 sticky top-8">
        <TemplatePreview template={template} eventName={name.trim() || template.label} accent={effectiveAccent} themeVars={themeOverride} className="w-full max-w-[260px] mx-auto" />
        <div className="text-center">
          <p className="font-serif italic text-lg text-foil-static leading-tight">{name.trim() || 'Your event'}</p>
          <p className="mt-0.5 font-label uppercase tracking-luxe ui-caption text-brand-muted/55">
            {template.label}{remote ? ' · Remote' : ''} · live preview
          </p>
        </div>
      </aside>
      </div>
    </div>
  );
}
