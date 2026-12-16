#!/usr/bin/env bash

set -euo pipefail

: "${SSH_KEY_LOCATION:?SSH_KEY_LOCATION is required}"
: "${SSH_USER:?SSH_USER is required}"
: "${SSH_HOST:?SSH_HOST is required}"
: "${WWW_ROOT_DIR:?WWW_ROOT_DIR is required}"
: "${SSH_KNOWN_HOSTS:?SSH_KNOWN_HOSTS is required: the staging host key as a verified known_hosts line}"
: "${STAGING_INSTANCE_ID:?STAGING_INSTANCE_ID is required: the build server instance ID, for Session Manager}"
: "${STAGING_BUNDLE_BUCKET:?STAGING_BUNDLE_BUCKET is required: the S3 bucket the bundle is handed over through}"

ZIP_PREFIX=$(date +%Y%m%d)

echo "Deploying Docs to Staging"

if [ ! -d "dist/packages/ag-charts-website" ]; then
    echo "dist/packages/ag-charts-website does NOT EXIST. Exiting with error."
    exit 1
fi

FILENAME="charts-staging_${ZIP_PREFIX}_v${ZIP_PREFIX}.zip"

echo "Creating $FILENAME"
(
    set -e
    cd dist/packages/ag-charts-website
    zip -qr "../../../$FILENAME" *
    # The glob above skips dotfiles, so add the generated .htaccess explicitly (present on staging/production builds)
    if [ -f .htaccess ]; then
        zip -q "../../../$FILENAME" .htaccess
    fi
)

# per-run temp files rather than fixed /tmp paths, matching the release deploy scripts
KNOWN_HOSTS_FILE="$(mktemp)"
REMOTE_SCRIPT="$(mktemp)"
trap 'rm -f "$KNOWN_HOSTS_FILE" "$REMOTE_SCRIPT"' EXIT

sed -e "s#@WWW_ROOT_DIR@#${WWW_ROOT_DIR}#g" -e "s#@FILENAME@#${FILENAME}#g" \
    ./tools/staging/updateChartsStagingRemote.sh > "$REMOTE_SCRIPT"

# Only connect to a host presenting the key supplied by the workflow, so an impersonating
# server can't receive the bundle or report a deploy that never happened
printf '%s\n' "$SSH_KNOWN_HOSTS" > "$KNOWN_HOSTS_FILE"
SSH_OPTS=(-i "$SSH_KEY_LOCATION" -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$KNOWN_HOSTS_FILE")
# Reach the build server through AWS Session Manager rather than port 22. SSH_HOST stays the server's
# address so the known_hosts check above still applies; the ProxyCommand only carries the connection.
SSH_OPTS+=(-o "ProxyCommand=aws ssm start-session --region eu-west-1 --target $STAGING_INSTANCE_ID --document-name AWS-StartSSHSession --parameters portNumber=%p")

# The bundle goes through S3 rather than the Session Manager tunnel, which is slow for large files. The
# build server downloads it in the final step, as its instance role: never the ubuntu user's default
# AWS keys (docs-branch-builds), which can't read this bucket.
BUNDLE_URI="s3://$STAGING_BUNDLE_BUCKET/charts/${GITHUB_RUN_ID:-manual}-${GITHUB_RUN_ATTEMPT:-1}/$FILENAME"
echo "Uploading $FILENAME to $BUNDLE_URI"
aws s3 cp --only-show-errors "$FILENAME" "$BUNDLE_URI"
FETCH_BUNDLE="env -u AWS_ACCESS_KEY_ID -u AWS_SECRET_ACCESS_KEY -u AWS_SESSION_TOKEN -u AWS_PROFILE AWS_SHARED_CREDENTIALS_FILE=/dev/null AWS_CONFIG_FILE=/dev/null aws s3 cp --only-show-errors --region eu-west-1 $BUNDLE_URI $FILENAME"

echo "Uploading remote update script"
scp "${SSH_OPTS[@]}" "$REMOTE_SCRIPT" "${SSH_USER}@${SSH_HOST}:${WWW_ROOT_DIR}/updateChartsStagingRemote.sh"

echo "Updating Charts Staging with $FILENAME"
ssh "${SSH_OPTS[@]}" "${SSH_USER}@${SSH_HOST}" \
    "cd '${WWW_ROOT_DIR}' && ${FETCH_BUNDLE} && chmod +x updateChartsStagingRemote.sh && ./updateChartsStagingRemote.sh"
