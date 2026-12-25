#!/usr/bin/env bash
# Runs lftp commands against the website's host. Used by .github/workflows/deploy-demo.yml.
#   scripts/sftp.sh "<lftp commands>"
# Environment: SFTP_HOST, SFTP_USER, SFTP_PORT (optional), and either SFTP_PASSWORD, or SFTP_KEY
# (a private key, for hosts that only accept keys) with SFTP_KEY_PASSPHRASE if the key has one.
set -euo pipefail

address="sftp://$SFTP_HOST${SFTP_PORT:+:$SFTP_PORT}"
setup="set sftp:auto-confirm yes; set net:max-retries 3; set net:timeout 30; set cmd:fail-exit yes;"

if [ -n "${SFTP_KEY:-}" ]; then
  dir=$(mktemp -d)
  trap 'rm -rf "$dir"' EXIT
  key="$dir/key"
  # A key pasted into a settings page can pick up Windows line endings or lose its last newline.
  (umask 077; printf '%s\n' "$SFTP_KEY" | tr -d '\r' > "$key")
  if ! ssh-keygen -p -P "${SFTP_KEY_PASSPHRASE:-}" -N "" -f "$key" > /dev/null 2>&1; then
    echo "::error::The SFTP key can't be read. Paste the whole private key, and its passphrase if it has one." >&2
    exit 1
  fi
  setup="$setup set sftp:connect-program 'ssh -a -x -i $key -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=accept-new';"
  LFTP_PASSWORD="" lftp -e "$setup $1; bye" --env-password -u "$SFTP_USER" "$address"
else
  LFTP_PASSWORD="$SFTP_PASSWORD" lftp -e "$setup $1; bye" --env-password -u "$SFTP_USER" "$address"
fi
