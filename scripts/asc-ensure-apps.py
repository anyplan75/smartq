#!/usr/bin/env python3
"""App Store Connect에 SmartQ iOS/Mac 앱 레코드가 없으면 생성합니다.
비밀 값은 출력하지 않습니다.
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

try:
    import jwt  # PyJWT
except ImportError:
    sys.stderr.write("PyJWT가 필요합니다: python3 -m pip install PyJWT --break-system-packages\n")
    sys.exit(1)

import urllib.error
import urllib.request

KEY_DIR = Path.home() / ".appstoreconnect" / "private_keys"
APPS = [
    {
        "bundleId": "com.anyplan75.smartq",
        "name": "SmartQ",
        "platform": "IOS",
        "sku": "smartq-ios",
        "primaryLocale": "ko",
    },
    {
        "bundleId": "com.anyplan75.smartq.mac",
        "name": "SmartQ Mac",
        "platform": "MAC_OS",
        "sku": "smartq-mac",
        "primaryLocale": "ko",
    },
]


def load_meta() -> tuple[str, str, Path]:
    meta = next(KEY_DIR.glob("*.txt"), None)
    if not meta:
        raise SystemExit("ASC 메타 파일(*.txt)이 없습니다")
    vals: dict[str, str] = {}
    for line in meta.read_text().splitlines():
        if "=" not in line or line.strip().startswith("#"):
            continue
        k, v = line.split("=", 1)
        vals[k.strip()] = v.strip().strip('"').strip("'")
    key_id = vals.get("ASC_KEY_ID")
    issuer = vals.get("ASC_ISSUER_ID")
    if not key_id or not issuer:
        raise SystemExit("ASC_KEY_ID / ASC_ISSUER_ID 필요")
    p8 = KEY_DIR / f"AuthKey_{key_id}.p8"
    if not p8.exists():
        raise SystemExit("AuthKey p8 없음")
    return key_id, issuer, p8


def make_token(key_id: str, issuer: str, p8: Path) -> str:
    now = int(time.time())
    payload = {"iss": issuer, "iat": now, "exp": now + 20 * 60, "aud": "appstoreconnect-v1"}
    return jwt.encode(payload, p8.read_text(), algorithm="ES256", headers={"kid": key_id, "typ": "JWT"})


def api(token: str, method: str, path: str, body: dict | None = None) -> dict:
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(
        f"https://api.appstoreconnect.apple.com{path}",
        data=data,
        method=method,
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(req) as resp:
            raw = resp.read().decode()
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        err = e.read().decode()
        raise RuntimeError(f"ASC {method} {path} → {e.code}: {err[:500]}") from e


def ensure_bundle_id(token: str, identifier: str, name: str, platform: str) -> str:
    """번들 ID 리소스 id 반환. 없으면 생성."""
    q = urllib.request.quote(identifier)
    existing = api(token, "GET", f"/v1/bundleIds?filter[identifier]={q}&limit=5")
    for item in existing.get("data") or []:
        if item.get("attributes", {}).get("identifier") == identifier:
            print(f"번들 ID 있음: {identifier}")
            return item["id"]
    plat = "IOS" if platform == "IOS" else "MAC_OS"
    created = api(
        token,
        "POST",
        "/v1/bundleIds",
        {
            "data": {
                "type": "bundleIds",
                "attributes": {
                    "identifier": identifier,
                    "name": name.replace(" ", ""),
                    "platform": plat,
                },
            }
        },
    )
    print(f"번들 ID 생성: {identifier}")
    return created["data"]["id"]


def ensure_app(token: str, spec: dict) -> str | None:
    q = urllib.request.quote(spec["bundleId"])
    existing = api(token, "GET", f"/v1/apps?filter[bundleId]={q}&limit=10")
    for item in existing.get("data") or []:
        if item.get("attributes", {}).get("bundleId") == spec["bundleId"]:
            print(f"앱 있음: {spec['bundleId']} id={item['id']}")
            return item["id"]
    print(
        f"앱 없음: {spec['bundleId']} — "
        "이 API 키는 apps CREATE가 불가합니다. App Store Connect 웹에서 만든 뒤 다시 실행하세요."
    )
    return None


def main() -> None:
    key_id, issuer, p8 = load_meta()
    token = make_token(key_id, issuer, p8)
    missing = False
    for spec in APPS:
        ensure_bundle_id(token, spec["bundleId"], spec["name"], spec["platform"])
        if ensure_app(token, spec) is None:
            missing = True
    if missing:
        raise SystemExit("ASC 앱 레코드가 아직 없습니다")
    print("ASC 앱 레코드 확인 완료")


if __name__ == "__main__":
    main()
