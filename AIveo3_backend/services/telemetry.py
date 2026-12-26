import json
"""Structured LLM/AIGC telemetry logging and observability metrics aggregation."""

import math
import uuid
from typing import Any, Dict, List, Optional

import db



_SECRET_KEYS = ("api_key", "apikey", "authorization", "secret", "password", "token", "access_key", "secret_key")


def _sanitize_payload(obj: Any, depth: int = 0) -> Any:
    if depth > 6:
        return "[truncated]"
    if isinstance(obj, dict):
        out = {}
        for k, v in obj.items():
            kl = str(k).lower()
            if any(sk in kl for sk in _SECRET_KEYS):
                out[k] = "***REDACTED***"
            else:
                out[k] = _sanitize_payload(v, depth + 1)
        return out
    if isinstance(obj, list):
        return [_sanitize_payload(x, depth + 1) for x in obj[:50]]
    if isinstance(obj, str) and len(obj) > 4000:
        return obj[:4000] + f"... [+{len(obj) - 4000} chars]"
    return obj


def _dump_payload_json(payload: Optional[Dict[str, Any]]) -> str:
    if not payload:
        return "{}"
    try:
        cleaned = _sanitize_payload(payload)
        raw = json.dumps(cleaned, ensure_ascii=False, default=str)
        if len(raw) > 16000:
            raw = raw[:16000] + '..."'
        return raw
    except Exception:
        return "{}"


def record_api_log(
    *,
    client_ip: str,
    user_id: Optional[str],
    username: Optional[str],
    session_id: Optional[str] = None,
    task_id: Optional[str] = None,
    mode: str = "",
    provider: str = "",
    variant_id: str = "",
    account_name: str = "",
    model_id: str = "",
    endpoint_url: str = "",
    request_summary: str = "",
    response_summary: str = "",
    http_status: int = 200,
    status: str = "success",
    latency_ms: int = 0,
    ttft_ms: int = 0,
    prompt_tokens: int = 0,
    completion_tokens: int = 0,
    total_tokens: int = 0,
    estimated_cost_usd: float = 0.0,
    error_detail: Optional[str] = None,
    trace_id: Optional[str] = None,
    request_payload: Optional[Dict[str, Any]] = None,
    response_payload: Optional[Dict[str, Any]] = None,
) -> str:
    log_id = str(uuid.uuid4())
    trace = trace_id or str(uuid.uuid4())[:12]
    now = db.utc_now_iso()
    with db.db_session() as conn:
        conn.execute(
            """
            INSERT INTO api_logs (
                id, trace_id, created_at, client_ip, user_id, username, session_id, task_id,
                mode, provider, variant_id, account_name, model_id, endpoint_url,
                request_summary, response_summary, http_status, status, latency_ms, ttft_ms,
                prompt_tokens, completion_tokens, total_tokens, estimated_cost_usd, error_detail,
                request_payload_json, response_payload_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                log_id,
                trace,
                now,
                client_ip or "127.0.0.1",
                user_id,
                username,
                session_id,
                task_id,
                mode,
                provider,
                variant_id,
                account_name,
                model_id,
                endpoint_url,
                (request_summary or "")[:2000],
                (response_summary or "")[:2000],
                int(http_status or 0),
                status,
                int(latency_ms or 0),
                int(ttft_ms or 0),
                int(prompt_tokens or 0),
                int(completion_tokens or 0),
                int(total_tokens or (prompt_tokens + completion_tokens)),
                float(estimated_cost_usd or 0.0),
                (error_detail or "")[:2000] if error_detail else None,
                _dump_payload_json(request_payload),
                _dump_payload_json(response_payload),
            ),
        )
    return log_id



def _normalize_log_row(row: Any) -> Dict[str, Any]:
    """Normalize legacy or v2.x log rows into a unified v2.2 read structure."""
    d = dict(row)
    raw_st = str(d.get("status") or "success").strip().lower()
    if raw_st in ("error", "failed", "fail", "失败", "异常"):
        d["status"] = "error"
    else:
        d["status"] = "success"
    d["client_ip"] = d.get("client_ip") or "127.0.0.1"
    d["provider"] = d.get("provider") or "unknown"
    d["model_id"] = d.get("model_id") or "unknown"
    d["latency_ms"] = int(d.get("latency_ms") or 0)
    d["ttft_ms"] = int(d.get("ttft_ms") or 0)
    d["prompt_tokens"] = int(d.get("prompt_tokens") or 0)
    d["completion_tokens"] = int(d.get("completion_tokens") or 0)
    d["total_tokens"] = int(d.get("total_tokens") or (d["prompt_tokens"] + d["completion_tokens"]))
    d["estimated_cost_usd"] = float(d.get("estimated_cost_usd") or 0.0)
    d["http_status"] = int(d.get("http_status") or (200 if d["status"] == "success" else 500))
    d["is_legacy"] = str(d.get("variant_id") or "") == "legacy_v1" or str(d.get("trace_id") or "").startswith("legacy")
    req_raw = d.get("request_payload_json") or "{}"
    resp_raw = d.get("response_payload_json") or "{}"
    try:
        req_parsed = json.loads(req_raw) if isinstance(req_raw, str) else (req_raw or {})
    except Exception:
        req_parsed = {"raw": str(req_raw)}
    try:
        resp_parsed = json.loads(resp_raw) if isinstance(resp_raw, str) else (resp_raw or {})
    except Exception:
        resp_parsed = {"raw": str(resp_raw)}
    if not req_parsed:
        req_parsed = {
            "mode": d.get("mode") or "",
            "provider": d.get("provider"),
            "variant_id": d.get("variant_id") or "",
            "model_id": d.get("model_id"),
            "endpoint_url": d.get("endpoint_url") or "",
            "request_summary": d.get("request_summary") or "",
        }
    if not resp_parsed:
        resp_parsed = {
            "http_status": d.get("http_status"),
            "status": d.get("status"),
            "response_summary": d.get("response_summary") or "",
            "error_detail": d.get("error_detail"),
            "latency_ms": d.get("latency_ms"),
            "ttft_ms": d.get("ttft_ms"),
            "tokens": {
                "prompt": d.get("prompt_tokens"),
                "completion": d.get("completion_tokens"),
                "total": d.get("total_tokens"),
            },
        }
    d["request_payload"] = req_parsed
    d["response_payload"] = resp_parsed
    d["request_raw"] = json.dumps(req_parsed, ensure_ascii=False, indent=2)
    d["response_raw"] = json.dumps(resp_parsed, ensure_ascii=False, indent=2)
    return d


def query_logs(
    *,
    limit: int = 50,
    offset: int = 0,
    provider: Optional[str] = None,
    model_id: Optional[str] = None,
    status: Optional[str] = None,
    client_ip: Optional[str] = None,
    search: Optional[str] = None,
) -> Dict[str, Any]:
    clauses: List[str] = []
    params: List[Any] = []
    if provider:
        clauses.append("provider = ?")
        params.append(provider)
    if model_id:
        clauses.append("model_id = ?")
        params.append(model_id)
    if status:
        clauses.append("status = ?")
        params.append(status)
    if client_ip:
        clauses.append("client_ip LIKE ?")
        params.append(f"%{client_ip}%")
    if search:
        clauses.append("(request_summary LIKE ? OR response_summary LIKE ? OR error_detail LIKE ? OR username LIKE ?)")
        like = f"%{search}%"
        params.extend([like, like, like, like])

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    with db.db_session() as conn:
        total = conn.execute(f"SELECT COUNT(*) AS c FROM api_logs {where_sql}", params).fetchone()["c"]
        rows = conn.execute(
            f"SELECT * FROM api_logs {where_sql} ORDER BY created_at DESC LIMIT ? OFFSET ?",
            params + [int(limit), int(offset)],
        ).fetchall()
    return {"total": total, "items": [_normalize_log_row(r) for r in rows]}


def query_api_logs(
    *,
    page: int = 1,
    limit: int = 50,
    provider: Optional[str] = None,
    model_id: Optional[str] = None,
    status: Optional[str] = None,
    client_ip: Optional[str] = None,
    search: Optional[str] = None,
) -> Dict[str, Any]:
    page = max(1, int(page or 1))
    limit = max(1, min(200, int(limit or 50)))
    offset = (page - 1) * limit
    res = query_logs(
        limit=limit,
        offset=offset,
        provider=provider,
        model_id=model_id,
        status=status,
        client_ip=client_ip,
        search=search,
    )
    res["page"] = page
    res["limit"] = limit
    res["page_size"] = limit
    res["total_pages"] = max(1, math.ceil((res.get("total") or 0) / max(1, limit)))
    return res


def _percentile(sorted_vals: List[int], p: float) -> int:
    if not sorted_vals:
        return 0
    k = max(0, min(len(sorted_vals) - 1, math.ceil(len(sorted_vals) * p) - 1))
    return int(sorted_vals[k])


def get_metrics_summary() -> Dict[str, Any]:
    with db.db_session() as conn:
        rows = conn.execute("SELECT * FROM api_logs ORDER BY created_at DESC LIMIT 2000").fetchall()

    total = len(rows)
    if total == 0:
        return {
            "total_calls": 0,
            "success_count": 0,
            "error_count": 0,
            "success_rate": 100.0,
            "avg_latency_ms": 0,
            "p50_latency_ms": 0,
            "p95_latency_ms": 0,
            "avg_ttft_ms": 0,
            "total_tokens": 0,
            "prompt_tokens": 0,
            "completion_tokens": 0,
            "estimated_cost_usd": 0.0,
            "unique_ips": 0,
            "by_provider": [],
            "by_model": [],
            "top_ips": [],
        }

    norm_rows = [_normalize_log_row(r) for r in rows]
    rows = norm_rows
    success_count = sum(1 for r in rows if r["status"] == "success")
    error_count = total - success_count
    latencies = sorted(int(r["latency_ms"] or 0) for r in rows)
    ttfts = [int(r["ttft_ms"] or 0) for r in rows if (r["ttft_ms"] or 0) > 0]
    prompt_tokens = sum(int(r["prompt_tokens"] or 0) for r in rows)
    completion_tokens = sum(int(r["completion_tokens"] or 0) for r in rows)
    total_tokens = sum(int(r["total_tokens"] or 0) for r in rows)
    est_cost = round(sum(float(r["estimated_cost_usd"] or 0.0) for r in rows), 4)

    by_provider: Dict[str, Dict[str, Any]] = {}
    by_model: Dict[str, Dict[str, Any]] = {}
    by_ip: Dict[str, int] = {}

    for r in rows:
        prov = r["provider"] or "unknown"
        bp = by_provider.setdefault(prov, {"provider": prov, "calls": 0, "errors": 0, "cost_usd": 0.0})
        bp["calls"] += 1
        if r["status"] != "success":
            bp["errors"] += 1
        bp["cost_usd"] = round(bp["cost_usd"] + float(r["estimated_cost_usd"] or 0.0), 4)

        mdl = r["model_id"] or "unknown"
        bm = by_model.setdefault(mdl, {"model_id": mdl, "provider": prov, "calls": 0, "tokens": 0, "avg_latency_ms": 0, "_lat_sum": 0})
        bm["calls"] += 1
        bm["tokens"] += int(r["total_tokens"] or 0)
        bm["_lat_sum"] += int(r["latency_ms"] or 0)

        ip = r["client_ip"] or "unknown"
        by_ip[ip] = by_ip.get(ip, 0) + 1

    model_list = []
    for bm in by_model.values():
        bm["avg_latency_ms"] = int(bm["_lat_sum"] / max(1, bm["calls"]))
        del bm["_lat_sum"]
        model_list.append(bm)
    model_list.sort(key=lambda x: x["calls"], reverse=True)

    top_ips = sorted(
        [{"ip": k, "calls": v} for k, v in by_ip.items()],
        key=lambda x: x["calls"],
        reverse=True,
    )[:10]

    return {
        "total_calls": total,
        "success_count": success_count,
        "error_count": error_count,
        "success_rate": round(success_count * 100.0 / total, 2),
        "avg_latency_ms": int(sum(latencies) / total),
        "p50_latency_ms": _percentile(latencies, 0.50),
        "p95_latency_ms": _percentile(latencies, 0.95),
        "avg_ttft_ms": int(sum(ttfts) / len(ttfts)) if ttfts else 0,
        "total_tokens": total_tokens,
        "prompt_tokens": prompt_tokens,
        "completion_tokens": completion_tokens,
        "estimated_cost_usd": est_cost,
        "unique_ips": len(by_ip),
        "by_provider": sorted(by_provider.values(), key=lambda x: x["calls"], reverse=True),
        "by_model": model_list[:12],
        "top_ips": top_ips,
    }
