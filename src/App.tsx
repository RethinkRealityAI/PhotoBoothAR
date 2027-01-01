/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Routing shell.
 *
 * Runtime mode (no VITE_EVENT): events live under /e/:slug — the EventProvider
 * resolves the slug (code registry or `events` table), themes the app, and the
 * existing guest + admin routes render inside it. "/" is the platform landing
 * page, /login + /signup the organizer auth pages, and the old top-level guest
 * routes redirect into the default event so legacy QR codes keep working.
 *
 * Legacy mode (VITE_EVENT set): behaves exactly like the original single-event
 * build — registry event at the top-level routes, studio at /admin/*.
 */
import { lazy, Suspense, useEffect, useLayoutEffect, useState, type ComponentType, type LazyExoticComponent, type ReactNode } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAiAccess } from './lib/aiAccess';
// No page is eager: guests are most of the traffic, and the sign-in and legal
// pages they never open used to sit in the first file every one of them
// downloads. The homepage, sign-in and guest pages get their chunk preloaded
// from index.html instead (lib/eventBoot, vite.config.ts eventBoot plugin).
import EventProvider, { useEvent } from './events/EventContext';
import { isPlatformBooth, useZoomLock } from './lib/boothViewport';
import { mapHref } from './lib/guestFlow';
import { EVENT_ID } from './events/active';
import { endFirstLook } from './lib/eventBoot';
import ErrorBoundary, { RouteLoading } from './components/ui/ErrorBoundary';
import { lazyRoute } from './lib/lazyRoute';
import { setRoute } from './lib/telemetry';
import PwaChrome from './components/pwa/PwaChrome';
import RouteProgress from './components/ui/RouteProgress';
import { useNoIndex } from './pages/sales/components/pageMeta';

/** The previous homepage (/classic) keeps its pre-rollout look: brand v2's
 *  platform mapping (src/styles/platform.css) skips <html data-look="previous">.
 *  Layout effect, so no first-paint flash. */
function KeepPreviousLook({ children }: { children: ReactNode }) {
  useLayoutEffect(() => {
    document.documentElement.dataset.look = 'previous';
    return () => { delete document.documentElement.dataset.look; };
  }, []);
  return <>{children}</>;
}
import { useSupportStore } from './lib/supportStore';
import SupportUnreachable from './components/support/SupportUnreachable';

// Code-split: everything below loads on first navigation behind the Routes
// Suspense boundary, so the AR/3D (Booth, studio), guest, host and admin
// bundles never ship to someone who only lands on the marketing page. The
// other eager path into three (events registry → coded-event Background) is
// cut too: those configs mark Background as React.lazy (see events/types.ts).
const Login = lazyRoute(() => import('./pages/auth/Login'));
const Signup = lazyRoute(() => import('./pages/auth/Signup'));
const ForgotPassword = lazyRoute(() => import('./pages/auth/ForgotPassword'));
const ResetPassword = lazyRoute(() => import('./pages/auth/ResetPassword'));
const Legal = lazyRoute(() => import('./pages/legal/Legal'));
const Licences = lazyRoute(() => import('./pages/legal/Licences'));
const Booth = lazyRoute(() => import('./components/Booth'));
const GuestWelcome = lazyRoute(() => import('./components/GuestWelcome'));
const Wall = lazyRoute(() => import('./components/Wall'));
const MyPhotos = lazyRoute(() => import('./components/MyPhotos'));
const ChallengesPage = lazyRoute(() => import('./components/ChallengesPage'));
const JoinBooth = lazyRoute(() => import('./components/JoinBooth'));
const UploadToWall = lazyRoute(() => import('./components/UploadToWall'));
const AdminGate = lazyRoute(() => import('./components/admin/AdminGate'));
const Dashboard = lazyRoute(() => import('./components/admin/Dashboard'));
const Library = lazyRoute(() => import('./components/admin/Library'));
const Assets = lazyRoute(() => import('./components/admin/Assets'));
const StudioShell = lazyRoute(() => import('./components/studio/StudioShell'));
const StudioRedirect = lazyRoute(() =>
  import('./components/studio/StudioShell').then((m) => ({ default: m.StudioRedirect })),
);
const Moderation = lazyRoute(() => import('./components/admin/Moderation'));
const Settings = lazyRoute(() => import('./components/admin/Settings'));
const Branding = lazyRoute(() => import('./components/admin/Branding'));
const Challenges = lazyRoute(() => import('./components/admin/Challenges'));
const HostLayout = lazyRoute(() => import('./pages/host/HostLayout'));
const EventsList = lazyRoute(() => import('./pages/host/EventsList'));
const NewEvent = lazyRoute(() => import('./pages/host/NewEvent'));
const EventWizard = lazyRoute(() => import('./pages/host/wizard/EventWizard'));
const QuickCreate = lazyRoute(() => import('./pages/host/wizard/QuickCreate'));
const Concierge = lazyRoute(() => import('./pages/host/Concierge'));
const Billing = lazyRoute(() => import('./pages/host/Billing'));
const HostSupport = lazyRoute(() => import('./pages/host/Support'));
const HostImport = lazyRoute(() => import('./pages/host/HostImport'));
const EventStudio = lazyRoute(() => import('./pages/host/EventStudio'));
const ManagerConsole = lazyRoute(() => import('./pages/manager/ManagerConsole'));
const CardViewer = lazyRoute(() => import('./pages/cards/CardViewer'));
const CardContribute = lazyRoute(() => import('./pages/cards/CardContribute'));
const EventRecap = lazyRoute(() => import('./pages/recap/EventRecap'));
const BeamDemoPhone = lazyRoute(() => import('./pages/BeamDemoPhone'));
const AdminLayout = lazyRoute(() => import('./pages/admin/AdminLayout'));
const AdminOverview = lazyRoute(() => import('./pages/admin/Overview'));
const AdminAnalytics = lazyRoute(() => import('./pages/admin/Analytics'));
const AdminCustomers = lazyRoute(() => import('./pages/admin/Customers'));
const AdminCustomerDetail = lazyRoute(() => import('./pages/admin/CustomerDetail'));
const AdminEvents = lazyRoute(() => import('./pages/admin/Events'));
const AdminPhotoAi = lazyRoute(() => import('./pages/admin/PhotoAi'));
const AdminSupport = lazyRoute(() => import('./pages/admin/Support'));
const AdminHostEmails = lazyRoute(() => import('./pages/admin/HostEmails'));
const AdminFeatures = lazyRoute(() => import('./pages/admin/Features'));
const AdminLanding = lazyRoute(() => import('./pages/admin/Landing'));
const AdminHomeAssets = lazyRoute(() => import('./pages/admin/HomeAssets'));
const AdminCatalog = lazyRoute(() => import('./pages/admin/Catalog'));
const AdminSharedLibrary = lazyRoute(() => import('./pages/admin/SharedLibrary'));
const AdminLibraryImport = lazyRoute(() => import('./pages/admin/LibraryImport'));
const AdminPayments = lazyRoute(() => import('./pages/admin/Payments'));
const AdminCredits = lazyRoute(() => import('./pages/admin/Credits'));
const AdminUsers = lazyRoute(() => import('./pages/admin/Users'));
const AdminAudit = lazyRoute(() => import('./pages/admin/Audit'));
const AdminAdmins = lazyRoute(() => import('./pages/admin/Admins'));
const AdminConnector = lazyRoute(() => import('./pages/admin/Connector'));
const AdminReveals = lazyRoute(() => import('./pages/admin/reveals/AdminReveals'));
// Lazy: the Copilot tree (CopilotChat → studio glb helpers) statically pulls
// the three/R3F stack — eager imports here would ship it to every marketing
// visitor. Both components gate their own visibility to /host surfaces.
const CopilotFab = lazy(() => import('./components/copilot/CopilotFab'));
const CopilotPanel = lazy(() => import('./components/copilot/CopilotPanel'));
/** Only /host/** can show or open the Copilot (CopilotFab's own gate, and
 *  EventStudio is the only other opener), so the chunks are not even
 *  requested elsewhere. They used to download (~25 requests, ~110 KB) on
 *  the homepage and on every guest booth, competing with the camera's
 *  critical path. Its state lives in the zustand store, not here. */
function HostCopilot() {
  const { pathname } = useLocation();
  // Owner's AI switch (migration 054): hosts see no Copilot while it is off.
  const ai = useAiAccess();
  if (!pathname.startsWith('/host')) return null;
  if (ai !== true) return null;
  return (
    <>
      <CopilotFab />
      <CopilotPanel />
    </>
  );
}
/** AI-only host pages (/host/concierge, /host/new/assistant): while the
 *  owner's AI switch is off for this user, send them to the non-AI path
 *  instead of a chat the server would refuse. Renders nothing until known. */
function AiRoute({ children, fallback }: { children: ReactNode; fallback: string }) {
  const ai = useAiAccess();
  if (ai === null) return null;
  if (ai === false) return <Navigate to={fallback} replace />;
  return <>{children}</>;
}
// Lazy too: nothing is loaded until somebody actually reports something.
const SupportDialog = lazy(() =>
  import('./components/support/SupportDialog').catch(() => ({ default: SupportUnreachable })),
);
/** Mounting a lazy component is what downloads it, so the dialog mounts on the
 *  first report, then stays mounted (its close animation and its half-typed
 *  text need it). It used to mount, closed, on every page load. */
function SupportDialogHost() {
  const isOpen = useSupportStore((s) => s.isOpen);
  const [wanted, setWanted] = useState(isOpen);
  useEffect(() => { if (isOpen) setWanted(true); }, [isOpen]);
  return wanted || isOpen ? <SupportDialog /> : null;
}

/**
 * Public guides. Runtime-mode only, and folded out of legacy builds the same
 * way the DEV tools below are: with VITE_EVENT set, the ternary's dynamic
 * import is in the dead branch, so Rollup drops the whole guides tree —
 * content, prompt library, frame gallery — from the three frozen event sites,
 * which have no marketing surface to reach it from.
 */
const Guides = import.meta.env.VITE_EVENT
  ? ((() => null) as unknown as LazyExoticComponent<ComponentType>)
  : lazyRoute(() => import('./pages/Guides'));

/**
 * Internal partnerships hub (hidden link) + prospect-facing pitch decks.
 * Runtime-mode only and folded out of legacy builds exactly like Guides above.
 * The hub page itself is open by design (owner's call: "a hidden link"); the
 * CRM (its own page under the hub path) signs in and is protected by RLS (migration 041), because it
 * holds third parties' contact details.
 */
const SalesHub = import.meta.env.VITE_EVENT
  ? ((() => null) as unknown as LazyExoticComponent<ComponentType>)
  : lazyRoute(() => import('./pages/sales/SalesHub'));
/** The sales CRM as its own full page (sign-in + RLS, migrations 041/042). */
const SalesCrmPage = import.meta.env.VITE_EVENT
  ? ((() => null) as unknown as LazyExoticComponent<ComponentType>)
  : lazyRoute(() => import('./pages/sales/CrmPage'));
const PitchPage = import.meta.env.VITE_EVENT
  ? ((() => null) as unknown as LazyExoticComponent<ComponentType>)
  : lazyRoute(() => import('./pages/sales/PitchPage'));
/** A rep's public booking page (migration 042). Same legacy fold. */
const BookPage = import.meta.env.VITE_EVENT
  ? ((() => null) as unknown as LazyExoticComponent<ComponentType>)
  : lazyRoute(() => import('./pages/sales/BookPage'));
/** Themed hands-on booth for the decks' demo slide (/try/:kit). Same fold. */
const TryPage = import.meta.env.VITE_EVENT
  ? ((() => null) as unknown as LazyExoticComponent<ComponentType>)
  : lazyRoute(() => import('./pages/sales/TryPage'));
/** The homepage ("/"): Beamy's tour of the platform, brand v2. Same fold. */
const BeamyPage = import.meta.env.VITE_EVENT
  ? ((() => null) as unknown as LazyExoticComponent<ComponentType>)
  : lazyRoute(() => import('./pages/beamy/BeamyPage'));
/** The previous homepage, kept at /classic (noindex, unlinked). Same fold. */
const Landing = import.meta.env.VITE_EVENT
  ? ((() => null) as unknown as LazyExoticComponent<ComponentType>)
  : lazyRoute(() => import('./pages/Landing'));
/** Unknown platform paths: a branded not-found page (plausible guesses such
 *  as /pricing redirect to the real page). Same fold — legacy builds keep their
 *  redirect to "/". */
const NotFound = import.meta.env.VITE_EVENT
  ? ((() => null) as unknown as LazyExoticComponent<ComponentType>)
  : lazyRoute(() => import('./pages/NotFound'));
/** Magic preview (/magic-preview): every polished moment in any theme, for
 *  review on deploy previews and localhost only (the page itself renders the
 *  not-found page on the production site). Same fold. */
const MagicGallery = import.meta.env.VITE_EVENT
  ? ((() => null) as unknown as LazyExoticComponent<ComponentType>)
  : lazyRoute(() => import('./pages/dev/MagicGallery'));
/** Camera lab (/camera-lab): flips a bare camera by itself and counts freezes
 *  per recipe, for a phone test on deploy previews and localhost only (the
 *  page itself renders the not-found page on the production site). Same fold. */
/** Wanderwall (/wanderwall): the live global photo map, platform only. */
const Wanderwall = import.meta.env.VITE_EVENT
  ? ((() => null) as unknown as LazyExoticComponent<ComponentType>)
  : lazyRoute(() => import('./wanderwall/Wanderwall'));
const CameraLab = import.meta.env.VITE_EVENT
  ? ((() => null) as unknown as LazyExoticComponent<ComponentType>)
  : lazyRoute(() => import('./pages/dev/CameraLab'));
/** Admin analytics on sample numbers (/analytics-preview), for review without
 *  signing in, on deploy previews and localhost only. Same fold. */
const AnalyticsPreview = import.meta.env.VITE_EVENT
  ? ((() => null) as unknown as LazyExoticComponent<ComponentType>)
  : lazyRoute(() => import('./pages/dev/AnalyticsPreview'));
/** The host emails page on sample data (/host-emails-preview), for review
 *  without signing in, on deploy previews and localhost only. Same fold. */
const HostEmailsPreview = import.meta.env.VITE_EVENT
  ? ((() => null) as unknown as LazyExoticComponent<ComponentType>)
  : lazyRoute(() => import('./pages/dev/HostEmailsPreview'));
/** "Stop these tips" from a host email (/email-preferences?t=). Same fold. */
const EmailPreferences = import.meta.env.VITE_EVENT
  ? ((() => null) as unknown as LazyExoticComponent<ComponentType>)
  : lazyRoute(() => import('./pages/EmailPreferences'));
/** /photos: a guest's kept photos from every event (lib/keepPhotos). Same fold. */
const AccountPhotos = import.meta.env.VITE_EVENT
  ? ((() => null) as unknown as LazyExoticComponent<ComponentType>)
  : lazyRoute(() => import('./pages/AccountPhotos'));
/** Sends photos taken after "Keep in my account" along. Its own small chunk. */
const KeepFollower = import.meta.env.VITE_EVENT
  ? ((() => null) as unknown as LazyExoticComponent<ComponentType>)
  : lazy(() => import('./components/booth/KeepPhotos').then((m) => ({ default: m.KeepFollower })).catch(() => ({ default: () => null })));
/** An AR set without a phone (/ar-set-preview?set=), deploy previews and localhost only. Same fold. */
const ArSetPreview = import.meta.env.VITE_EVENT
  ? ((() => null) as unknown as LazyExoticComponent<ComponentType>)
  : lazyRoute(() => import('./pages/dev/ArSetPreview'));
/** Camera performance test (/camera-perf): resolution / frame-rate / exposure
 *  presets with live fps, frame pacing, stutter, lag and sharpness, for a phone
 *  test on deploy previews and localhost only. Same fold. */
const CameraPerf = import.meta.env.VITE_EVENT
  ? ((() => null) as unknown as LazyExoticComponent<ComponentType>)
  : lazyRoute(() => import('./pages/dev/CameraPerf'));
/** Brand v2 living style guide (/brand, noindex). Same fold. */
const BrandPage = import.meta.env.VITE_EVENT
  ? ((() => null) as unknown as LazyExoticComponent<ComponentType>)
  : lazyRoute(() => import('./pages/brand/BrandPage'));

/** Card design gallery (/card-designs, noindex): every illustrated keepsake
 *  design, playable with a sample card. Same fold as the brand page. */
const CardDesignGallery = import.meta.env.VITE_EVENT
  ? ((() => null) as unknown as LazyExoticComponent<ComponentType>)
  : lazy(() => import('./pages/cards/CardDesignGallery'));

/** Beamwall's own marketing reveals: /reveal/:slug (Beamy guards the news),
 *  /reveal/demo/:occasion (a preset, no database) and /reveal/preview (the
 *  editor's iframe). Platform-only, same fold as the gallery. */
const RevealPage = import.meta.env.VITE_EVENT
  ? ((() => null) as unknown as LazyExoticComponent<ComponentType>)
  : lazy(() => import('./pages/reveals/RevealPage'));
const RevealPreview = import.meta.env.VITE_EVENT
  ? ((() => null) as unknown as LazyExoticComponent<ComponentType>)
  : lazy(() => import('./pages/reveals/RevealPreview'));
/** The reveal editor: full-viewport like the setup wizard, its own admin gate. */
const RevealEditor = import.meta.env.VITE_EVENT
  ? ((() => null) as unknown as LazyExoticComponent<ComponentType>)
  : lazy(() => import('./pages/admin/reveals/RevealEditor'));
/** The printable QR card generator (host per event, admin, public preview). */
const HostQrCards = import.meta.env.VITE_EVENT
  ? ((() => null) as unknown as LazyExoticComponent<ComponentType>)
  : lazy(() => import('./pages/qrCards/QrCardPages').then((m) => ({ default: m.HostQrCards })));
const AdminQrCards = import.meta.env.VITE_EVENT
  ? ((() => null) as unknown as LazyExoticComponent<ComponentType>)
  : lazy(() => import('./pages/qrCards/QrCardPages').then((m) => ({ default: m.AdminQrCards })));
const QrCardsDemo = import.meta.env.VITE_EVENT
  ? ((() => null) as unknown as LazyExoticComponent<ComponentType>)
  : lazy(() => import('./pages/qrCards/QrCardPages').then((m) => ({ default: m.QrCardsDemo })));

/** DEV-only studio harness — the dynamic import stays in a DEV-gated branch so
 *  Rollup drops it from production entirely (no auth-bypass code ships). */
const DevStudioHarness = import.meta.env.DEV
  ? lazy(() => import('./dev/StudioHarness'))
  : (() => null);

/** DEV-only GLB → AssetTemplate prep tool, gated exactly like the harness above
 *  so no part of it (or of three's GLTF/Draco path it pulls in) ships. */
const DevAssetPrepTool = import.meta.env.DEV
  ? lazy(() => import('./dev/AssetPrepTool'))
  : (() => null);

/** DEV-only reveal editor harness (no database, no login), gated like the harness above. */
const DevRevealEditorHarness = import.meta.env.DEV
  ? lazy(() => import('./dev/RevealEditorHarness'))
  : (() => null);

/** Set at build time for the legacy single-event deploys. */
const LEGACY_EVENT = ((import.meta.env.VITE_EVENT as string | undefined) ?? '').trim();
/** Where the old top-level guest routes redirect in runtime mode. Defaults to
 *  the neutral sandbox event, never a real customer's live event. */
const DEFAULT_EVENT_SLUG =
  ((import.meta.env.VITE_DEFAULT_EVENT as string | undefined) ?? '').trim() || 'demo';

/** "/" inside an event → the event's configured landing route. When the host
 *  pinned a published greeting card as the event landing
 *  (events.config.primary_card → config.primaryCardPublicId), guests go
 *  straight to the card viewer instead — the remote-celebration mode. */
/**
 * Platform guest pages (booth, wall, upload, welcome, my photos, challenges)
 * behave like an app: no accidental pinch or double-tap zoom (Dapo, Dec 5
 * 2026). Host, admin and marketing pages stay zoomable (WCAG 1.4.4), and the
 * frozen legacy builds are untouched.
 */
function GuestZoomLock() {
  const { source } = useEvent();
  useZoomLock(isPlatformBooth(source));
  return null;
}

/** Rendered beside the page, inside the same Suspense boundary, so this only
 *  runs once the page's own code is here and drawn: the first look (index.html,
 *  lib/eventBoot) hands over to it. The bare /e/<slug> is only a redirect. */
function FirstLookHandover() {
  const { pathname } = useLocation();
  useLayoutEffect(() => {
    if (!/^\/e\/[^/]+\/?$/.test(pathname)) endFirstLook();
  }, [pathname]);
  return null;
}

function EventIndexRedirect() {
  const { config, basePath } = useEvent();
  // The query string rides along to the landing route (as it does in
  // RedirectToDefaultEvent below), so `/e/<slug>?faceEngine=xr8&trackdebug`
  // still carries its tester flags once it lands on `/e/<slug>/booth`.
  const { search } = useLocation();
  // Only redirect to the pinned card when the pin is actually set. When it is
  // null — including after the host unpublishes the pinned card, which clears
  // the pin (see doUnpublish in CardsTab) — this falls through to the normal
  // landing route, so guests are never trapped on an unpublished card. (The
  // card-view path also 404s non-published cards as a second line of defence.)
  if (config.primaryCardPublicId) {
    return <Navigate to={`/c/${config.primaryCardPublicId}`} replace />;
  }
  return <Navigate to={`${basePath}${config.landingRoute}${search}`} replace />;
}

/** Legacy top-level guest/admin paths → the default event, path preserved. */
function RedirectToDefaultEvent() {
  const { pathname, search, hash } = useLocation();
  return <Navigate to={`/e/${DEFAULT_EVENT_SLUG}${pathname}${search}${hash}`} replace />;
}

/** /beamy was the homepage's preview address: it now lands on "/", query and hash kept (`/beamy?debug` → `/?debug`). */
function RedirectToHome() {
  const { search, hash } = useLocation();
  return <Navigate to={`/${search}${hash}`} replace />;
}

/** The previous homepage at /classic: reachable, never indexed. To restore it
 *  as the homepage, route "/" to <Landing /> (not this wrapper). */
function ClassicLanding() {
  useNoIndex();
  return <Landing />;
}

/** A map-only event (lib/photoDestination) has no live wall: every link to
 *  it, on any guest page, lands on the event's Wanderwall instead. */
function WallOrMap() {
  const { eventId, config } = useEvent();
  if (config.mapOnly) return <Navigate to={mapHref(eventId, config.mapWall)} replace />;
  return <Wall />;
}

/** The guest routes, rendered inside an EventProvider. */
function guestRoutes() {
  return (
    <>
      <Route index element={<EventIndexRedirect />} />
      <Route path="welcome" element={<GuestWelcome />} />
      <Route path="booth" element={<Booth />} />
      <Route path="experience/:id" element={<Booth />} />
      <Route path="wall" element={<WallOrMap />} />
      <Route path="upload" element={<UploadToWall />} />
      <Route path="challenges" element={<ChallengesPage />} />
      <Route path="me" element={<MyPhotos />} />
      <Route path="gallery" element={<MyPhotos />} />
      <Route path="join" element={<JoinBooth />} />
    </>
  );
}

/** The passcode-gated studio routes — legacy builds only; runtime events use
 *  the session-gated /host studio instead. */
function adminRoutes() {
  return (
    <>
      <Route path="admin" element={<AdminGate><Dashboard /></AdminGate>} />
      <Route path="admin/library" element={<AdminGate><Library /></AdminGate>} />
      <Route path="admin/assets" element={<AdminGate><Assets /></AdminGate>} />
      <Route path="admin/studio" element={<AdminGate><StudioShell /></AdminGate>} />
      <Route path="admin/creator" element={<AdminGate><StudioRedirect to="/admin/studio" /></AdminGate>} />
      <Route path="admin/creator3d" element={<AdminGate><StudioRedirect to="/admin/studio" /></AdminGate>} />
      <Route path="admin/moderation" element={<AdminGate><Moderation /></AdminGate>} />
      <Route path="admin/challenges" element={<AdminGate><Challenges /></AdminGate>} />
      <Route path="admin/settings" element={<AdminGate><Settings /></AdminGate>} />
      <Route path="admin/branding" element={<AdminGate><Branding /></AdminGate>} />
    </>
  );
}

/** App chrome. `select-none` was aimed at the guest capture surfaces (booth,
 *  wall, cards, manager console — stray long-press text selection during AR
 *  interaction); on the marketing/auth/host/admin pages it blocked normal
 *  text copying, so it now applies only to event-scoped guest routes — and to
 *  whole legacy builds, which are guest surfaces end to end. */
function AppShell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  // Telemetry route context (surface + event slug on every event/error row).
  // setRoute never throws and is a no-op on legacy builds' PostHog side.
  useLayoutEffect(() => { setRoute(pathname); }, [pathname]);
  const guestSurface = LEGACY_EVENT !== '' || /^\/(e|c|m|r|beam)(\/|$)/.test(pathname);
  return (
    <div
      className={`min-h-screen h-screen w-screen bg-brand-bg text-ivory font-sans overflow-hidden${
        guestSurface ? ' select-none' : ''
      }`}
    >
      {children}
    </div>
  );
}

/** The route Suspense fallback. Platform pages get Beamy (RouteLoading, same
 *  `bw-boot-delay`, CSS only). An event route (/e/**) and frozen legacy builds
 *  keep the quiet spinner: a guest must never see Beamwall's look before
 *  their event's own splash (owner, 2026-11-27). */
function RouteFallback() {
  const { pathname } = useLocation();
  if (LEGACY_EVENT || /^\/e(\/|$)/.test(pathname)) {
    return (
      <div role="status" aria-label="Loading" className="flex h-full w-full items-center justify-center app-bg">
        {/* Waits a beat: a route chunk that arrives quickly (the event
            pages preload theirs from index.html) shows only the page's
            background, never a spinner blink. Frozen legacy builds keep
            the immediate spinner they shipped with. */}
        <div aria-hidden className={LEGACY_EVENT ? undefined : 'bw-boot-delay'}>
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-white/15 border-t-[color:var(--color-accent)]" />
        </div>
      </div>
    );
  }
  return <RouteLoading />;
}

export default function App() {
  return (
    <Router>
      <AppShell>
        {!LEGACY_EVENT && <RouteProgress />}
        <ErrorBoundary label="app" fullScreen>
        <Suspense fallback={<RouteFallback />}>
        <Routes>
          {LEGACY_EVENT ? (
            /* ── Legacy single-event build: registry event at "/" ── */
            <Route path="/" element={<EventProvider slug={EVENT_ID} basePath=""><Outlet /></EventProvider>}>
              {guestRoutes()}
              {adminRoutes()}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          ) : (
            /* ── Runtime multi-tenant mode ── */
            <>
              {import.meta.env.DEV && (
                <Route path="/dev/studio" element={<Suspense fallback={null}><DevStudioHarness /></Suspense>} />
              )}
              {import.meta.env.DEV && (
                <Route path="/dev/asset-prep" element={<Suspense fallback={null}><DevAssetPrepTool /></Suspense>} />
              )}
              {import.meta.env.DEV && (
                <Route path="/dev/reveal-editor" element={<Suspense fallback={null}><DevRevealEditorHarness /></Suspense>} />
              )}
              <Route path="/e/:slug" element={<EventProvider><GuestZoomLock /><FirstLookHandover /><Suspense fallback={null}><KeepFollower /></Suspense><Outlet /></EventProvider>}>
                {guestRoutes()}
                {/* /e/:slug/admin/* falls through here — the studio moved to /host */}
                <Route path="*" element={<EventIndexRedirect />} />
              </Route>

              <Route path="/" element={<BeamyPage />} />
              <Route path="/classic" element={<KeepPreviousLook><ClassicLanding /></KeepPreviousLook>} />
              <Route path="/login" element={<Login />} />
              <Route path="/signup" element={<Signup />} />
              <Route path="/forgot-password" element={<ForgotPassword />} />
              <Route path="/reset-password" element={<ResetPassword />} />
              <Route path="/privacy" element={<Legal doc="privacy" />} />
              <Route path="/terms" element={<Legal doc="terms" />} />
              <Route path="/licences" element={<Licences />} />
              {/* Public guides. The bare path is the hub; an unknown :slug
                  renders the hub with a note rather than 404ing a printed link. */}
              <Route path="/guides" element={<Guides />} />
              <Route path="/guides/:slug" element={<Guides />} />
              {/* Partnerships: hidden internal hub + prospect decks (noindex). */}
              {/* Literal on purpose: importing SALES_HUB_PATH from salesTypes made
                  Rollup hoist the whole sales contract into the eager entry chunk.
                  salesHub.test.ts asserts this literal matches SALES_HUB_PATH. */}
              <Route path="/hub/p7m2k9qx" element={<SalesHub />} />
              <Route path="/hub/p7m2k9qx/crm" element={<SalesCrmPage />} />
              <Route path="/pitch/:slug" element={<PitchPage />} />
              <Route path="/book/:ref" element={<BookPage />} />
              <Route path="/try/:kit" element={<TryPage />} />
              <Route path="/beamy" element={<RedirectToHome />} />
              <Route path="/brand" element={<BrandPage />} />
              <Route path="/card-designs" element={<CardDesignGallery />} />
              <Route path="/reveal/preview" element={<RevealPreview />} />
              <Route path="/reveal/demo/:occasion" element={<RevealPage />} />
              <Route path="/reveal/:slug" element={<RevealPage />} />
              <Route path="/admin/reveals/:id" element={<RevealEditor />} />
              <Route path="/admin/qr-cards" element={<AdminQrCards />} />
              <Route path="/qr-cards/try" element={<QrCardsDemo />} />
              <Route path="/qr-cards/try/:slug" element={<QrCardsDemo />} />

              {/* Host platform (session-gated) */}
              {/* A new event starts with a NAME only (QuickCreate: default
                  booth, live, link + QR). The full-screen setup wizard is
                  /host/new/full and /host/setup/…; /host/new/assistant keeps
                  the AI concierge (admins only while host AI is off). */}
              <Route path="/host/new" element={<QuickCreate />} />
              <Route path="/host/new/full" element={<EventWizard />} />
              <Route path="/host/setup/:eventId/:step?" element={<EventWizard />} />
              <Route path="/host" element={<HostLayout />}>
                <Route index element={<EventsList />} />
                <Route path="new/assistant" element={<AiRoute fallback="/host/new"><NewEvent /></AiRoute>} />
                <Route path="concierge" element={<AiRoute fallback="/host"><Concierge /></AiRoute>} />
                <Route path="billing" element={<Billing />} />
                <Route path="support" element={<HostSupport />} />
                {/* Deep-linked asset import (?src=…) — reached from a link, not
                    the rail, so it adds no nav row. */}
                <Route path="import" element={<HostImport />} />
              </Route>
              <Route path="/host/events" element={<Navigate to="/host" replace />} />
              <Route path="/host/events/:id/qr-cards" element={<HostQrCards />} />
              <Route path="/host/events/:id/*" element={<EventStudio />} />

              {/* Platform super-admin — session + platform_admins gated, NOT event-scoped */}
              <Route path="/admin" element={<AdminLayout />}>
                <Route index element={<AdminOverview />} />
                <Route path="analytics/:section?" element={<AdminAnalytics />} />
                <Route path="usage" element={<Navigate to="/admin/analytics/capacity" replace />} />
                <Route path="customers" element={<AdminCustomers />} />
                <Route path="customers/:orgId" element={<AdminCustomerDetail />} />
                <Route path="events" element={<AdminEvents />} />
                <Route path="photo-ai" element={<AdminPhotoAi />} />
                <Route path="support" element={<AdminSupport />} />
                <Route path="host-emails" element={<AdminHostEmails />} />
                <Route path="features" element={<AdminFeatures />} />
                <Route path="landing" element={<AdminLanding />} />
                <Route path="home-assets" element={<AdminHomeAssets />} />
                <Route path="catalog" element={<AdminCatalog />} />
                <Route path="library" element={<AdminSharedLibrary />} />
                <Route path="library/import" element={<AdminLibraryImport />} />
                <Route path="payments" element={<AdminPayments />} />
                <Route path="credits" element={<AdminCredits />} />
                <Route path="users" element={<AdminUsers />} />
                <Route path="audit" element={<AdminAudit />} />
                <Route path="admins" element={<AdminAdmins />} />
                <Route path="connector" element={<AdminConnector />} />
                <Route path="reveals" element={<AdminReveals />} />
              </Route>

              {/* Greeting cards: public viewer + token-gated contribute page */}
              <Route path="/c/:publicId" element={<CardViewer />} />
              <Route path="/c/:publicId/contribute" element={<CardContribute />} />

              {/* Post-event album. A SIBLING of the guest tree, never inside
                  it: EventProvider replaces its children with "this event has
                  ended" for a signed-out guest, and the recap's whole job is to
                  keep working after that. It resolves the slug itself. */}
              <Route path="/r/:slug" element={<EventRecap />} />

              {/* Landing demo, cross-device: the visitor's REAL phone becomes
                  the booth and beams to the landing page's live wall. */}
              <Route path="/beam/:channelId" element={<BeamDemoPhone />} />

              {/* Day-of staff console (token-gated) */}
              <Route path="/m/:slug" element={<ManagerConsole />} />

              {/* Old top-level guest links / QR codes → default event */}
              <Route path="/booth" element={<RedirectToDefaultEvent />} />
              <Route path="/experience/:id" element={<RedirectToDefaultEvent />} />
              <Route path="/wall" element={<RedirectToDefaultEvent />} />
              <Route path="/upload" element={<RedirectToDefaultEvent />} />
              <Route path="/me" element={<RedirectToDefaultEvent />} />
              <Route path="/gallery" element={<RedirectToDefaultEvent />} />
              <Route path="/join" element={<RedirectToDefaultEvent />} />

              <Route path="/magic-preview" element={<MagicGallery />} />
              <Route path="/wanderwall" element={<Wanderwall />} />
              <Route path="/wanderwall/:slug" element={<Wanderwall />} />
              <Route path="/analytics-preview/:section?" element={<AnalyticsPreview />} />
              <Route path="/host-emails-preview" element={<HostEmailsPreview />} />
              <Route path="/email-preferences" element={<EmailPreferences />} />
              <Route path="/photos" element={<AccountPhotos />} />
              <Route path="/camera-lab" element={<CameraLab />} />
              <Route path="/camera-perf" element={<CameraPerf />} />
              <Route path="/ar-set-preview" element={<ArSetPreview />} />
              <Route path="*" element={<NotFound />} />
            </>
          )}
        </Routes>
        </Suspense>
        {/* Platform Copilot — one global mount so it persists across the
            /host rail pages AND the event studio (sibling route trees).
            Runtime mode only; visibility is gated inside the components. */}
        {/* Its own silent boundary: these chunks load on EVERY page, guest
            pages included, so a failed Copilot chunk (e.g. a tab left open
            across a deploy) must never replace a guest's booth with the
            app-wide error screen. */}
        {/* Per-event install manifest + the ?cachedebug readout (lib/pwa). */}
        {!LEGACY_EVENT && (
          <ErrorBoundary label="pwa" silent>
            <PwaChrome />
          </ErrorBoundary>
        )}
        {!LEGACY_EVENT && (
          <ErrorBoundary label="copilot" silent>
            <Suspense fallback={null}>
              <HostCopilot />
            </Suspense>
          </ErrorBoundary>
        )}
        </ErrorBoundary>

        {/* Report-an-issue dialog — mounted OUTSIDE the app ErrorBoundary on
            purpose. The Copilot above sits inside it, which is fine for an
            assistant; but the boundary's own fallback offers "tell us what
            happened", and a dialog mounted inside the subtree the boundary just
            replaced would be unmounted by the very crash it exists to report.
            It gets its own boundary so a fault in the reporter cannot take down
            the page, and every surface still keeps a mailto: fallback for the
            case where the database itself is unreachable. */}
        <ErrorBoundary label="report dialog" silent>
          <Suspense fallback={null}>
            <SupportDialogHost />
          </Suspense>
        </ErrorBoundary>
      </AppShell>
    </Router>
  );
}
