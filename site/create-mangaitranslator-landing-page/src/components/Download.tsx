import { APP_LOGO } from "../assets/logoBase64";
import { LINKS, useDownloadInfo } from "../data";
import { Reveal } from "../fx";
import { useLanguage } from "../i18n";
import { IconGithub, IconKofi, IconWarn, IconWindows } from "../icons";

export function Download() {
  const { downloadUrl, androidDownloadUrl, version } = useDownloadInfo();
  const { t } = useLanguage();
  const specs = t.download.specs(version);

  return (
    <section id="baixar" className="relative scroll-mt-20 bg-paper py-24">
      <div className="mx-auto max-w-7xl px-5">
        <Reveal>
          <div className="relative overflow-hidden border-[3px] border-ink bg-ink text-paper shadow-[14px_14px_0_var(--color-verm)]">
            <div className="halftone-paper halftone-drift pointer-events-none absolute inset-0 opacity-60" />
            <p className="writing-v pointer-events-none absolute right-6 top-8 font-brush text-5xl text-verm/30">
              翻訳開始
            </p>

            <div className="relative grid gap-12 p-8 sm:p-12 lg:grid-cols-2 lg:p-16">
              <div>
                <p className="font-pixel text-sm uppercase tracking-[0.25em] text-verm">
                  {t.download.eyebrow}
                </p>
                <h2 className="mt-4 font-display text-6xl uppercase leading-[0.92] md:text-7xl">
                  {t.download.titleLine1}
                  <br />
                  <span className="text-verm">{t.download.titleAccent}</span>
                </h2>
                <p className="mt-6 max-w-md leading-relaxed text-paper/75">{t.download.desc}</p>

                <div className="mt-9 flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-center">
                  <a
                    href={downloadUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="group flex items-center justify-center gap-3 border-[3px] border-paper bg-verm px-7 py-4 font-display text-xl tracking-wide text-paper shadow-[7px_7px_0_var(--color-paper)] transition-all duration-200 hover:-translate-y-1 hover:bg-verm2 active:translate-y-0 active:shadow-none"
                  >
                    <IconWindows className="h-5 w-5" />
                    WINDOWS x64
                  </a>
                  <a
                    href={androidDownloadUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-center gap-3 border-[3px] border-paper bg-paper px-7 py-4 font-display text-xl tracking-wide text-ink shadow-[7px_7px_0_var(--color-verm)] transition-all duration-200 hover:-translate-y-1 active:translate-y-0 active:shadow-none"
                  >
                    ANDROID APK
                  </a>
                  <div className="flex gap-3">
                    <a
                      href={LINKS.latest}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-2 border-[3px] border-paper px-4 py-3 font-pixel text-sm text-paper transition-colors duration-200 hover:bg-paper hover:text-ink"
                    >
                      <IconGithub className="h-4 w-4" />
                      {t.download.releases}
                    </a>
                    <a
                      href={LINKS.kofi}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-2 border-[3px] border-paper bg-kofi px-4 py-3 font-pixel text-sm text-paper transition-all duration-200 hover:-translate-y-0.5"
                    >
                      <IconKofi className="h-4 w-4" />
                      {t.download.kofi}
                    </a>
                  </div>
                </div>
                <p className="mt-4 font-pixel text-xs text-paper/50">{t.download.micro(version)}</p>
              </div>

              <div className="lg:pl-8">
                <p className="font-pixel text-sm uppercase tracking-[0.2em] text-paper/50">
                  {t.download.specsTitle}
                </p>
                <dl className="mt-4">
                  {specs.map((s) => (
                    <div
                      key={s.k}
                      className="group flex items-baseline justify-between gap-4 border-b-2 border-paper/15 py-3.5 transition-colors duration-200 hover:border-verm"
                    >
                      <dt className="font-pixel text-xs uppercase tracking-widest text-paper/50">
                        {s.k}
                      </dt>
                      <dd className="text-right font-display text-lg tracking-wide text-paper group-hover:text-verm">
                        {s.v}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>
          </div>
        </Reveal>

        <Reveal delay={140}>
          <div className="mx-auto mt-10 grid max-w-5xl gap-6 md:grid-cols-2">
            <div className="hazard border-[3px] border-ink bg-parch pt-8">
              <div className="p-6 sm:p-7">
                <p className="flex items-center gap-3 font-display text-2xl uppercase tracking-wide text-ink">
                  <IconWarn className="h-7 w-7 shrink-0 text-verm" />
                  {t.download.smartScreen.title}
                </p>
                <p className="mt-3 text-[15px] leading-relaxed text-ink/75">
                  {t.download.smartScreen.beforeBold1}
                  <strong className="text-ink">{t.download.smartScreen.bold1}</strong>
                  {t.download.smartScreen.between}
                  <strong className="text-ink">{t.download.smartScreen.bold2}</strong>
                  {t.download.smartScreen.after}
                </p>
              </div>
            </div>

            <div className="hazard border-[3px] border-ink bg-parch pt-8">
              <div className="p-6 sm:p-7">
                <p className="flex items-center gap-3 font-display text-2xl uppercase tracking-wide text-ink">
                  <IconWarn className="h-7 w-7 shrink-0 text-verm" />
                  {t.download.playProtect.title}
                </p>
                <p className="mt-3 text-[15px] leading-relaxed text-ink/75">
                  {t.download.playProtect.beforeBold}
                  <strong className="text-ink">{t.download.playProtect.bold}</strong>
                  {t.download.playProtect.after}
                </p>
              </div>
            </div>
          </div>
        </Reveal>

        <Reveal delay={200}>
          <p className="mt-10 text-center font-pixel text-sm text-ink/55">
            {t.download.responsibleUse}
          </p>
        </Reveal>
      </div>
    </section>
  );
}

export function Footer() {
  const { version } = useDownloadInfo();
  const { t } = useLanguage();
  return (
    <footer className="border-t-[6px] border-verm bg-ink pb-8 pt-16 text-paper">
      <div className="mx-auto max-w-7xl px-5">
        <div className="grid gap-12 md:grid-cols-[1.5fr_1fr_1fr]">
          <div>
            <a href="#topo" className="group flex items-center gap-3">
              <span className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-[0.55rem] border-2 border-paper/90 bg-ink shadow-[2px_2px_0_var(--color-verm)] transition-transform duration-300 group-hover:-rotate-12 group-hover:scale-105">
                <img
                  src={APP_LOGO}
                  alt={t.footer.logoAlt}
                  className="h-full w-full object-cover select-none"
                  draggable={false}
                />
              </span>
              <span className="font-display text-2xl tracking-wide">
                MANGAI<span className="text-verm">.</span>
              </span>
            </a>
            <p className="mt-5 max-w-sm leading-relaxed text-paper/65">
              {t.footer.taglinePre}
              <strong className="text-paper">{t.footer.taglineBold1}</strong>
              {t.footer.taglineMid}
              <strong className="text-paper">{t.footer.taglineBold2}</strong>
              {t.footer.taglineEnd}
            </p>
            <p className="mt-5 flex items-center gap-3 font-brush text-xl text-verm">
              漫画は愛{" "}
              <span className="font-pixel text-xs text-paper/40">{t.footer.craftNote}</span>
            </p>
          </div>

          <div>
            <p className="font-pixel text-xs uppercase tracking-[0.25em] text-paper/40">
              {t.footer.projectHeading}
            </p>
            <ul className="mt-4 space-y-3 font-pixel text-sm">
              {[
                { href: LINKS.repo, label: t.footer.projectLinks.github },
                { href: LINKS.latest, label: t.footer.projectLinks.release(version) },
                { href: LINKS.license, label: t.footer.projectLinks.license },
                { href: LINKS.issues, label: t.footer.projectLinks.bug },
                { href: "#roadmap", label: t.footer.projectLinks.roadmap },
              ].map((l) => (
                <li key={l.href}>
                  <a
                    href={l.href}
                    target={l.href.startsWith("http") ? "_blank" : undefined}
                    rel="noreferrer"
                    className="link-slash text-paper/75 transition-colors hover:text-paper"
                  >
                    {l.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <p className="font-pixel text-xs uppercase tracking-[0.25em] text-paper/40">
              {t.footer.communityHeading}
            </p>
            <ul className="mt-4 space-y-3 font-pixel text-sm">
              <li>
                <a
                  href={LINKS.kofi}
                  target="_blank"
                  rel="noreferrer"
                  className="link-slash inline-flex items-center gap-2 text-paper/75 transition-colors hover:text-kofi"
                >
                  <IconKofi className="h-4 w-4" /> {t.footer.kofi}
                </a>
              </li>
              <li>
                <a
                  href={LINKS.issues}
                  target="_blank"
                  rel="noreferrer"
                  className="link-slash text-paper/75 transition-colors hover:text-paper"
                >
                  {t.footer.suggest}
                </a>
              </li>
              <li>
                <a
                  href={LINKS.repo}
                  target="_blank"
                  rel="noreferrer"
                  className="link-slash text-paper/75 transition-colors hover:text-paper"
                >
                  {t.footer.star}
                </a>
              </li>
            </ul>
            <p className="mt-6 border-2 border-paper/20 px-3 py-2 font-pixel text-[11px] leading-relaxed text-paper/45">
              {t.footer.status}
            </p>
          </div>
        </div>

        <div className="mt-12 flex flex-wrap items-center justify-between gap-4 border-t-2 border-paper/15 pt-6 font-pixel text-xs text-paper/45">
          <p>{t.footer.copyright}</p>
          <p>
            {version} · {t.footer.betaLabel} ·{" "}
            <span className="font-brush text-sm text-verm">翻訳は愛だ</span>
          </p>
        </div>
      </div>
    </footer>
  );
}
