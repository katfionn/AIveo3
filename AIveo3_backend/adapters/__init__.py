"""Adapter factory routing provider variants dynamically."""

from typing import Any, Dict

from adapters.aliyun_adapter import AliyunBailianAdapter
from adapters.base import BaseProviderAdapter
from adapters.google_adapter import GoogleProviderAdapter
from adapters.multivendor_adapter import (
    BFLFluxAdapter,
    ByteDanceArkAdapter,
    KuaishouKlingAdapter,
    LumaAdapter,
    MidjourneyProxyAdapter,
    MiniMaxHailuoAdapter,
    RunwayAdapter,
    TencentTokenHubAdapter,
    ViduAdapter,
)
from adapters.openai_adapter import OpenAIProviderAdapter


def create_adapter(variant: Dict[str, Any], credentials: Dict[str, Any]) -> BaseProviderAdapter:
    vendor = variant.get("vendor")
    if vendor == "google":
        return GoogleProviderAdapter(variant, credentials)
    if vendor == "openai":
        return OpenAIProviderAdapter(variant, credentials)
    if vendor == "tencent":
        return TencentTokenHubAdapter(variant, credentials)
    if vendor == "aliyun":
        return AliyunBailianAdapter(variant, credentials)
    if vendor == "bytedance":
        return ByteDanceArkAdapter(variant, credentials)
    if vendor == "kuaishou":
        return KuaishouKlingAdapter(variant, credentials)
    if vendor == "minimax":
        return MiniMaxHailuoAdapter(variant, credentials)
    if vendor == "runway":
        return RunwayAdapter(variant, credentials)
    if vendor == "vidu":
        return ViduAdapter(variant, credentials)
    if vendor == "bfl":
        return BFLFluxAdapter(variant, credentials)
    if vendor == "luma":
        return LumaAdapter(variant, credentials)
    if vendor == "midjourney":
        return MidjourneyProxyAdapter(variant, credentials)
    raise ValueError(f"Unsupported vendor: {vendor}")
