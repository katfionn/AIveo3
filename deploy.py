#!/usr/bin/env python3
"""AIVeo3 Studio v2.1 — Interactive Foolproof TUI Deployment Wizard (Rich + ANSI Fallback)."""

import os
import secrets
import shutil
import socket
import subprocess
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent
BACKEND_DIR = ROOT_DIR / "AIveo3_backend"
ENV_FILE = ROOT_DIR / ".env"

try:
    from rich.console import Console
    from rich.panel import Panel
    from rich.prompt import Confirm, Prompt
    from rich.table import Table

    HAS_RICH = True
    console = Console()
except ImportError:
    HAS_RICH = False
    console = None


def print_banner() -> None:
    if HAS_RICH:
        console.print(
            Panel.fit(
                "[bold cyan]AIVeo3 Studio v2.1[/bold cyan]\n"
                "[dim]多服务商 AI 视频与电商视觉平台 · 傻瓜式交互部署向导[/dim]\n"
                "支持 Google / OpenAI / 阿里云百炼 · PWA 毛玻璃工作台 · 静默上下文 · WebDAV · 1Panel",
                border_style="bright_blue",
                padding=(1, 3),
            )
        )
    else:
        print("=" * 64)
        print("  AIVeo3 Studio v2.1 — 傻瓜式交互部署向导")
        print("=" * 64)


def ask_text(prompt: str, default: str = "", password: bool = False) -> str:
    if HAS_RICH:
        return Prompt.ask(prompt, default=default, password=password)
    suffix = f" [{default}]" if default else ""
    val = input(f"{prompt}{suffix}: ").strip()
    return val or default


def ask_confirm(prompt: str, default: bool = True) -> bool:
    if HAS_RICH:
        return Confirm.ask(prompt, default=default)
    hint = "Y/n" if default else "y/N"
    val = input(f"{prompt} ({hint}): ").strip().lower()
    if not val:
        return default
    return val in ("y", "yes", "1")


def check_port_available(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        return s.connect_ex(("127.0.0.1", port)) != 0


def run_env_checks() -> dict:
    checks = {
        "python": f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}",
        "ffmpeg": bool(shutil.which("ffmpeg")),
        "docker": bool(shutil.which("docker")),
        "docker_compose": False,
    }
    if checks["docker"]:
        r = subprocess.run(["docker", "compose", "version"], capture_output=True)
        checks["docker_compose"] = r.returncode == 0

    if HAS_RICH:
        tbl = Table(title="系统环境检测", border_style="blue")
        tbl.add_column("组件", style="bold")
        tbl.add_column("状态")
        tbl.add_column("说明", style="dim")
        tbl.add_row("Python 3", f"[green]✓ {checks['python']}[/green]", "满足要求 (>=3.9)")
        tbl.add_row(
            "FFmpeg",
            "[green]✓ 已安装[/green]" if checks["ffmpeg"] else "[yellow]! 未检测到[/yellow]",
            "用于视频程序化抽帧缩略图（Docker 模式已内置）",
        )
        tbl.add_row(
            "Docker",
            "[green]✓ 可用[/green]" if checks["docker"] else "[dim]- 未安装[/dim]",
            "推荐用于一键容器化部署",
        )
        tbl.add_row(
            "Docker Compose",
            "[green]✓ 可用[/green]" if checks["docker_compose"] else "[dim]- 未安装[/dim]",
            "支持 docker compose up -d 一键编排",
        )
        console.print(tbl)
    else:
        print(f"[环境检测] Python={checks['python']} FFmpeg={checks['ffmpeg']} Docker={checks['docker']}")
    return checks


def ensure_assets() -> None:
    script = BACKEND_DIR / "scripts" / "generate_assets.py"
    if script.exists():
        subprocess.run([sys.executable, str(script)], capture_output=True)


def write_env_file(
    port: int,
    admin_user: str,
    admin_pass: str,
    jwt_secret: str,
    context_memory: bool = True,
    summary_enabled: bool = False,
    summary_base_url: str = "https://api.openai.com/v1",
    summary_api_key: str = "",
    summary_model: str = "gpt-4o-mini",
    summary_max_turns: int = 10,
) -> None:
    content = (
        f"PORT={port}\n"
        f"HOST=0.0.0.0\n"
        f"ADMIN_USERNAME={admin_user}\n"
        f"ADMIN_PASSWORD={admin_pass}\n"
        f"ADMIN_SYNC_PASSWORD=true\n"
        f"JWT_SECRET={jwt_secret}\n"
        f"AIVEO3_DATA_DIR={ROOT_DIR / 'data'}\n"
        f"MAX_UPLOAD_MB=256\n"
        f"GUNICORN_WORKERS=2\n"
        f"CONTEXT_MEMORY_ENABLED={'true' if context_memory else 'false'}\n"
        f"CONTEXT_SUMMARY_ENABLED={'true' if summary_enabled else 'false'}\n"
        f"CONTEXT_SUMMARY_BASE_URL={summary_base_url}\n"
        f"CONTEXT_SUMMARY_API_KEY={summary_api_key}\n"
        f"CONTEXT_SUMMARY_MODEL={summary_model}\n"
        f"CONTEXT_SUMMARY_MAX_TURNS={max(2, min(10, summary_max_turns))}\n"
        f"CONTEXT_SUMMARY_SYSTEM_PROMPT=\n"
    )
    ENV_FILE.write_text(content, encoding="utf-8")
    if HAS_RICH:
        console.print(f"[green]✓ 已生成配置文件:[/green] {ENV_FILE}")
    else:
        print(f"已生成配置文件: {ENV_FILE}")


def deploy_docker(port: int) -> bool:
    cmd = ["docker", "compose", "up", "-d", "--build"]
    if HAS_RICH:
        console.print("[cyan]正在通过 Docker Compose 构建并启动服务...[/cyan]")
    res = subprocess.run(cmd, cwd=str(ROOT_DIR))
    return res.returncode == 0


def deploy_source_venv(port: int) -> bool:
    venv_dir = ROOT_DIR / ".venv"
    if not venv_dir.exists():
        if HAS_RICH:
            console.print("[cyan]正在创建 Python 虚拟环境 (.venv)...[/cyan]")
        r = subprocess.run([sys.executable, "-m", "venv", str(venv_dir)])
        if r.returncode != 0:
            print("创建 venv 失败，将直接使用当前 Python 环境安装依赖。")
            pip_bin = [sys.executable, "-m", "pip"]
            py_bin = sys.executable
        else:
            pip_bin = [str(venv_dir / "bin" / "pip")]
            py_bin = str(venv_dir / "bin" / "python")
    else:
        pip_bin = [str(venv_dir / "bin" / "pip")]
        py_bin = str(venv_dir / "bin" / "python")

    if HAS_RICH:
        console.print("[cyan]正在安装后端依赖...[/cyan]")
    r = subprocess.run(pip_bin + ["install", "-r", str(BACKEND_DIR / "requirements.txt")])
    if r.returncode != 0:
        return False

    ensure_assets()

    start_cmd = [
        py_bin,
        "-m",
        "gunicorn",
        "-w",
        "2",
        "--threads",
        "4",
        "--timeout",
        "300",
        "-b",
        f"0.0.0.0:{port}",
        "app:app",
    ]
    if HAS_RICH:
        console.print(f"[green]✓ 依赖安装完成！[/green] 即将启动服务: {' '.join(start_cmd)}")
    if ask_confirm("是否立即在前台启动 AIVeo3 服务？（按 Ctrl+C 停止）", default=True):
        subprocess.run(start_cmd, cwd=str(BACKEND_DIR))
    return True


def generate_systemd_unit(port: int) -> None:
    venv_gunicorn = ROOT_DIR / ".venv" / "bin" / "gunicorn"
    exec_bin = str(venv_gunicorn) if venv_gunicorn.exists() else "gunicorn"
    unit = f"""[Unit]
Description=AIVeo3 Studio Multi-Provider AI Platform
After=network.target

[Service]
Type=simple
WorkingDirectory={BACKEND_DIR}
EnvironmentFile={ENV_FILE}
ExecStart={exec_bin} -w 2 --threads 4 --timeout 300 -b 0.0.0.0:{port} app:app
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
"""
    out = ROOT_DIR / "system service" / "aiveo3-generated.service"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(unit, encoding="utf-8")
    if HAS_RICH:
        console.print(f"[green]✓ 已生成 systemd 服务文件:[/green] {out}")
        console.print("[dim]安装命令: sudo cp 'system service/aiveo3-generated.service' /etc/systemd/system/aiveo3.service && sudo systemctl enable --now aiveo3[/dim]")
    else:
        print(f"已生成 systemd 服务文件: {out}")


def main() -> int:
    if "--check" in sys.argv:
        run_env_checks()
        return 0

    print_banner()
    checks = run_env_checks()

    port_str = ask_text("服务监听端口", default="5000")
    port = int(port_str) if port_str.isdigit() else 5000
    if not check_port_available(port):
        if HAS_RICH:
            console.print(f"[yellow]警告: 端口 {port} 当前可能已被占用。[/yellow]")

    admin_user = ask_text("管理员账号 (ADMIN_USERNAME)", default="admin")
    default_pass = f"AIVeo3@{secrets.token_hex(4)}"
    admin_pass = ask_text("管理员密码 (ADMIN_PASSWORD)", default=default_pass)
    jwt_secret = secrets.token_hex(32)

    context_memory = ask_confirm("是否启用后台静默会话上下文记忆？(不在界面显示)", default=True)
    summary_enabled = False
    summary_base_url = "https://api.openai.com/v1"
    summary_api_key = ""
    summary_model = "gpt-4o-mini"
    summary_max_turns = 10
    if context_memory and ask_confirm("是否配置后台静默自动总结模型？(OpenAI 兼容 API)", default=False):
        summary_enabled = True
        summary_base_url = ask_text("总结模型 API Base URL", default=summary_base_url)
        summary_api_key = ask_text("总结模型 API Key", default="", password=True)
        summary_model = ask_text("总结模型名称", default=summary_model)
        max_turns_str = ask_text("自动总结轮数阈值 (2-10)", default="10")
        summary_max_turns = int(max_turns_str) if max_turns_str.isdigit() else 10

    write_env_file(
        port,
        admin_user,
        admin_pass,
        jwt_secret,
        context_memory=context_memory,
        summary_enabled=summary_enabled,
        summary_base_url=summary_base_url,
        summary_api_key=summary_api_key,
        summary_model=summary_model,
        summary_max_turns=summary_max_turns,
    )

    default_mode = "1" if checks["docker_compose"] else "2"
    if HAS_RICH:
        console.print("\n[bold]请选择部署方式：[/bold]")
        console.print("  [1] Docker Compose 一键容器化部署（推荐，内置 FFmpeg）")
        console.print("  [2] 源码 Python 虚拟环境 + Gunicorn 直接部署")
        console.print("  [3] 仅生成 .env 与 systemd 服务文件")
    mode = ask_text("输入序号 (1/2/3)", default=default_mode)

    ok = True
    if mode == "1":
        ok = deploy_docker(port)
    elif mode == "2":
        ok = deploy_source_venv(port)
    else:
        ensure_assets()
        generate_systemd_unit(port)

    if ok and HAS_RICH:
        console.print(
            Panel.fit(
                f"[bold green]部署配置已完成！[/bold green]\n\n"
                f"访问地址: [bold cyan]http://127.0.0.1:{port}[/bold cyan]\n"
                f"管理员账号: [bold]{admin_user}[/bold]\n"
                f"管理员密码: [bold]{admin_pass}[/bold]\n"
                f"提示: 登录后点击右上角头像进入「管理后台」，即可动态添加 Google / OpenAI / 阿里云百炼账号。",
                border_style="green",
            )
        )
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
