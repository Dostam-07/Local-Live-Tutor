import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  BookOpenIcon,
  CalculatorIcon,
  ClockIcon,
  CloseIcon,
  FileTextIcon,
  GraduationCapIcon,
  HomeIcon,
  LibraryIcon,
  MenuIcon,
  MessageSquareIcon,
  PenToolIcon,
  SearchIcon,
  SettingsIcon,
  SparklesIcon,
  TrendingUpIcon,
  UsersIcon,
} from "./components/Icons";
import { useEffect, useState } from "react";
import type { Session } from "@local-live-tutor/shared";

import { GeminiKeyModal } from "./components/GeminiKeyModal";
import { ProfileSwitcher } from "./components/ProfileSwitcher";
import { ProviderStatusPill } from "./features/session/ProviderStatusPill";
import { api } from "./lib/api";

export default function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const inWorkspace =
    /^\/sessions\/[^/]+$/.test(location.pathname) || location.pathname === "/";

  const [searchQuery, setSearchQuery] = useState("");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [latestSession, setLatestSession] = useState<Session | null>(null);

  // Warm provider health cache & load latest real session
  useEffect(() => {
    void fetch("/api/providers/health").catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!inWorkspace) {
      api
        .listSessions()
        .then((list) => {
          if (list && list.length > 0) {
            setLatestSession(list[0] ?? null);
          } else {
            setLatestSession(null);
          }
        })
        .catch(() => null);
    }
  }, [inWorkspace, location.pathname]);

  // Close mobile sidebar on route change
  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    navigate(`/search?q=${encodeURIComponent(searchQuery.trim())}`);
  };

  if (inWorkspace) {
    return (
      <div className="flex h-full min-h-screen flex-col bg-shell text-ink">
        <a href="#main-content" className="skip-link">
          Skip to lesson content
        </a>
        <main id="main-content" className="min-h-0 flex-1 overflow-hidden">
          <Outlet />
        </main>
        <GeminiKeyModal />
      </div>
    );
  }

  const navLinks = [
    { to: "/", label: "Home", Icon: HomeIcon },
    { to: "/learning", label: "My Learning", Icon: BookOpenIcon },
    { to: "/subjects", label: "Subjects", Icon: CalculatorIcon },
    { to: "/library", label: "Learning Library", Icon: LibraryIcon },
    { to: "/documents", label: "Documents", Icon: FileTextIcon },
    { to: "/transcript", label: "Transcript", Icon: MessageSquareIcon },
    { to: "/history", label: "Session History", Icon: ClockIcon },
    { to: "/progress", label: "Progress", Icon: TrendingUpIcon },
    { to: "/what-if", label: "What if?", Icon: SparklesIcon },
    { to: "/preferences", label: "Tutor Preferences", Icon: SparklesIcon },
    { to: "/settings", label: "Settings", Icon: SettingsIcon },
    { to: "/parent", label: "Parent View", Icon: UsersIcon },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-shell text-ink">
      <a href="#main-content" className="skip-link">
        Skip to lesson content
      </a>

      {/* Top Header */}
      <header className="sticky top-0 z-40 flex shrink-0 items-center justify-between gap-3 border-b border-paper-grid bg-surface/95 px-3 py-2.5 backdrop-blur-md sm:px-5">
        {/* Left: Mobile hamburger & Brand */}
        <div className="flex items-center gap-2.5 sm:gap-3">
          <button
            type="button"
            aria-label="Toggle navigation menu"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-paper-grid bg-surface-raised text-ink hover:bg-white/10 md:hidden"
          >
            {mobileMenuOpen ? <CloseIcon size={18} /> : <MenuIcon size={18} />}
          </button>

          <Link to="/" className="flex items-center gap-2.5 text-left">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#F5B731]/40 bg-[#F5B731]/15 text-[#F5B731]">
              <GraduationCapIcon size={20} />
            </span>
            <div>
              <span className="block font-serif text-base font-bold leading-none text-ink">
                AI Teacher
              </span>
              <span className="mt-0.5 block text-xs leading-tight text-ink-soft">
                Socratic chalkboard tutor
              </span>
            </div>
          </Link>
        </div>

        {/* Center: Global Search Bar */}
        <form onSubmit={handleSearch} className="hidden max-w-md flex-1 sm:block">
          <div className="relative">
            <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-soft">
              <SearchIcon size={15} />
            </span>
            <input
              type="search"
              placeholder="Search lessons, topics, or concepts…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="min-h-[40px] w-full rounded-full border border-paper-grid bg-shell py-1.5 pl-9 pr-4 text-sm text-ink placeholder:text-ink-soft/70 outline-none focus:border-[#F5B731]"
            />
          </div>
        </form>

        {/* Right: Quick actions & profile */}
        <div className="flex items-center gap-2 sm:gap-3">
          {latestSession && (
            <Link
              to={`/sessions/${latestSession.id}`}
              className="hidden items-center gap-1.5 rounded-full border border-[#F5B731]/40 bg-[#F5B731]/15 px-3 py-1.5 text-xs font-semibold text-[#FFE066] hover:bg-[#F5B731]/25 lg:flex"
              title={latestSession.title ?? "Current session"}
            >
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              <span className="max-w-[120px] truncate">
                {latestSession.title ?? `${latestSession.subject} lesson`}
              </span>
            </Link>
          )}

          <ProviderStatusPill />
          <ProfileSwitcher />
        </div>
      </header>

      {/* Main layout with sidebar and content */}
      <div className="flex flex-1">
        {/* Sidebar Navigation */}
        <aside
          className={`fixed inset-y-0 left-0 z-30 flex w-60 shrink-0 flex-col border-r border-paper-grid bg-surface p-3 transition-transform duration-200 md:sticky md:top-[57px] md:h-[calc(100vh-57px)] md:translate-x-0 md:overflow-y-auto ${
            mobileMenuOpen ? "translate-x-0 pt-16 md:pt-3" : "-translate-x-full"
          }`}
        >
          {/* New Session CTA */}
          <Link
            to="/"
            className={`mb-3 flex min-h-[40px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[#F5B731] px-3.5 py-2 text-sm font-semibold text-[#0B0E14] shadow-sm transition-colors hover:bg-[#F7C552] ${
              location.pathname === "/" ? "ring-2 ring-[#F5B731]/60 ring-offset-2 ring-offset-surface" : ""
            }`}
          >
            <PenToolIcon size={16} />
            <span>New session</span>
          </Link>

          {/* Nav items */}
          <nav aria-label="Main navigation" className="flex-1 space-y-0.5">
            {navLinks.map((link) => {
              const active =
                link.to === "/"
                  ? location.pathname === "/"
                  : location.pathname.startsWith(link.to);
              const Icon = link.Icon;

              return (
                <Link
                  key={link.to}
                  to={link.to}
                  className={`flex min-h-[36px] items-center gap-2.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                    active
                      ? "border border-[#F5B731]/35 bg-[#F5B731]/15 font-semibold text-[#FFE066]"
                      : "text-ink-soft hover:bg-white/5 hover:text-ink"
                  }`}
                >
                  <Icon size={16} />
                  <span className="truncate">{link.label}</span>
                </Link>
              );
            })}
          </nav>
        </aside>

        {/* Backdrop for mobile menu */}
        {mobileMenuOpen && (
          <div
            className="fixed inset-0 z-20 bg-black/60 md:hidden"
            onClick={() => setMobileMenuOpen(false)}
          />
        )}

        {/* Content Area */}
        <main
          id="main-content"
          className="min-w-0 flex-1 bg-shell p-4 sm:p-6 lg:p-8"
        >
          <Outlet />
        </main>
      </div>
      <GeminiKeyModal />
    </div>
  );
}
