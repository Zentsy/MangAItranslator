import { LINKS } from "../data";
import { Reveal } from "../fx";
import { useLanguage } from "../i18n";
import { IconBolt, IconChatGpt, IconChip, IconOrbit, IconServer, IconSpark4, IconWarn } from "../icons";

const OTHER_ICONS = [IconOrbit, IconChip, IconServer];

export default function Engines() {
  const { t } = useLanguage();
  return (
    <section id="motores" className="relative scroll-mt-20 bg-paper py-24">
      <div className="halftone pointer-events-none absolute -right-28 top-10 h-[420px] w-[420px] opacity-50 [mask-image:radial-gradient(circle,black_25%,transparent_70%)]" />

      <div className="relative mx-auto max-w-7xl px-5">
        <Reveal>
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <p className="font-pixel text-sm uppercase tracking-[0.25em] text-verm">
                {t.engines.eyebrow}
              </p>
              <h2 className="mt-4 font-display text-5xl uppercase leading-[0.95] text-ink md:text-6xl">
                {t.engines.titlePre}
                <span className="otl-ink">{t.engines.titleOutline}</span>
              </h2>
            </div>
            <p className="max-w-md leading-relaxed text-ink/70">{t.engines.desc}</p>
          </div>
        </Reveal>

        <div className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-12">
          {/* Gemini — highlight */}
          <Reveal className="lg:col-span-6">
            <article className="relative h-full overflow-hidden border-[3px] border-ink bg-ink p-8 text-paper shadow-[10px_10px_0_var(--color-verm)] transition-transform duration-300 hover:-translate-y-1">
              <div className="halftone-paper pointer-events-none absolute -bottom-16 -right-16 h-72 w-72 opacity-60 [mask-image:radial-gradient(circle,black_30%,transparent_72%)]" />
              <span className="absolute right-6 top-6 rotate-2 bg-verm px-3 py-1 font-pixel text-xs tracking-widest text-paper">
                {t.engines.gemini.badge}
              </span>
              <IconSpark4 className="h-12 w-12 text-verm" />
              <h3 className="mt-5 font-display text-4xl uppercase tracking-wide">Gemini</h3>
              <p className="mt-3 max-w-md leading-relaxed text-paper/75">{t.engines.gemini.desc}</p>
              <div className="mt-6 flex flex-wrap gap-2">
                {t.engines.gemini.chips.map((chip) => (
                  <span key={chip} className="border-2 border-paper/25 px-3 py-1 font-pixel text-xs text-paper/80">
                    {chip}
                  </span>
                ))}
              </div>
            </article>
          </Reveal>

          {/* ChatGPT (Plan · OAuth Beta) */}
          <Reveal delay={80} className="lg:col-span-6">
            <article className="relative h-full overflow-hidden border-[3px] border-ink bg-paper p-8 text-ink shadow-[10px_10px_0_var(--color-ink)] transition-transform duration-300 hover:-translate-y-1">
              <div className="halftone pointer-events-none absolute -bottom-16 -right-16 h-72 w-72 opacity-40 [mask-image:radial-gradient(circle,black_30%,transparent_72%)]" />
              <span className="absolute right-6 top-6 -rotate-2 bg-verm px-3 py-1 font-pixel text-xs tracking-widest text-paper">
                {t.engines.chatgpt.badge}
              </span>
              <IconChatGpt className="h-12 w-12 text-ink" />
              <h3 className="mt-5 font-display text-4xl uppercase tracking-wide text-ink">
                {t.engines.chatgpt.name}
              </h3>
              <p className="mt-3 max-w-md leading-relaxed text-ink/75">{t.engines.chatgpt.desc}</p>
              <div className="mt-6 flex flex-wrap gap-2">
                {t.engines.chatgpt.chips.map((chip) => (
                  <span key={chip} className="border-2 border-ink/30 bg-ink/5 px-3 py-1 font-pixel text-xs text-ink">
                    {chip}
                  </span>
                ))}
              </div>
            </article>
          </Reveal>

          {/* Groq — Turbo */}
          <Reveal delay={100} className="lg:col-span-3">
            <article className="relative h-full overflow-hidden border-[3px] border-ink bg-verm p-6 text-paper shadow-[7px_7px_0_var(--color-ink)] transition-transform duration-300 hover:-translate-y-1.5">
              <div className="halftone-paper pointer-events-none absolute -right-14 -top-14 h-44 w-44 opacity-50 [mask-image:radial-gradient(circle,black_30%,transparent_72%)]" />
              <div className="flex items-start justify-between">
                <IconBolt className="h-10 w-10 text-paper" />
                <span className="bg-ink px-2 py-0.5 font-pixel text-[11px] tracking-widest text-paper">
                  {t.engines.groq.badge}
                </span>
              </div>
              <h3 className="mt-5 font-display text-2xl uppercase tracking-wide">Groq</h3>
              <p className="mt-2 text-sm leading-relaxed text-paper/90">{t.engines.groq.desc}</p>
            </article>
          </Reveal>

          {/* Complementary trio */}
          {t.engines.others.map((e, i) => {
            const Icon = OTHER_ICONS[i];
            return (
              <Reveal key={e.name} delay={(i + 2) * 70} className="lg:col-span-3">
                <article className="group h-full border-[3px] border-ink bg-paper p-6 shadow-[7px_7px_0_var(--color-ink)] transition-all duration-300 hover:-translate-y-1.5 hover:shadow-[10px_10px_0_var(--color-verm)]">
                  <div className="flex items-start justify-between">
                    <Icon className="h-10 w-10 text-ink transition-colors duration-300 group-hover:text-verm" />
                    <span className="border-2 border-ink px-2 py-0.5 font-pixel text-[11px] tracking-widest">
                      {e.tag}
                    </span>
                  </div>
                  <h3 className="mt-5 font-display text-2xl uppercase tracking-wide text-ink">
                    {e.name}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-ink/70">{e.desc}</p>
                </article>
              </Reveal>
            );
          })}
        </div>

        <Reveal delay={100}>
          <div className="mt-12 border-t-[3px] border-ink pt-7">
            <p className="font-pixel text-sm uppercase tracking-[0.2em] text-ink/60">
              {t.engines.modelsHeading}
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              {t.engines.models.map((m) => (
                <span
                  key={m.label}
                  className="inline-flex cursor-default items-center gap-2 border-2 border-ink bg-paper px-4 py-1.5 font-display text-lg tracking-wide text-ink transition-all duration-200 hover:-translate-y-0.5 hover:bg-ink hover:text-paper"
                >
                  <span>{m.label}</span>
                  {m.isNew && (
                    <span className="border border-verm bg-verm/15 px-1.5 py-0.5 font-pixel text-[9px] font-black tracking-widest text-verm">
                      {t.engines.newBadge}
                    </span>
                  )}
                </span>
              ))}
            </div>
          </div>
        </Reveal>

        <Reveal delay={160}>
          <p className="mt-7 flex max-w-3xl items-start gap-3 font-pixel text-[13px] leading-relaxed text-ink/60">
            <IconWarn className="mt-0.5 h-5 w-5 shrink-0 text-verm" />
            <span>
              {t.engines.disclaimerBeforeLink}
              <a href={LINKS.repo} target="_blank" rel="noreferrer" className="link-slash text-verm">
                {t.engines.disclaimerLink}
              </a>
            </span>
          </p>
        </Reveal>
      </div>
    </section>
  );
}
