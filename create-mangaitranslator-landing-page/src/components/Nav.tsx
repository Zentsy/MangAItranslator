import { useEffect, useState } from "react";
import { APP_LOGO } from "../assets/logoBase64";
import { useDownloadInfo } from "../data";
import { useLanguage } from "../i18n";
import { IconWindows } from "../icons";
import { cn } from "../utils/cn";

export default function Nav() {
  const { downloadUrl, version } = useDownloadInfo();
  const { lang, setLang, t } = useLanguage();
  const [scrolled, setScrolled] = useState(false);
  const [progress, setProgress] = useState(0);

  const navItems = [
    { href: "#recursos", label: t.nav.links.features },
    { href: "#fluxo", label: t.nav.links.flow },
    { href: "#motores", label: t.nav.links.engines },
    { href: "#por-dentro", label: t.nav.links.inside },
    { href: "#roadmap", label: t.nav.links.roadmap },
  ];

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      setScrolled(y > 24);
      const h = document.documentElement.scrollHeight - window.innerHeight;
      setProgress(h > 0 ? Math.min(100, (y / h) * 100) : 0);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      className={cn(
        "fixed inset-x-0 top-0 z-50 bg-ink text-paper transition-shadow duration-300",
        scrolled ? "shadow-[0_4px_0_var(--color-verm)]" : "shadow-[0_3px_0_var(--color-ink3)]",
      )}
    >
      <div
        className="absolute left-0 top-0 h-[3px] bg-verm transition-[width] duration-150 ease-out"
        style={{ width: `${progress}%` }}
        aria-hidden
      />
      <nav className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 sm:gap-4 sm:px-5">
        <a href="#topo" className="group flex shrink-0 items-center gap-2.5 sm:gap-3">
          <span className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-[0.55rem] border-2 border-paper/90 bg-ink shadow-[2px_2px_0_var(--color-verm)] transition-transform duration-300 group-hover:-rotate-12 group-hover:scale-105 sm:h-10 sm:w-10">
            <img
              src={APP_LOGO}
              alt={t.nav.logoAlt}
              className="h-full w-full object-cover select-none"
              draggable={false}
            />
          </span>
          <span className="leading-none">
            <span className="block font-display text-lg tracking-wide sm:text-xl">
              MANGAI<span className="text-verm">.</span>
            </span>
            <span className="hidden font-pixel text-[10px] text-paper/60 sm:block">
              トランスレーター {version}
            </span>
          </span>
        </a>

        <div className="ml-6 hidden items-center gap-5 lg:flex xl:ml-8 xl:gap-6">
          {navItems.map((n) => (
            <a
              key={n.href}
              href={n.href}
              className="link-slash whitespace-nowrap font-pixel text-sm uppercase tracking-widest text-paper/80 transition-colors hover:text-paper"
            >
              {n.label}
            </a>
          ))}
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-2 sm:gap-3">
          {/* Seletor de idioma EN | PT */}
          <div
            role="group"
            aria-label={t.nav.switcherAria}
            className="flex shrink-0 items-center border-2 border-paper/40 bg-ink2 p-0.5 font-pixel text-[11px] leading-none"
          >
            <button
              type="button"
              onClick={() => setLang("en")}
              aria-pressed={lang === "en"}
              aria-label={t.nav.enAria}
              className={cn(
                "cursor-pointer px-2 py-1.5 tracking-widest transition-colors",
                lang === "en"
                  ? "bg-verm text-paper"
                  : "text-paper/70 hover:bg-paper/10 hover:text-paper",
              )}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setLang("pt")}
              aria-pressed={lang === "pt"}
              aria-label={t.nav.ptAria}
              className={cn(
                "cursor-pointer px-2 py-1.5 tracking-widest transition-colors",
                lang === "pt"
                  ? "bg-verm text-paper"
                  : "text-paper/70 hover:bg-paper/10 hover:text-paper",
              )}
            >
              PT
            </button>
          </div>

          <span className="hidden border-2 border-paper/30 px-2 py-1 font-pixel text-xs text-paper/70 xl:block">
            {version} · beta
          </span>
          <a
            href={downloadUrl}
            target="_blank"
            rel="noreferrer"
            className="group flex shrink-0 items-center gap-1.5 border-[3px] border-paper bg-verm px-3 py-2 font-display text-xs tracking-wider text-paper shadow-[3px_3px_0_var(--color-paper)] transition-all duration-200 hover:-translate-y-0.5 hover:bg-verm2 active:translate-y-0 active:shadow-none sm:gap-2 sm:px-4 sm:text-sm sm:shadow-[4px_4px_0_var(--color-paper)]"
          >
            <IconWindows className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            {t.nav.download}
          </a>
        </div>
      </nav>
    </header>
  );
}
