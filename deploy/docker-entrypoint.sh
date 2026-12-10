#!/bin/sh
# Starts Trackalizer as an unprivileged user that owns /data.
#
# USER_UID / USER_GID (default 1000) choose the owner of the files in /data, which matters
# when /data is a directory on the host. Started as root (the default), the script hands
# /data to that user and drops its privileges; started with `user:` it just runs Trackalizer.
set -eu

if [ "$(id -u)" = "0" ]; then
    uid="${USER_UID:-1000}"
    gid="${USER_GID:-1000}"
    mkdir -p /data
    if [ "$(stat -c %u:%g /data)" != "$uid:$gid" ]; then
        chown "$uid:$gid" /data  # the folder only, not what is inside
    fi
    # Only what Trackalizer owns: the database files (and the secret file of early versions)
    for path in /data/trackalizer.db* /data/.auth-secret; do
        [ -e "$path" ] || continue
        if [ -n "$(find "$path" \( ! -user "$uid" -o ! -group "$gid" \) -print -quit)" ]; then
            chown -R "$uid:$gid" "$path"
        fi
    done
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
    exec setpriv --reuid="$uid" --regid="$gid" --clear-groups -- "$@"
fi
exec "$@"
