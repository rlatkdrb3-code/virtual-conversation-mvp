#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$repo_root"

blocked_names='(^|/)(\.env($|\.)|google-services\.json$|GoogleService-Info\.plist$|key\.properties$)|\.(pem|p12|jks|keystore|mobileprovision)$'
tracked_files="$(git ls-files)"

if printf '%s\n' "$tracked_files" | grep -Eiq "$blocked_names"; then
  echo "Blocked credential-like filename is tracked."
  exit 1
fi

if git grep -InE '(sk-[A-Za-z0-9_-]{20,}|BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY|AKIA[0-9A-Z]{16})' -- . ':!package-lock.json'; then
  echo "Credential-like content detected."
  exit 1
fi

echo "Security check passed."
