#!/bin/sh
# Starts Trackalizer as an unprivileged user that owns /data.
#
# USER_UID / USER_GID (default 1000) choose the owner of the files in /data, which matters
# when /data is a directory on the host. Started as root (the default), the script hands
# /data to that user and drops its privileges; started with `user:` it just runs Trackalizer.
set -eu

# The database holds password hashes, sessions and the auth secret: /data and the database files
# are for their owner only (files of older versions were created readable for everyone). Links are
# skipped, chmod would change their target. A failure (e.g. a share where root may not change
# modes) does not stop the start.
restrict_data() {
    failed=""
    if [ -d /data ] && [ ! -L /data ]; then
        chmod 700 /data 2>/dev/null || failed=1
    fi
    for path in /data/trackalizer.db* /data/.auth-secret; do
        if [ -f "$path" ] && [ ! -L "$path" ]; then
            chmod 600 "$path" 2>/dev/null || failed=1
        fi
    done
    [ -z "$failed" ] || echo "Note: cannot make /data and the database files private – check their permissions on the host" >&2
}

# Hands what Trackalizer owns in /data to USER_UID:USER_GID: the database files (and the secret
# file of early versions). Regular files only, never through a link and never into a directory.
own_data() {
    for path in /data/trackalizer.db* /data/.auth-secret; do
        if [ -f "$path" ] && [ ! -L "$path" ] && [ "$(stat -c %u:%g "$path")" != "$1:$2" ]; then
            chown -h "$1:$2" "$path"
        fi
    done
}

if [ "$(id -u)" = "0" ]; then
    uid="${USER_UID:-1000}"
    gid="${USER_GID:-1000}"
    # Trackalizer never runs as root: only positive numbers are accepted
    for setting in "USER_UID=$uid" "USER_GID=$gid"; do
        value="${setting#*=}"
        case "$value" in
            "" | *[!0-9]*) ;;    # empty or not only digits
            *[1-9]*) continue ;; # digits, not all zero
        esac
        echo "Error: ${setting%%=*} must be a positive number (not root), got '$value'" >&2
        exit 1
    done
    mkdir -p /data
    if [ "$(stat -c %u:%g /data)" != "$uid:$gid" ]; then
        chown "$uid:$gid" /data  # the folder only, not what is inside
    fi
    own_data "$uid" "$gid"
    restrict_data
    # Backups may live on a network share where root cannot change owners (NFS
    # root_squash) – then the share itself has to allow writing for USER_UID.
    # A share mounted `hard` blocks every access while its server is down, so each one is
    # time-limited (and nothing else here touches /backups): Trackalizer starts without it.
    timeout -s KILL 5 mkdir -p /backups 2>/dev/null || true
    if owner="$(timeout -s KILL 5 stat -c %u:%g /backups 2>/dev/null)"; then
        if [ "$owner" != "$uid:$gid" ]; then
            timeout -s KILL 5 chown "$uid:$gid" /backups 2>/dev/null \
                || echo "Note: cannot change the owner of /backups – it must be writable for UID $uid" >&2
        fi
    else
        echo "Note: /backups does not answer or is missing – starting anyway; backups fail until it is reachable" >&2
    fi
    # No capabilities left that a later program could regain, and no way to gain new privileges
    exec setpriv --reuid="$uid" --regid="$gid" --clear-groups \
        --bounding-set=-all --inh-caps=-all --no-new-privs -- "$@"
fi
restrict_data
exec "$@"
