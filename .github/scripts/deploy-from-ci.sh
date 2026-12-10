#!/usr/bin/env bash
set -Eeuo pipefail
# GitHub secrets pasted from a terminal often include surrounding whitespace.
# Trim only scalar connection settings; private keys and known_hosts are multiline.
trim_connection_value() {
  local value="$1"
  value="${value#"${value%%[![:space:]]*}"}"
  value="${value%"${value##*[![:space:]]}"}"
  printf '%s' "$value"
}
DEPLOY_HOST=$(trim_connection_value "${DEPLOY_HOST:-}")
DEPLOY_USER=$(trim_connection_value "${DEPLOY_USER:-}")
: "${DEPLOY_HOST:?Set production DEPLOY_HOST}"
: "${DEPLOY_USER:?Set production DEPLOY_USER}"
: "${DEPLOY_SSH_KEY:?Set production DEPLOY_SSH_KEY}"
: "${DEPLOY_KNOWN_HOSTS:?Set verified production DEPLOY_KNOWN_HOSTS}"
: "${DEPLOY_COMPONENT:?Set backend or frontend}"
[[ "$DEPLOY_COMPONENT" == backend || "$DEPLOY_COMPONENT" == frontend ]]
: "${GITHUB_SHA:?Missing revision}"
[[ "$GITHUB_SHA" =~ ^[a-f0-9]{40}$ ]]
if [[ ! "$DEPLOY_USER" =~ ^[a-zA-Z_][a-zA-Z0-9_-]*$ ]]; then
  echo 'DEPLOY_USER must contain only an SSH username, such as root.' >&2
  exit 1
fi
if [[ ! "$DEPLOY_HOST" =~ ^[a-zA-Z0-9][a-zA-Z0-9.-]*$ ]]; then
  echo 'DEPLOY_HOST must contain only a hostname or IPv4 address, without a URL, port or spaces.' >&2
  exit 1
fi
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
printf '%s\n' "$DEPLOY_SSH_KEY" > "$work/key"
printf '%s\n' "$DEPLOY_KNOWN_HOSTS" > "$work/known_hosts"
chmod 600 "$work/key" "$work/known_hosts"
options=(-i "$work/key" -o BatchMode=yes -o StrictHostKeyChecking=yes -o "UserKnownHostsFile=$work/known_hosts")
# git archive includes only the reviewed revision, never local env or uploaded media.
git archive --format=tar.gz --output="$work/source.tar.gz" "$GITHUB_SHA"
ssh "${options[@]}" "$DEPLOY_USER@$DEPLOY_HOST" "mkdir -p /opt/intexa-releases/$DEPLOY_COMPONENT-$GITHUB_SHA"
scp "${options[@]}" "$work/source.tar.gz" "$DEPLOY_USER@$DEPLOY_HOST:/opt/intexa-releases/$DEPLOY_COMPONENT-$GITHUB_SHA/source.tar.gz"
ssh "${options[@]}" "$DEPLOY_USER@$DEPLOY_HOST" "tar -xzf /opt/intexa-releases/$DEPLOY_COMPONENT-$GITHUB_SHA/source.tar.gz -C /opt/intexa-releases/$DEPLOY_COMPONENT-$GITHUB_SHA && bash /opt/intexa-releases/$DEPLOY_COMPONENT-$GITHUB_SHA/.github/scripts/deploy-production.sh $DEPLOY_COMPONENT $GITHUB_SHA"
