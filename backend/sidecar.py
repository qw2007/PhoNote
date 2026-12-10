"""PhoNote 的后端进程：把驱动平台的 pho_note 插件当成本地服务跑起来。

桌面端（Electron 主进程）在启动时用随机端口拉起这个进程，退出时杀掉它；
打出来的 exe 已经把 driver_platform 一起装进包里，所以最终用户不需要 Python。

参数：
  --port       监听端口（主进程挑一个空闲端口传进来）
  --host       监听地址：默认 127.0.0.1（只有本机）；0.0.0.0 让同一 Wi-Fi 的手机也能连
  --data-dir   笔记库目录（默认 %APPDATA%\\PhoNote\\notes）
  --ai-*       模型配置，直接映射到平台的 DRIVER_NOTES_LLM* 开关

设计上只做「把已有插件装配起来」这件事：不复制任何业务逻辑，
笔记、批注、版本、同步都仍是插件里那一套（P0–P3 已验收）。
"""

from __future__ import annotations

import argparse
import ipaddress
import os
import re
import sys
from pathlib import Path


def _default_data_dir() -> Path:
    base = os.environ.get("APPDATA") or str(Path.home() / "AppData" / "Roaming")
    return Path(base) / "PhoNote" / "notes"


def build_settings(args: argparse.Namespace):
    # 延迟 import：PyInstaller 在解析参数前就把这些打进了包，但这样写让 --help 更快
    from driver_platform.config import Settings

    return Settings(
        plugins=("pho_note",),
        notes_dir=str(Path(args.data_dir).expanduser()),
        notes_ui=True,
        notes_llm=args.ai_mode,
        notes_llm_base_url=args.ai_base_url,
        notes_llm_api_key=args.ai_api_key or os.environ.get("DRIVER_NOTES_LLM_API_KEY", ""),
        notes_llm_model=args.ai_model,
        # 手机版要能从同一 Wi-Fi 连进来，所以这个内部服务不用登录（只有笔记数据、只在本机/局域网）。
        auth_mode="off",
        log_level="WARNING",
    )


def _loopback(address: str) -> bool:
    try:
        ip = ipaddress.ip_address(address)
    except ValueError:
        return False
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
        return ip.ipv4_mapped.is_loopback
    return ip.is_loopback


def _mobile_route(method: str, path: str) -> bool:
    if method == "POST":
        return path in {"/notes/api/captures", "/notes/api/notes"}
    if method not in {"GET", "HEAD"}:
        return False
    return path in {
        "/health", "/notes/api/m", "/notes/api/m/icon.svg", "/notes/api/m/manifest.webmanifest",
        "/notes/api/tree", "/notes/api/captures",
    } or bool(re.fullmatch(r"/notes/api/(?:notes/[^/]+|captures/[^/]+/image)", path))


def restrict_to_mobile_on_lan(application) -> None:
    from fastapi import Request
    from fastapi.responses import JSONResponse

    @application.middleware("http")
    async def mobile_access(request: Request, call_next):
        peer = request.client.host if request.client else ""
        if not _loopback(peer) and not _mobile_route(request.method, request.url.path):
            return JSONResponse({"error": {"code": "permission_denied", "message": "请从本机桌面使用此功能"}}, status_code=403)
        return await call_next(request)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="phonote-backend", description="PhoNote 本地后端")
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--data-dir", default=str(_default_data_dir()))
    parser.add_argument("--ai-mode", default="off", choices=("off", "openai", "anthropic", "manual"))
    parser.add_argument("--ai-base-url", default="")
    # Legacy explicit CLI argument. The desktop parent supplies the key via the
    # child environment, so the credential is absent from process command lines.
    parser.add_argument("--ai-api-key", default="", help=argparse.SUPPRESS)
    parser.add_argument("--ai-model", default="")
    args = parser.parse_args(argv)

    from driver_platform.main import create_app
    import uvicorn

    data_dir = Path(args.data_dir)
    data_dir.mkdir(parents=True, exist_ok=True)

    application = create_app(build_settings(args))
    if not _loopback(args.host):
        restrict_to_mobile_on_lan(application)
    print(f"phonote-backend ready on {args.host}:{args.port} (data: {data_dir})", flush=True)
    uvicorn.run(
        application,
        host=args.host,
        port=args.port,
        log_level="warning",
        access_log=False,
        proxy_headers=False,
        timeout_graceful_shutdown=5,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
