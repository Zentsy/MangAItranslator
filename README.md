# MangAI Translator

![MangAI Translator Banner](screenshots/banner_nanquim.png)

App desktop (Windows) e mobile (Android) para localização assistida de mangá e quadrinhos. Conheça a demonstração visual e recursos no [Website Oficial](https://zentsy.github.io/MangAItranslator/).

<p>
  <a href="https://zentsy.github.io/MangAItranslator/">
    <img alt="Website Oficial" src="https://img.shields.io/badge/Website-Oficial-E8382B?style=for-the-badge&logo=googlechrome&logoColor=white">
  </a>
  <a href="https://github.com/Zentsy/MangAItranslator/releases/latest">
    <img alt="Baixar para Windows x64" src="https://img.shields.io/badge/Baixar-Windows%20x64-00A884?style=for-the-badge&logo=windows&logoColor=white">
  </a>
  <a href="https://github.com/Zentsy/MangAItranslator/releases/latest">
    <img alt="Baixar para Android arm64" src="https://img.shields.io/badge/Android-arm64--v8a-3DDC84?style=for-the-badge&logo=android&logoColor=white">
  </a>
  <a href="https://github.com/Zentsy/MangAItranslator/releases/tag/v0.5.0">
    <img alt="Release atual v0.5.0" src="https://img.shields.io/badge/Release-v0.5.0-2F3342?style=for-the-badge">
  </a>
  <a href="https://ko-fi.com/zentsy">
    <img alt="Apoiar no Ko-fi" src="https://img.shields.io/badge/Apoiar-Ko--fi-FF5E5B?style=for-the-badge&logo=kofi&logoColor=white">
  </a>
  <a href="LICENSE">
    <img alt="Licença MIT" src="https://img.shields.io/badge/Licen%C3%A7a-MIT-0078D6?style=for-the-badge">
  </a>
</p>

O MangAI Translator ajuda você a importar um capítulo, gerar um rascunho com IA, revisar bloco por bloco e exportar o texto final sem perder o contexto da página.

> A IA traduz **com** você, não **por** você. Modelos podem errar, transcrever em vez de traduzir ou interpretar balões fora de ordem. Revise sempre antes de publicar qualquer tradução.

## 🌐 Website & Download

- **Site Oficial**: [zentsy.github.io/MangAItranslator](https://zentsy.github.io/MangAItranslator/) — Apresentação visual detalhada, fluxo de trabalho, galeria e download rápido.
- **Baixar a versão mais recente**: [GitHub Releases (Windows x64 & Android arm64)](https://github.com/Zentsy/MangAItranslator/releases/latest)
- **Release atual**: [v0.5.0](https://github.com/Zentsy/MangAItranslator/releases/tag/v0.5.0)

Se o projeto te ajudar e você quiser apoiar o desenvolvimento contínuo, você pode contribuir no [Ko-fi](https://ko-fi.com/zentsy).

## Aviso para Windows SmartScreen

Como o app ainda é novo e não tem code signing de distribuição no Windows, o SmartScreen pode mostrar um aviso de "aplicativo não reconhecido" na instalação.

Isso não significa que o app tenha sido detectado como malware. Hoje o que acontece é:

- o instalador ainda não tem reputação consolidada no ecossistema da Microsoft
- o app usa assinatura do updater para validar atualizações, mas isso é diferente de code signing do Windows
- a meta é reduzir esse atrito nas próximas versões com code signing de distribuição

Se você baixou o app deste repositório oficial e quiser testar mesmo assim, revise o aviso do Windows com calma antes de continuar.

## O que o app faz

- **Design System Nanquim & Washi**: interface rica e densa inspirada na arte tradicional de mangá com suporte a Dark Nanquim e Paper Light artesanal.
- **Perfis de Tradução & Presets de Idioma**: configurações direcionadas para Mangá (JP), Manhwa (KR), Manhua (CN) e Comics ocidentais, com ajuste de persona e tom de voz.
- **Preset Especializado Japonês Raw $\rightarrow$ PT-BR**: prompt avançado para contornar kanjis homófonos, leitura vertical (*tategaki*) e sutilezas de furiganas.
- **Segunda Passada de Naturalidade (PT-BR)**: polimento inteligente de fluidez em diálogos preservando contexto dramático e pontuação de quadrinhos.
- **Iconografia Autoral Vetorial**: substituição integral de ícones genéricos por ilustrações SVG puras de Pena G, tinteiros e balões de mangá (adeus AI slop).
- **Modo ULTRA de Tradução em Lote (100+ Páginas & Webtoons)**: fila assíncrona com seleção de escopo (*Não traduzidas*, *Todas*, *Intervalo* ou *Próximas N*), modos *Seguro / Rápido / ULTRA*, controle adaptativo de rate limit (429), fatiamento automático de tiras Webtoon longas, pausa/retomada e reprocessamento isolado de falhas.
- **Glossário Local por Projeto**: termos, nomes próprios e golpes persistidos em banco SQLite local (modo WAL) e injetados diretamente nos prompts.
- **Memória de Curto Prazo**: contexto transmitido entre páginas consecutivas para manter consistência narrativa e de pronomes.
- **Atalhos Rápidos de Produtividade**: tecla `M` para mesclar balões adjacentes, `S` para trocar ordem de leitura e navegação por teclado.
- **Cofre Seguro de Chaves (Keyring + AES-256)**: isolamento de chaves de API e sessões OAuth com proteção criptográfica nativa do sistema operacional.
- **Multi-Provedores de IA**: suporte nativo a Google Gemini, **ChatGPT (Plano via OAuth · Beta)**, OpenRouter (Auto-Free inteligente), Groq Cloud e modelos locais via LM Studio e Ollama.
- **App Android Oficial & Pacotes `.cbz`/`.zip`/`.mangai`**: importe múltiplas imagens, capítulos compactados em `.cbz`/`.zip` ou projetos completos `.mangai` (imagens + traduções + glossário) tanto no Windows quanto no Android, com interface mobile dedicada (tema escuro Kissa Noturno e tema claro) e atualização in-app.
- **Exportação Estruturada**: saída editorial limpa em formatos `.txt`, `.docx` e pacote de projeto `.mangai`.
- **Auto-Updater Embutido (Windows & Android)**: checagem, download com progresso e atualização pelo próprio app no Windows e no Android.

## Motores de IA

### Recomendado

- `Gemini`: melhor experiência geral para qualidade, OCR e consistência (Gemini 4 Hydrogen, Gemini 4 Argon e Gemini 3.8 Flash nativos).
- `ChatGPT (Plano · Beta)`: conecte sua assinatura ChatGPT Plus, Pro, Go ou Business via *Sign in with ChatGPT* (OAuth 2.0 + PKCE) sem precisar criar API Key separada.
- `Groq`: modo turbo para páginas leves com velocidade quase instantânea no hardware LPU.
- `OpenRouter Auto grátis`: seleciona automaticamente modelos vision gratuitos com rotação de chaves e fallback seguro.

### Local

- `LM Studio`: melhor opção local hoje. Suporta aceleração por GPU e modelos vision modernos como Qwen 3 VL.
- `Ollama`: opção local simples e experimental para quem já usa o ecossistema Ollama.

### Importante sobre modelos grátis

No OpenRouter, a qualidade depende do modelo gratuito disponível no momento. O app tenta corrigir respostas duplicadas, vazias ou mal formatadas, filtra automaticamente blocos internos de raciocínio (`<think>`) e tem fallback inteligente, mas alguns modelos pequenos podem apenas transcrever o texto em vez de traduzir.

## 📱 Novidades da Versão 0.5.0

- **App Android Oficial (`arm64-v8a`)**: suporte nativo ao Android com interface mobile dedicada pensada para uso com uma mão — barra de navegação inferior, Editor em tela cheia com *Bottom Sheet* deslizável para os blocos, botões táteis para **Mesclar**, **Inverter** e **Modo ULTRA**, tema principal escuro (*Kissa Noturno*) e tema claro.
- **Importação de `.CBZ` / `.ZIP` & Pacote Autocontido `.mangai`**: descompactação nativa em Rust para capítulos `.cbz`/`.zip` com ordenação natural de páginas e proteção contra Zip-Slip, além do formato `.mangai` (ZIP autocontido com imagens, `manifest.json`, blocos traduzidos e glossário) para levar projetos entre PC e celular em um único arquivo.
- **Auto-Updater In-App no Android**: verificação de novas versões, download do APK com barra de progresso dentro do app e instalação direta via `FileProvider` e instalador nativo do Android.
- **Cofre Criptografado AES-256-GCM no Android & Motores de Nuvem**: armazenamento local criptografado no sandbox do app para chaves de API e sessões OAuth do ChatGPT, mantendo visíveis apenas os provedores em nuvem no Android (`Gemini`, `ChatGPT OAuth`, `Groq` e `OpenRouter`).

## ⚡ Novidades da Versão 0.4.5

- **Modo ULTRA de Tradução em Lote (100+ Páginas & Webtoons)**: substitui o antigo lote fixo de 5 páginas por uma engine completa com pré-voo editorial, escolha de escopo (*Não traduzidas*, *Todas*, *Intervalo De–Até* ou *Próximas N*), perfis *Seguro (1×)* / *Rápido* / *ULTRA (até 5×)*, controle adaptativo AIMD com cooldown coordenado para erros `429`, **Pausar / Retomar / Cancelar** sem perder páginas já salvas e **Reprocessar Falhas**.
- **Auto-Fatiamento de Webtoons Longos & Leitura Lazy**: tiras verticais extensas (`> 3200px`) são divididas automaticamente em fatias com sobreposição para evitar estouro de canvas e preservar a nitidez de OCR, mantendo consumo de memória estável em volumes de 100+ páginas.
- **Entrar com ChatGPT — Sign in with ChatGPT (OAuth 2.0 + PKCE · Beta)**: assinantes ChatGPT Plus, Pro, Go e Business podem conectar sua própria conta diretamente no app (com cofre criptografado AES-256-GCM + Keyring, seletor dinâmico de modelos, suporte a múltiplas contas e link direto para gerenciar uso).
- **Pool SQLite em Modo WAL & Performance de Projetos Grandes**: transações concorrentes com `BEGIN IMMEDIATE` + `busy_timeout` eliminam travamentos durante lotes paralelos, e o carregamento de capítulos extensos foi otimizado para apenas 2 consultas ao banco.
- **Blindagem Contínua de Segurança & CI de Testes**: atualizações preventivas zerando vulnerabilidades recentes em dependências (`cross-spawn`, `minimatch`, `i18next` e `cookie`) + esteira automatizada de testes executada antes de cada publicação.

## 🛠️ Novidades da Versão 0.4.2

Esta atualização de manutenção reúne correções críticas de estabilidade, segurança e experiência de uso:

- **Ajuste de Zoom na Prancheta do Editor**: correção no cálculo responsivo do visualizador (`ResizeObserver` + limites explícitos por altura/largura) para que páginas verticais e páginas duplas apareçam inteiras em `100%` (e no botão *Ajustar à Tela*), preservando o alinhamento das caixas de balões (`bbox`) e mantendo largura legível em tiras webtoon longas.
- **Proteção Anti-Transcrição em Inglês (Gemini & Prompts)**: integração com `systemInstruction` nativo no Gemini, preservação do `TranslationProfile` nas retentativas, prompts diretos para traduzir até mesmo falas ou notas (`T/N:`) em inglês para o idioma-alvo e reparo automático pós-OCR caso modelos leves (como o `Gemini 3.5 Flash-Lite`) devolvam blocos sem traduzir.
- **Correções de Segurança (38 Alertas do Dependabot Zerados)**: atualização das dependências Rust/Tauri (`tauri` 2.12.7, `tauri-plugin-updater` 2.14.1, `zip` 9.7.3, `rustls` 0.23.46, `quinn-proto` 0.11.19, `serde_with` 3.24.0, `tar` 0.4.46) e dos pacotes npm do app principal e da landing page (`npm audit` com 0 vulnerabilidades), mantendo paridade completa entre Rust e `@tauri-apps/*`.
- **Atalho Sem CMD para Desenvolvimento (`Abrir-MangAI.vbs`)**: adicionado launcher na raiz do projeto para iniciar o modo DEV no Windows sem janela preta de terminal e sem rodar `npm install` a cada abertura.

## ✒️ Novidades da Versão 0.4.1

- **Suporte Oficial ao Gemini 4 Hydrogen & Geração 2026**: inclusão do `gemini-4-hydrogen` (workhorse recomendado de 1M tokens), `gemini-4-argon`, `claude-fable-5.2`, `claude-sonnet-5.5`, `gpt-6-astra` e `qwen4-max`.
- **Identificador Visual '★ NEW'**: insígnia nos seletores de modelo para identificar facilmente as opções de IA mais recentes e de melhor custo-benefício.
- **System Prompts Técnicos em Inglês**: prompts de sistema reescritos inteiramente em inglês para máxima precisão de OCR, respeito rigoroso ao schema JSON e tradução refinada direta em PT-BR.

## 📜 Novidades da Versão 0.4.0

- **Nova Identidade Visual "Paper Light"**: modo claro reconstruído do zero com papéis Washi cru, contrastes em nanquim e selos Hanko (認, 済, 動, 筆).
- **Segunda Passada de Naturalidade**: revisão opcional pós-tradução para refinar a fluidez dos diálogos em português brasileiro sem perder o contexto dramático.
- **Preset Especializado Japonês Raw $\rightarrow$ PT-BR**: engenharia de prompt para desambiguação de kanjis homófonos, furigana e leitura tategaki.
- **Iconografia Autoral & Adeus AI Slop**: novo conjunto de ícones vetoriais em SVG puro (Penas G, tinteiros, balões de fala, grito e pensamento) e nova Logo Oficial em SVG puro com redução de ~1.8MB no instalador.
- **Otimização do OpenRouter Auto-Free**: teto estendido de tokens (4096) e supressão de tokens de raciocínio para evitar estouro de limite nos modelos gratuitos.

<details>
<summary><b>Histórico de Versões Anteriores (v0.3.x e anteriores)</b></summary>

### v0.3.5
- Injeção do changelog real na tela de atualização (UpdateModal) com suporte a Markdown.
- Geração automatizada de notas de lançamento na esteira de CI do GitHub Actions.

### v0.3.1
- Correção de erro na exportação Word (.docx) em ambientes WebView2 via ArrayBuffer binário nativo.

### v0.3.0
- Nova identidade visual artesanal inspirada em Nanquim & Pena G.
- Fila de tradução em lote sequencial com monitor de progresso em tempo real.
- Glossário persistente por projeto com SQLite local.
- Memória de curto prazo entre páginas consecutivas.
- Atalhos de alta velocidade no editor (`M` e `S`).
- Cofre seguro de credenciais com isolamento no keyring do SO.

### v0.2.0
- Multi-provedores: OpenRouter, LM Studio local, Groq e Google Gemini.
- Tipagem semântica de balões: [RET], {FORA}, (PEN) e //DBL//.
</details>

## Capturas de tela

### Destaque

O editor é o coração do app, agora com monitor de tradução em lote em tempo real, integração direta de glossário, perfis de tradução e atalhos rápidos de revisão (`M`, `S`).

![Editor com revisão de blocos e monitor de lote](screenshots/editor.png)

### Fluxo de Trabalho & Produtividade

| Modo ULTRA (100+ Páginas & Webtoons) | Glossário por Projeto |
| --- | --- |
| ![Modo ULTRA de tradução em lote](screenshots/batch.png) | ![Modal de glossário persistente](screenshots/glossario.png) |
| Enfileire 100+ páginas com controle adaptativo AIMD, auto-fatiamento de Webtoons e pausa/retomada. | Defina termos, nomes e golpes persistidos em SQLite injetados nos prompts. |

| Dashboard e Projetos | Exportação Editorial |
| --- | --- |
| ![Dashboard com projetos recentes](screenshots/home.png) | ![Modal de exportação](screenshots/exportar.png) |
| Importe capítulos, acompanhe projetos recentes e volte rápido para o que estava traduzindo. | Exporte o capítulo final em `.txt` ou `.docx` sem sair do fluxo. |

### Configurações e tema

| Modelos e Motores | Tema Paper Light |
| --- | --- |
| ![Seleção de modelos e motores](screenshots/configs.png) | ![Dashboard no tema claro](screenshots/tema%20branco%20-%20home.png) |
| Gemini 4 Argon, Gemini 3.8 Flash, Claude Fable 5.2, GPT-6 Astra, Groq LPU e modelos locais. | Interface editorial inspirada em papel Washi cru e Nanquim tradicional. |

## Fluxo rápido

1. Escolha o motor de IA e o perfil de tradução desejado.
2. Importe um capítulo ou conjunto de páginas.
3. Gere o `AI Draft` (individual ou em lote).
4. Revise os blocos no editor com atalhos (`M`, `S`).
5. (Opcional) Aplique a `Segunda Passada` para polimento de linguagem natural.
6. Exporte em `.txt` ou `.docx`.

## Roadmap

### Próximo Ciclo: Fase v0.5.0 (App Android Oficial & Typesetting Assistido)

- **App Android Oficial**: versão mobile completa do MangAI Translator para traduzir e revisar capítulos direto no celular, com importação multi-imagem, navegação otimizada para toque e sincronia total com os recursos do desktop.
- **Typesetter Helper Visual**: renderização prévia do texto traduzido diretamente dentro dos balões na imagem com tipografias clássicas de mangá embutidas.
- **Dicionário de Onomatopeias (SFX)**: catálogo interativo integrado de efeitos sonoros japoneses (擬音語・擬態語) com sugestões de adaptação para quadrinhos.
- **Pacote de Projeto `.mangai`**: exportação e importação empacotada de projetos completos (imagens, cache, SQLite e histórico) para troca rápida entre equipes de scanlation.
- **Detecção Local de Coordenadas de Balões (WASM)**: pré-detecção de bounding boxes de balões no cliente via WebAssembly para seleção e ordenação visual imediata.

### Futuro (v1.0.0)

- **Code signing no Windows**: certificado de assinatura de distribuição para eliminar os avisos do Windows SmartScreen.
- **Extensões de fonte (estilo Mihon)**: leitura de mangás direto da fonte via extensões independentes.
- **Distribuição multiplataforma oficial**: instaladores nativos para Linux (`.deb` / `AppImage`) e macOS (`.dmg`).
- **Tradução 100% offline embarcada**: runtime e modelos locais integrados sem depender de servidores externos.

### Em pesquisa (Backlog contínuo)

- Limpeza inteligente de balões e *redraw* automático assistido.
- Importação e exportação de glossários em CSV/JSON para reutilização entre capítulos.
- Personalização tipográfica e refinamentos de contraste no editor.

## Desenvolvimento

### Requisitos

- `Node.js` (LTS)
- `Rust` (Stable)
- Dependências de compilação do Tauri instaladas no sistema

### Rodando em desenvolvimento

**Atalho rápido no Windows (sem abrir CMD):**

Dê dois cliques no arquivo [`Abrir-MangAI.vbs`](Abrir-MangAI.vbs) na raiz do repositório (ou execute `wscript Abrir-MangAI.vbs`). Ele inicia o ambiente `tauri dev` com o console oculto, pula reinstalações repetidas quando `node_modules` já existe (rodando `npm ci` automaticamente apenas se faltar) e aproveita o cache incremental do Cargo.

> **Dica:** o servidor de desenvolvimento usa a porta fixa `1420`; se já houver uma instância aberta, feche-a antes de abrir novamente pelo atalho.

**Via terminal (manual):**

```bash
npm install
npm run tauri -- dev
```

### Lint

```bash
npm run lint
```

### Build do App Desktop

```bash
npm run build
cd src-tauri
cargo check
```

### Landing Page Oficial (site/)

A landing page pública do projeto é construída com React 19, Vite e Tailwind CSS v4 na pasta `site/create-mangaitranslator-landing-page`:

```bash
cd site/create-mangaitranslator-landing-page
npm install
npm run dev
```

O deploy para produção gera um bundle standalone unificado (`site/index.html`) publicado no GitHub Pages via branch `gh-pages`.

## Status do projeto

O app está funcional e pronto para uso real no Windows. Com a chegada da **v0.4.5**, o MangAI Translator entrega o **Modo ULTRA de tradução em lote (100+ páginas & Webtoons)**, integração oficial **Sign in with ChatGPT (OAuth · Beta)**, banco SQLite WAL de alta concorrência e zero alertas conhecidos de segurança.

## Uso responsável

Use o app apenas em materiais próprios, licenciados ou para os quais você tenha permissão de localização ou tradução.

## Licença

Este projeto está licenciado sob a licença MIT. Veja [LICENSE](LICENSE).
