#!/bin/bash
# Asks GET /health without starting a second Node process inside the memory cap.
exec 3<>"/dev/tcp/127.0.0.1/${PORT:-3700}" || exit 1
printf 'GET /health HTTP/1.0\r\nHost: localhost\r\n\r\n' >&3
read -r -t 8 _ status _ <&3 || exit 1
[ "$status" = 200 ]
