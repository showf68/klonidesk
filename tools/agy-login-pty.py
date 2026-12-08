#!/usr/bin/env python3
# Lance `agy -p ok` dans un vrai PTY (sans paquet externe) pour que agy accepte le code OAuth sur stdin.
import os, pty, select, signal, subprocess, sys

if len(sys.argv) < 2:
    sys.exit(2)

master, slave = pty.openpty()
proc = subprocess.Popen(sys.argv[1:], stdin=slave, stdout=slave, stderr=slave, close_fds=True)
os.close(slave)

def _bye(sig, frame):
    try:
        proc.terminate()
    except Exception:
        pass
    sys.exit(128 + sig)

signal.signal(signal.SIGTERM, _bye)
signal.signal(signal.SIGINT, _bye)

stdin_fd = sys.stdin.fileno()
stdout_fd = sys.stdout.fileno()
stdin_open = True

try:
    while True:
        fds = [master] + ([stdin_fd] if stdin_open else [])
        r, _, _ = select.select(fds, [], [], 0.25)
        if master in r:
            try:
                data = os.read(master, 4096)
            except OSError:
                break
            if not data:
                break
            os.write(stdout_fd, data)
        if stdin_open and stdin_fd in r:
            data = os.read(stdin_fd, 4096)
            if not data:
                stdin_open = False
            else:
                try:
                    os.write(master, data)
                except OSError:
                    break
        if proc.poll() is not None:
            # Vider les derniers octets du PTY avant de sortir
            while True:
                r2, _, _ = select.select([master], [], [], 0.05)
                if not r2:
                    break
                try:
                    d2 = os.read(master, 4096)
                except OSError:
                    break
                if not d2:
                    break
                os.write(stdout_fd, d2)
            break
finally:
    try:
        os.close(master)
    except OSError:
        pass

sys.exit(proc.wait())
