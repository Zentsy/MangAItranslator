# MangAI Feedback Proxy (Cloudflare Worker)

Micro-proxy gratuito (100k req/dia no Cloudflare Workers Free) que recebe feedbacks anônimos do MangAI Translator (Desktop & Android) e cria Issues organizadas em `Zentsy/MangAItranslator` sem exigir login no GitHub nem expor tokens no app.

## Deploy em 2 passos

1. Crie um **GitHub Fine-Grained Personal Access Token** com acesso **somente** ao repositório `Zentsy/MangAItranslator` e permissão `Issues: Read and write`.
2. Na pasta `workers/feedback-proxy/`:

```powershell
npm install
npx wrangler secret put GITHUB_TOKEN
npx wrangler deploy
```

O endpoint publicado será `https://mangai-feedback.<seu-subdominio>.workers.dev/api/feedback`.
