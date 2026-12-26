import {
  Activity,
  AudioWaveform,
  BookOpen,
  Disc3,
  FolderOpen,
  Home as HomeIcon,
  Menu,
  MessageCircleQuestion,
  Mic2,
  Music4,
  Settings as Cog,
  SlidersHorizontal,
  Timer,
  User,
  Users,
} from 'lucide-react'
import type { ComponentType } from 'react'
import { lazy, Suspense, useEffect, useState } from 'react'
import { NavLink, Outlet, Route, Routes, useLocation } from 'react-router'
import type { MsgKey } from './i18n'
import { applyLook, useT } from './i18n'
import { installErrorLog, logError } from './lib/errors'
import { setImportFallback } from './lib/media'
import { collectGarbage } from './lib/projects'
import { serverConvert } from './ui/serverConvert'
import { useSettings } from './lib/settings'
import { useLibrary } from './store/library'
import { useAssistantPanel } from './store/panel'
import { ErrorBoundary } from './ui/ErrorBoundary'
import { ConfirmHost, cx, Dialog, ToastHost } from './ui/kit'

const Home = lazy(() => import('./pages/Home'))
const Learn = lazy(() => import('./pages/Learn'))
const LessonPage = lazy(() => import('./pages/LessonPage'))
const FretboardPage = lazy(() => import('./pages/FretboardPage'))
const ChordsPage = lazy(() => import('./pages/ChordsPage'))
const QuizPage = lazy(() => import('./pages/QuizPage'))
const TunerPage = lazy(() => import('./pages/TunerPage'))
const Practice = lazy(() => import('./pages/Practice'))
const Runner = lazy(() => import('./pages/Runner'))
const Intelligence = lazy(() => import('./pages/Intelligence'))
const StudioHome = lazy(() => import('./pages/StudioHome'))
const Studio = lazy(() => import('./pages/studio/Studio'))
const Cover = lazy(() => import('./pages/Cover'))
const Songs = lazy(() => import('./pages/Songs'))
const Projects = lazy(() => import('./pages/Projects'))
const Presets = lazy(() => import('./pages/Presets'))
const Community = lazy(() => import('./pages/Community'))
const Profile = lazy(() => import('./pages/Profile'))
const AccountLink = lazy(() => import('./pages/AccountLink'))
const Privacy = lazy(() => import('./pages/Privacy'))
const SettingsPage = lazy(() => import('./pages/SettingsPage'))
const Assistant = lazy(() => import('./ui/Assistant'))

type Item = { to: string; key: MsgKey; icon: ComponentType<{ className?: string }> }
const NAV: { key: MsgKey; items: Item[] }[] = [
  {
    key: 'nav.play',
    items: [
      { to: '/', key: 'nav.home', icon: HomeIcon },
      { to: '/learn', key: 'nav.learn', icon: BookOpen },
      { to: '/practice', key: 'nav.practice', icon: Timer },
      { to: '/intelligence', key: 'nav.intelligence', icon: Activity },
    ],
  },
  {
    key: 'nav.make',
    items: [
      { to: '/studio', key: 'nav.studio', icon: AudioWaveform },
      { to: '/cover', key: 'nav.cover', icon: Mic2 },
      { to: '/songs', key: 'nav.songs', icon: Music4 },
      { to: '/projects', key: 'nav.projects', icon: FolderOpen },
      { to: '/presets', key: 'nav.presets', icon: SlidersHorizontal },
    ],
  },
  {
    key: 'nav.you',
    items: [
      { to: '/community', key: 'nav.community', icon: Users },
      { to: '/profile', key: 'nav.profile', icon: User },
      { to: '/settings', key: 'nav.settings', icon: Cog },
    ],
  },
]
const ALL = NAV.flatMap((g) => g.items)
const MOBILE = ['/', '/learn', '/practice', '/studio'].map((p) => ALL.find((i) => i.to === p)!)

function Loading() {
  const t = useT()
  return (
    <div role="status" className="p-10 text-sm text-muted">
      {t('common.loading')}
    </div>
  )
}

function NavItem({ item, onClick }: { item: Item; onClick?: () => void }) {
  const t = useT()
  return (
    <NavLink
      to={item.to}
      end={item.to === '/'}
      onClick={onClick}
      className={({ isActive }) =>
        cx(
          'flex h-9 items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors',
          isActive
            ? 'bg-raised font-medium text-text shadow-[inset_3px_0_0_var(--accent)] rtl:shadow-[inset_-3px_0_0_var(--accent)]'
            : 'text-muted hover:bg-raised hover:text-text',
        )
      }
    >
      <item.icon className="size-[17px]" />
      {t(item.key)}
    </NavLink>
  )
}

function Shell() {
  const t = useT()
  const [more, setMore] = useState(false)
  const loc = useLocation()
  const toggleAssistant = useAssistantPanel((s) => s.toggle)
  return (
    <div className="flex min-h-dvh">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-accent px-3 py-2 text-accent-ink focus:not-sr-only focus:fixed focus:start-3 focus:top-3"
      >
        {t('nav.skip')}
      </a>
      <aside className="sticky top-0 hidden h-dvh w-52 shrink-0 flex-col border-e border-line bg-surface px-3 py-4 md:flex">
        <NavLink
          to="/"
          className="ltr mb-5 flex items-center gap-2 px-2.5 text-[15px] font-bold tracking-tight [font-stretch:118%]"
        >
          <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" className="size-6" />
          Wanger Guitar
        </NavLink>
        <nav aria-label={t('nav.main')} className="flex flex-1 flex-col gap-5 overflow-y-auto">
          {NAV.map((g) => (
            <div key={String(g.key)} role="group" aria-label={t(g.key)} className="flex flex-col gap-0.5">
              {g.items.map((i) => (
                <NavItem key={i.to} item={i} />
              ))}
            </div>
          ))}
        </nav>
        <button
          type="button"
          onClick={toggleAssistant}
          className="mt-3 flex h-9 items-center gap-2.5 rounded-md border border-line px-2.5 text-sm hover:border-muted"
        >
          <MessageCircleQuestion className="size-[17px]" />
          {t('assistant.title')}
        </button>
      </aside>
      <main id="main" tabIndex={-1} className="min-w-0 flex-1 pb-20 outline-none md:pb-0">
        <ErrorBoundary resetKey={loc.pathname}>
          <Suspense fallback={<Loading />}>
            <Outlet />
          </Suspense>
        </ErrorBoundary>
      </main>
      <nav
        aria-label={t('nav.main')}
        className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {MOBILE.map((i) => (
          <NavLink
            key={i.to}
            to={i.to}
            end={i.to === '/'}
            className={({ isActive }) =>
              cx(
                'flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px]',
                isActive ? 'text-accent' : 'text-muted',
              )
            }
          >
            <i.icon className="size-5" />
            {t(i.key)}
          </NavLink>
        ))}
        <button
          type="button"
          onClick={() => setMore(true)}
          className="flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] text-muted"
        >
          <Menu className="size-5" />
          {t('nav.more')}
        </button>
      </nav>
      <Dialog open={more} onClose={() => setMore(false)} title={t('nav.more')}>
        <div className="grid grid-cols-2 gap-1">
          {ALL.filter((i) => !MOBILE.includes(i)).map((i) => (
            <NavItem key={i.to} item={i} onClick={() => setMore(false)} />
          ))}
          <button
            type="button"
            className="flex h-9 items-center gap-2.5 px-2.5 text-sm text-muted"
            onClick={() => {
              setMore(false)
              toggleAssistant()
            }}
          >
            <MessageCircleQuestion className="size-[17px]" />
            {t('assistant.title')}
          </button>
        </div>
      </Dialog>
    </div>
  )
}

function NotFound() {
  const t = useT()
  return (
    <div className="px-5 py-20 text-center">
      <Disc3 className="mx-auto mb-3 size-8 text-muted" />
      <h1 className="text-xl">{t('notFound.title')}</h1>
      <NavLink to="/" className="mt-3 inline-block text-accent underline">
        {t('notFound.back')}
      </NavLink>
    </div>
  )
}

let logging = false
export function App() {
  const lang = useSettings((s) => s.lang)
  const theme = useSettings((s) => s.theme)
  const assistant = useAssistantPanel((s) => s.open)
  useEffect(() => applyLook(lang, theme), [lang, theme])
  useEffect(() => {
    if (!logging) installErrorLog()
    logging = true
    void useLibrary.getState().load()
    // copies that playback and analysis leave behind; a day old, so nothing in use is touched
    void collectGarbage(86_400_000).catch(logError)
    setImportFallback(serverConvert)
  }, [])
  return (
    <>
      <Routes>
        <Route element={<Shell />}>
          <Route index element={<Home />} />
          <Route path="learn" element={<Learn />} />
          <Route path="learn/lesson/:id" element={<LessonPage />} />
          <Route path="learn/scales" element={<FretboardPage />} />
          <Route path="learn/chords" element={<ChordsPage />} />
          <Route path="learn/quiz/:kind" element={<QuizPage />} />
          <Route path="learn/tuner" element={<TunerPage />} />
          <Route path="practice" element={<Practice />} />
          <Route path="practice/:id" element={<Runner />} />
          <Route path="intelligence" element={<Intelligence />} />
          <Route path="studio" element={<StudioHome />} />
          <Route path="cover" element={<Cover />} />
          <Route path="cover/:id" element={<Cover />} />
          <Route path="songs" element={<Songs />} />
          <Route path="projects" element={<Projects />} />
          <Route path="presets" element={<Presets />} />
          <Route path="community" element={<Community />} />
          <Route path="profile" element={<Profile />} />
          <Route path="account/:purpose" element={<AccountLink />} />
          <Route path="privacy" element={<Privacy />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="*" element={<NotFound />} />
        </Route>
        <Route
          path="studio/:id"
          element={
            <ErrorBoundary>
              <Suspense fallback={<Loading />}>
                <Studio />
              </Suspense>
            </ErrorBoundary>
          }
        />
      </Routes>
      {assistant && (
        <Suspense fallback={null}>
          <Assistant />
        </Suspense>
      )}
      <ConfirmHost />
      <ToastHost />
    </>
  )
}
