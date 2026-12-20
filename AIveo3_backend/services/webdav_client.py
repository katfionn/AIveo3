"""Lightweight WebDAV client for offloading large media files and fetching them on demand."""

import posixpath
from typing import Any, Dict, Tuple
from urllib.parse import quote, urljoin

import requests
from requests.auth import HTTPBasicAuth


class WebDAVClient:
    def __init__(self, base_url: str, username: str = "", password: str = "", timeout: int = 120):
        self.base_url = base_url.rstrip("/") + "/"
        self.auth = HTTPBasicAuth(username, password) if username else None
        self.timeout = timeout

    def _full_url(self, remote_path: str) -> str:
        clean = remote_path.lstrip("/")
        encoded = "/".join(quote(seg, safe="") for seg in clean.split("/") if seg)
        return urljoin(self.base_url, encoded)

    def test_connection(self, remote_dir: str = "/") -> Dict[str, Any]:
        url = self._full_url(remote_dir or "/")
        try:
            resp = requests.request(
                "PROPFIND",
                url,
                auth=self.auth,
                headers={"Depth": "0"},
                timeout=15,
            )
            if resp.status_code in (200, 204, 207):
                return {"ok": True, "http_status": resp.status_code, "message": "WebDAV 连接测试成功"}
            if resp.status_code == 404 and remote_dir and remote_dir != "/":
                mk_ok, mk_code = self.ensure_dir(remote_dir)
                if mk_ok:
                    return {"ok": True, "http_status": mk_code, "message": "WebDAV 连接成功并已自动创建远端目录"}
            return {
                "ok": False,
                "http_status": resp.status_code,
                "message": f"WebDAV 返回异常状态码 HTTP {resp.status_code}",
            }
        except Exception as exc:
            return {"ok": False, "http_status": 0, "message": f"WebDAV 连接失败: {exc}"}

    def ensure_dir(self, remote_dir: str) -> Tuple[bool, int]:
        parts = [p for p in remote_dir.strip("/").split("/") if p]
        current = ""
        last_code = 200
        for p in parts:
            current = f"{current}/{p}"
            url = self._full_url(current) + "/"
            resp = requests.request("MKCOL", url, auth=self.auth, timeout=20)
            last_code = resp.status_code
            if resp.status_code not in (200, 201, 204, 405):
                return False, resp.status_code
        return True, last_code

    def upload_file(self, local_path: str, remote_path: str, mime_type: str = "application/octet-stream") -> bool:
        parent = posixpath.dirname(remote_path)
        if parent and parent != "/":
            self.ensure_dir(parent)
        url = self._full_url(remote_path)
        with open(local_path, "rb") as f:
            resp = requests.put(
                url,
                data=f,
                auth=self.auth,
                headers={"Content-Type": mime_type},
                timeout=self.timeout,
            )
        if resp.status_code not in (200, 201, 204):
            raise RuntimeError(f"WebDAV 上传失败 (HTTP {resp.status_code}): {resp.text[:200]}")
        return True

    def download_file(self, remote_path: str, local_dest: str) -> str:
        url = self._full_url(remote_path)
        resp = requests.get(url, auth=self.auth, stream=True, timeout=self.timeout)
        if resp.status_code != 200:
            raise RuntimeError(f"WebDAV 拉取失败 (HTTP {resp.status_code})")
        with open(local_dest, "wb") as f:
            for chunk in resp.iter_content(chunk_size=1024 * 256):
                if chunk:
                    f.write(chunk)
        return local_dest
