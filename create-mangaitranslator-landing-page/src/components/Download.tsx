import { APP_LOGO } from "../assets/logoBase64";
import { LINKS, useDownloadInfo } from "../data";
import { Reveal } from "../fx";
import {
  IconGithub,
  IconKofi,
  IconWarn,
  IconWindows,
} from "../icons";

export function Download() {
  const { downloadUrl, androidDownloadUrl, version } = useDownloadInfo();
  const specs = [
    { k: "versão", v: `${version} · beta público` },
    { k: "plataformas", v: "Windows x64 (.exe) & Android (.apk)" },
    { k: "stack", v: "Tauri v2 · Rust · React" },
    { k: "licença", v: "MIT — open source" },
    { k: "atualização", v: "automática no Windows e Android" },
    { k: "segurança", v: "chaves criptografadas no aparelho" },
  ];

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
                  /// download
                </p>
                <h2 className="mt-4 font-display text-6xl uppercase leading-[0.92] md:text-7xl">
                  Pronto pra
                  <br />
                  <span className="text-verm">traduzir?</span>
                </h2>
                <p className="mt-6 max-w-md leading-relaxed text-paper/75">
                  Baixe o instalador, conecte seu motor favorito e comece o capítulo de hoje. Beta
                  público — sua issue de hoje é o roadmap de amanhã.
                </p>

                <div className="mt-9 flex flex-col gap-4 sm:flex-row sm:items-center sm:flex-wrap">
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
                      releases
                    </a>
                    <a
                      href={LINKS.kofi}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-2 border-[3px] border-paper bg-kofi px-4 py-3 font-pixel text-sm text-paper transition-all duration-200 hover:-translate-y-0.5"
                    >
                      <IconKofi className="h-4 w-4" />
                      ko-fi
                    </a>
                  </div>
                </div>
                <p className="mt-4 font-pixel text-xs text-paper/50">
                  {version} · instalador .exe & APK arm64 · sem conta, sem telemetria escondida
                </p>
              </div>

              <div className="lg:pl-8">
                <p className="font-pixel text-sm uppercase tracking-[0.2em] text-paper/50">
                  ficha técnica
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
                  Windows · Aviso do SmartScreen?
                </p>
                <p className="mt-3 text-[15px] leading-relaxed text-ink/75">
                  Como o MangAI é um app independente e gratuito, o Windows pode mostrar um aviso de
                  “aplicativo não reconhecido” ao abrir o instalador. É normal: basta clicar em{" "}
                  <strong className="text-ink">Mais informações</strong> e depois em{" "}
                  <strong className="text-ink">Executar assim mesmo</strong>.
                </p>
              </div>
            </div>

            <div className="hazard border-[3px] border-ink bg-parch pt-8">
              <div className="p-6 sm:p-7">
                <p className="flex items-center gap-3 font-display text-2xl uppercase tracking-wide text-ink">
                  <IconWarn className="h-7 w-7 shrink-0 text-verm" />
                  Android · Aviso do Play Protect?
                </p>
                <p className="mt-3 text-[15px] leading-relaxed text-ink/75">
                  Como o app é instalado por fora da Play Store, o celular pode pedir permissão e o
                  Google Play Protect pode sugerir verificar o arquivo. Toque em{" "}
                  <strong className="text-ink">Verificar app</strong> — em poucos segundos ele
                  confirma que está seguro e libera a instalação.
                </p>
              </div>
            </div>
          </div>
        </Reveal>

        <Reveal delay={200}>
          <p className="mt-10 text-center font-pixel text-sm text-ink/55">
            ※ use apenas em materiais próprios, licenciados ou com permissão de localização ※
          </p>
        </Reveal>
      </div>
    </section>
  );
}

export function Footer() {
  const { version } = useDownloadInfo();
  return (
    <footer className="border-t-[6px] border-verm bg-ink pb-8 pt-16 text-paper">
      <div className="mx-auto max-w-7xl px-5">
        <div className="grid gap-12 md:grid-cols-[1.5fr_1fr_1fr]">
          <div>
            <a href="#topo" className="group flex items-center gap-3">
              <span className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-[0.55rem] border-2 border-paper/90 bg-ink shadow-[2px_2px_0_var(--color-verm)] transition-transform duration-300 group-hover:-rotate-12 group-hover:scale-105">
                <img
                  src={APP_LOGO}
                  alt="MangAI Logo"
                  className="h-full w-full object-cover select-none"
                  draggable={false}
                />
              </span>
              <span className="font-display text-2xl tracking-wide">
                MANGAI<span className="text-verm">.</span>
              </span>
            </a>
            <p className="mt-5 max-w-sm leading-relaxed text-paper/65">
              A IA traduz <strong className="text-paper">com</strong> você, não{" "}
              <strong className="text-paper">por</strong> você. Modelos erram — revise sempre antes
              de publicar.
            </p>
            <p className="mt-5 flex items-center gap-3 font-brush text-xl text-verm">
              漫画は愛 <span className="font-pixel text-xs text-paper/40">· feito com nanquim & pena G</span>
            </p>
          </div>

          <div>
            <p className="font-pixel text-xs uppercase tracking-[0.25em] text-paper/40">projeto</p>
            <ul className="mt-4 space-y-3 font-pixel text-sm">
              {[
                { href: LINKS.repo, label: "GitHub ↗" },
                { href: LINKS.latest, label: `Release ${version} ↗` },
                { href: LINKS.license, label: "Licença MIT ↗" },
                { href: LINKS.issues, label: "Reportar bug ↗" },
                { href: "#roadmap", label: "Roadmap" },
              ].map((l) => (
                <li key={l.label}>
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
              comunidade
            </p>
            <ul className="mt-4 space-y-3 font-pixel text-sm">
              <li>
                <a
                  href={LINKS.kofi}
                  target="_blank"
                  rel="noreferrer"
                  className="link-slash inline-flex items-center gap-2 text-paper/75 transition-colors hover:text-kofi"
                >
                  <IconKofi className="h-4 w-4" /> Apoiar no Ko-fi ↗
                </a>
              </li>
              <li>
                <a
                  href={LINKS.issues}
                  target="_blank"
                  rel="noreferrer"
                  className="link-slash text-paper/75 transition-colors hover:text-paper"
                >
                  Sugerir recurso ↗
                </a>
              </li>
              <li>
                <a
                  href={LINKS.repo}
                  target="_blank"
                  rel="noreferrer"
                  className="link-slash text-paper/75 transition-colors hover:text-paper"
                >
                  Dar uma ★ no repo ↗
                </a>
              </li>
            </ul>
            <p className="mt-6 border-2 border-paper/20 px-3 py-2 font-pixel text-[11px] leading-relaxed text-paper/45">
              status: beta funcional no Windows e Android — foco em polir a leitura, tradução em
              lote e ouvir quem usa no dia a dia.
            </p>
          </div>
        </div>

        <div className="mt-12 flex flex-wrap items-center justify-between gap-4 border-t-2 border-paper/15 pt-6 font-pixel text-xs text-paper/45">
          <p>© 2026 Zentsy — open source sob licença MIT</p>
          <p>
            {version} · beta · <span className="font-brush text-sm text-verm">翻訳は愛だ</span>
          </p>
        </div>
      </div>
    </footer>
  );
}
