<div align="center">
  <h1>AIVeo3 Studio v2.0</h1>
  <p><strong>多服务商 AI 视频生成 · 图像编辑 · TVC 商业合成 · 全球电商产品图工作台</strong></p>
  <a href="./Readme.md">English Documentation</a>
  <br><br>
  <img src="./AIveo3_Logo.png" alt="AIVeo3 Logo" width="220">
</div>

## 核心特性

1. **三大服务商 + 9 大变体动态适配**：所有接口地址与模型能力统一维护在 `AIveo3_backend/providers.json`，业务代码零硬编码。
   - **Google AI**：Gemini Developer API (AI Studio) & Google Cloud Vertex AI v1（Veo 3.1 Generate/Fast/Lite、Imagen 4、Gemini 2.5/3 Image）
   - **OpenAI**：官方 API、Azure OpenAI Service、OpenAI 兼容网关 / 第三方聚合（GPT Image 1.5/1/Mini、DALL·E 3、兼容 Videos 接口）
   - **阿里云百炼 (DashScope)**：中国内地（北京）、国际站（新加坡）、2026 专属业务空间 MaaS、OpenAI 兼容模式（通义万相 2.7/2.6 视频与图像、Qwen-Image-Edit/Plus）
2. **统一深色毛玻璃 + 高性能光线追踪质感 UI**：前后台统一采用 Obsidian-Sapphire 毛玻璃设计语言，内置 GPU 合成体积光效与鼠标镜面折射，支持一键切换「光追省电模式」。
3. **7 大专业创作模式 + 模型能力强联动**：
   - 文生视频、图生视频、**视频编辑**（历史视频一键带入续写/首尾帧/重绘）、文生图、**图片编辑**（历史图片一键带入修图/融合）
   - **TVC 广告合成**：锁定专业制片结构化字段（必填产品主体图/名称/卖点/风格/画幅，选填代言人/场景/音色/Slogan），禁止随意裸提示词
   - **全球电商产品图**：内置 Amazon / Shopify / TikTok Shop / Temu / SHEIN / 淘宝天猫 / 小红书 / Shopee / Rakuten / Wildberries 等平台比例规范，并内置欧美/日韩/俄区/中东/东南亚/中国跨文化合规提示词引擎
   - 切换模式时，模型列表严格按能力矩阵动态过滤，绝不展示不支持该能力的模型
4. **多会话上下文记忆 + 10 轮自动总结**：支持多会话管理，未总结轮次达到后台阈值（默认 ≤10 轮）时自动调用独立配置的 OpenAI 兼容模型压缩摘要并注入后续上下文。
5. **WebDAV 大文件自动卸载 + 程序化缩略图 + Shimmer 骨架屏**：上传与生成的媒体自动通过 Pillow/FFmpeg 压缩轻量 WebP 缩略图常驻本地；大文件超过阈值自动上传 WebDAV 释放本地磁盘，前端默认秒开缩略图 + Shimmer，点击原件透明按需拉回。
6. **企业级 Web 管理后台 & 账号鉴权**：
   - 管理员账号在部署时通过环境变量 `ADMIN_USERNAME` / `ADMIN_PASSWORD` 初始化，普通成员由管理员在后台统一创建
   - 完整 LLM/AIGC 调用日志与可观测性指标大盘（客户端 IP、时间、用户、模型、成功率、平均/P95 延迟、TTFT、Token 统计与预估成本）

---

## 快速部署

### 方式一：源码傻瓜式 TUI 交互部署（推荐）

```bash
git clone https://github.com/katfionn/AIveo3.git
cd AIveo3
chmod +x install.sh
./install.sh
```

向导会自动检测 Python / FFmpeg / Docker 环境，引导配置端口与初始管理员账号密码，并支持 Docker Compose 或 Python 虚拟环境一键启动。

### 方式二：Docker Compose 直接启动

```bash
cp .env.example .env
# 修改 .env 中的 ADMIN_USERNAME / ADMIN_PASSWORD / JWT_SECRET
docker compose up -d
```

启动后访问 `http://你的服务器IP:5000` 登录即可（单容器内置前端与后端，无需手动配 Nginx 反向代理）。

### 方式三：1Panel V1 / V2 应用商店部署

仓库已内置符合 1Panel 官方规范的应用包：
- **1Panel V1**：`deploy/1panel/v1/aiveo3`
- **1Panel V2**：`deploy/1panel/v2/aiveo3`（支持 `amd64` / `arm64` 双架构）

将对应版本的 `aiveo3` 文件夹复制到宿主机 `/opt/1panel/resource/apps/local/aiveo3`，在 1Panel 应用商店点击「更新应用列表」即可一键安装。

---

## 本地测试

```bash
pip install -r AIveo3_backend/requirements.txt
pytest -v AIveo3_backend/tests/test_aiveo3.py
```
