#!/usr/bin/env python3
"""
opencode-ram-sync.py : garde la base SQLite chaude d'OpenCode (`opencode.db` + WAL/SHM)
en RAM (/dev/shm/...) avec sauvegarde atomique reguliere sur disque/SD.
Evite les `SQLiteError: database is locked` et les blocages I/O sur carte SD (Raspberry Pi).

Commandes :
  init    <dataDir> <ramDir> <sdDir>   Restaure SD -> RAM apres reboot si necessaire (< 1 ms si deja pret)
  sync    <dataDir> <ramDir> <sdDir>   Sauvegarde atomique RAM -> SD (sqlite3.backup + copie atomique)
  migrate <dataDir> <ramDir> <sdDir>   Migration initiale SD -> RAM (refuse si un processus opencode tient opencode.db)
  status  <dataDir> <ramDir> <sdDir>   Etat JSON (taille RAM, taille SD, ready)
"""
import fcntl
import glob
import json
import os
import shutil
import sqlite3
import sys
import time

LOCK_FILE = "/tmp/opencode-ram-sync.lock"
DB_NAME = "opencode.db"
EXTRA_FILES = ("auth.json",)


def log(msg):
    ts = time.strftime("%Y-%m-%d %H:%M:%S")
    sys.stderr.write(f"[opencode-ram-sync {ts}] {msg}\n")
    sys.stderr.flush()


def atomic_copy_file(src, dst):
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    tmp = dst + f".tmp.{os.getpid()}"
    try:
        shutil.copy2(src, tmp)
        os.replace(tmp, dst)
    finally:
        if os.path.exists(tmp):
            try:
                os.unlink(tmp)
            except OSError:
                pass


def atomic_sqlite_backup(src_db, dst_db):
    """Sauvegarde SQLite crash-consistent via l'API Online Backup (compatible WAL actif)."""
    os.makedirs(os.path.dirname(dst_db), exist_ok=True)
    tmp = dst_db + f".tmp.{os.getpid()}"
    for ext in ("", "-wal", "-shm"):
        p = tmp + ext
        if os.path.exists(p):
            try:
                os.unlink(p)
            except OSError:
                pass
    src_con = None
    dst_con = None
    try:
        src_con = sqlite3.connect(src_db, timeout=15.0)
        dst_con = sqlite3.connect(tmp, timeout=15.0)
        src_con.backup(dst_con, pages=200, sleep=0.005)
        dst_con.commit()
        dst_con.close()
        dst_con = None
        src_con.close()
        src_con = None
        os.chmod(tmp, 0o600)
        os.replace(tmp, dst_db)
        for ext in ("-wal", "-shm"):
            p = dst_db + ext
            if os.path.exists(p):
                try:
                    os.unlink(p)
                except OSError:
                    pass
    finally:
        if dst_con is not None:
            try:
                dst_con.close()
            except Exception:
                pass
        if src_con is not None:
            try:
                src_con.close()
            except Exception:
                pass
        for ext in ("", "-wal", "-shm"):
            p = tmp + ext
            if os.path.exists(p):
                try:
                    os.unlink(p)
                except OSError:
                    pass


def opencode_holders(target_dir):
    """Renvoie la liste des PIDs tenant un fichier ouvert dans target_dir."""
    real_target = os.path.realpath(target_dir) if os.path.exists(target_dir) else target_dir
    pids = []
    my_pid = str(os.getpid())
    for fd_dir in glob.glob("/proc/[0-9]*/fd"):
        pid = fd_dir.split("/")[2]
        if pid == my_pid:
            continue
        try:
            for name in os.listdir(fd_dir):
                try:
                    link = os.readlink(os.path.join(fd_dir, name))
                    if link.startswith(real_target + "/") or link.startswith(target_dir + "/"):
                        pids.append(pid)
                        break
                except OSError:
                    continue
        except OSError:
            continue
    return pids


def is_ready(data_dir, ram_dir):
    if not os.path.exists(os.path.join(ram_dir, ".ready")):
        return False
    if not os.path.islink(data_dir):
        return False
    try:
        target = os.path.realpath(data_dir)
        return target == os.path.realpath(ram_dir)
    except OSError:
        return False


def cmd_init(data_dir, ram_dir, sd_dir):
    if is_ready(data_dir, ram_dir):
        return 0
    # N'agit que si la migration a deja ete faite (symlink present ou sd_dir existant)
    if not os.path.islink(data_dir) and not os.path.isdir(sd_dir):
        return 0
    os.makedirs(ram_dir, mode=0o700, exist_ok=True)
    os.makedirs(os.path.join(ram_dir, "log"), exist_ok=True)
    sd_db = os.path.join(sd_dir, DB_NAME)
    ram_db = os.path.join(ram_dir, DB_NAME)
    if os.path.isfile(sd_db) and not os.path.isfile(ram_db):
        atomic_copy_file(sd_db, ram_db)
        os.chmod(ram_db, 0o600)
        log(f"restaure {sd_db} -> {ram_db}")
    for fname in EXTRA_FILES:
        src = os.path.join(sd_dir, fname)
        dst = os.path.join(ram_dir, fname)
        if os.path.isfile(src) and not os.path.isfile(dst):
            atomic_copy_file(src, dst)
            os.chmod(dst, 0o600)
    # Copier les petits sous-repertoires non-snapshot si presents (ex: repos, shell)
    for sub in ("repos", "shell"):
        src_sub = os.path.join(sd_dir, sub)
        dst_sub = os.path.join(ram_dir, sub)
        if os.path.isdir(src_sub) and not os.path.exists(dst_sub):
            shutil.copytree(src_sub, dst_sub)
    if not os.path.islink(data_dir) and not os.path.exists(data_dir):
        os.makedirs(os.path.dirname(data_dir), exist_ok=True)
        os.symlink(ram_dir, data_dir)
    with open(os.path.join(ram_dir, ".ready"), "w") as f:
        f.write(str(int(time.time())) + "\n")
    return 0


def file_sig(path):
    try:
        st = os.stat(path)
        return [st.st_mtime_ns, st.st_size]
    except OSError:
        return None


def cmd_sync(data_dir, ram_dir, sd_dir):
    if not os.path.exists(os.path.join(ram_dir, ".ready")):
        return 0
    os.makedirs(sd_dir, mode=0o700, exist_ok=True)
    ram_db = os.path.join(ram_dir, DB_NAME)
    sd_db = os.path.join(sd_dir, DB_NAME)
    sig_file = os.path.join(sd_dir, ".last-sync-sig.json")
    cur_sig = {"db": file_sig(ram_db), "wal": file_sig(ram_db + "-wal")}
    prev_sig = None
    if os.path.isfile(sd_db) and os.path.isfile(sig_file):
        try:
            prev_sig = json.load(open(sig_file, "r"))
        except Exception:
            prev_sig = None
    changed = False
    if os.path.isfile(ram_db) and (not os.path.isfile(sd_db) or cur_sig != prev_sig):
        atomic_sqlite_backup(ram_db, sd_db)
        with open(sig_file, "w") as f:
            json.dump(cur_sig, f)
        changed = True
    for fname in EXTRA_FILES:
        src = os.path.join(ram_dir, fname)
        dst = os.path.join(sd_dir, fname)
        if os.path.isfile(src) and file_sig(src) != file_sig(dst):
            atomic_copy_file(src, dst)
            os.chmod(dst, 0o600)
            changed = True
    if changed:
        with open(os.path.join(sd_dir, ".last-sync"), "w") as f:
            f.write(str(int(time.time())) + "\n")
    return 0


def cmd_migrate(data_dir, ram_dir, sd_dir):
    if is_ready(data_dir, ram_dir):
        log("deja migre en RAM")
        return 0
    holders = opencode_holders(data_dir)
    if holders:
        log(f"refus : processus encore ouverts sur {data_dir} : {','.join(holders)}")
        return 2
    os.makedirs(sd_dir, mode=0o700, exist_ok=True)
    os.makedirs(ram_dir, mode=0o700, exist_ok=True)
    os.makedirs(os.path.join(ram_dir, "log"), exist_ok=True)
    src_db = os.path.join(data_dir, DB_NAME)
    if os.path.isfile(src_db):
        atomic_sqlite_backup(src_db, os.path.join(sd_dir, DB_NAME))
        atomic_copy_file(os.path.join(sd_dir, DB_NAME), os.path.join(ram_dir, DB_NAME))
        os.chmod(os.path.join(ram_dir, DB_NAME), 0o600)
    for fname in EXTRA_FILES:
        src = os.path.join(data_dir, fname)
        if os.path.isfile(src):
            atomic_copy_file(src, os.path.join(sd_dir, fname))
            atomic_copy_file(src, os.path.join(ram_dir, fname))
            os.chmod(os.path.join(sd_dir, fname), 0o600)
            os.chmod(os.path.join(ram_dir, fname), 0o600)
    for sub in ("repos", "shell"):
        src_sub = os.path.join(data_dir, sub)
        if os.path.isdir(src_sub):
            for dst_root in (sd_dir, ram_dir):
                dst_sub = os.path.join(dst_root, sub)
                if not os.path.exists(dst_sub):
                    shutil.copytree(src_sub, dst_sub)
    # Remplacer data_dir par un symlink vers ram_dir (garder une sauvegarde temporaire puis supprimer)
    if os.path.isdir(data_dir) and not os.path.islink(data_dir):
        bak = data_dir.rstrip("/") + f".bak.{os.getpid()}"
        os.rename(data_dir, bak)
        try:
            os.symlink(ram_dir, data_dir)
        except Exception:
            os.rename(bak, data_dir)
            raise
        shutil.rmtree(bak, ignore_errors=True)
    elif not os.path.exists(data_dir):
        os.symlink(ram_dir, data_dir)
    with open(os.path.join(ram_dir, ".ready"), "w") as f:
        f.write(str(int(time.time())) + "\n")
    with open(os.path.join(sd_dir, ".last-sync"), "w") as f:
        f.write(str(int(time.time())) + "\n")
    log(f"migration OK : {data_dir} -> {ram_dir} (sauvegarde SD : {sd_dir})")
    return 0


def cmd_status(data_dir, ram_dir, sd_dir):
    def fsize(p):
        try:
            return os.path.getsize(p)
        except OSError:
            return 0
    out = {
        "ready": is_ready(data_dir, ram_dir),
        "symlink": os.path.islink(data_dir),
        "ramDbBytes": fsize(os.path.join(ram_dir, DB_NAME)),
        "ramWalBytes": fsize(os.path.join(ram_dir, DB_NAME + "-wal")),
        "sdDbBytes": fsize(os.path.join(sd_dir, DB_NAME)),
    }
    print(json.dumps(out))
    return 0


def main():
    if len(sys.argv) < 5:
        sys.stderr.write("Usage: opencode-ram-sync.py <init|sync|migrate|status> <dataDir> <ramDir> <sdDir>\n")
        return 1
    cmd, data_dir, ram_dir, sd_dir = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
    if cmd == "status":
        return cmd_status(data_dir, ram_dir, sd_dir)
    if cmd == "init" and is_ready(data_dir, ram_dir):
        return 0
    with open(LOCK_FILE, "w") as lf:
        fcntl.flock(lf, fcntl.LOCK_EX)
        if cmd == "init":
            return cmd_init(data_dir, ram_dir, sd_dir)
        if cmd == "sync":
            return cmd_sync(data_dir, ram_dir, sd_dir)
        if cmd == "migrate":
            return cmd_migrate(data_dir, ram_dir, sd_dir)
    sys.stderr.write(f"Commande inconnue : {cmd}\n")
    return 1


if __name__ == "__main__":
    sys.exit(main())
