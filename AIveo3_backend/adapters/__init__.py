"""Adapter factory routing provider variants dynamically."""

from typing import Any, Dict

from adapters.aliyun_adapter import AliyunBailianAdapter
from adapters.base import BaseProviderAdapter
from adapters.google_adapter import GoogleProviderAdapter
from adapters.openai_adapter import OpenAIProviderAdapter


def create_adapter(variant: Dict[str, Any], credentials: Dict[str, Any]) -> BaseProviderAdapter:
    vendor = variant.get("vendor")
    if vendor == "google":
        return GoogleProviderAdapter(variant, credentials)
    if vendor == "openai":
        return OpenAIProviderAdapter(variant, credentials)
    if vendor == "aliyun":
        return AliyunBailianAdapter(variant, credentials)
    raise ValueError(f"Unsupported vendor: {vendor}")
