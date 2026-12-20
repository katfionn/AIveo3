<div align="center">
  <h1>AIVeo3 Studio v2.0</h1>
  <p><strong>Multi-Provider AI Video, Image Editing, TVC Commercial & Global E-Commerce Studio</strong></p>
  <a href="./Readme_chs.md">中文文档</a>
  <br><br>
  <img src="./AIveo3_Logo.png" alt="AIVeo3 Logo" width="220">
</div>

## Highlights

- **Dynamic Multi-Provider & Multi-Variant Engine (`providers.json`)**: Zero hardcoded endpoints in business logic. Supports **Google** (Gemini Developer API & Vertex AI v1), **OpenAI** (Official, Azure OpenAI, OpenAI-Compatible relays), and **Aliyun Bailian / DashScope** (China Mainland, International Singapore, 2026 Workspace MaaS, OpenAI-Compatible mode).
- **Unified Obsidian-Sapphire Glassmorphism + GPU Ray-Traced Ambient Lighting**: Consistent frosted glass UI across Studio and Admin Console with a built-in Eco Performance toggle.
- **7 Creation Modes with Strict Capability-Based Model Filtering**: Text-to-Video, Image-to-Video, Video Edit, Text-to-Image, Image Edit, Structured TVC Commercial Studio, and Global E-Commerce Product Studio (with platform presets & cross-cultural compliance guardrails).
- **Multi-Session Context & <=10-Turn Auto-Summarization**: Independent OpenAI-compatible summarizer configuration in Admin Console.
- **WebDAV Large-File Offload + Programmatic WebP Thumbnails + Shimmer Skeletons**: Keep lightweight thumbnails locally while offloading large originals to WebDAV with transparent on-demand streaming pull-back.
- **Role-Based Auth, Web Admin Console & LLM Observability**: Env-initialized admin (`ADMIN_USERNAME` / `ADMIN_PASSWORD`), user management, and full call logs & metrics (Client IP, latency P50/P95, TTFT, tokens, cost).
- **One-Click Deployment**: Interactive Rich TUI installer (`./install.sh`), Docker Compose, **1Panel V1 & V2** App Store packages, and GitHub Actions CI/CD pushing multi-arch images to GHCR.

## Quick Start

```bash
git clone https://github.com/katfionn/AIveo3.git
cd AIveo3
./install.sh
```

Or with Docker Compose:

```bash
cp .env.example .env
docker compose up -d
```

Open `http://127.0.0.1:5000` and sign in with the admin credentials configured in `.env`.
