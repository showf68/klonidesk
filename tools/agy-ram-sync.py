#!/usr/bin/env python3
"""
agy-ram-sync.py : garde les bases SQLite chaudes d'Antigravity (`conversations/` + `brain/`)
en RAM (/dev/shm/...) avec sauvegarde atomique reguliere sur disque/SD, sans jamais deplacer
le jeton OAuth ni la configuration.

Commandes :
  init    <googleHomesDir> <ramDir> [homeName]  Restaure SD -> RAM apres reboot si necessaire (< 1 ms si deja pret)
  sync    <googleHomesDir> <ramDir> [homeName]  Sauvegarde atomique RAM -> SD (sqlite3.backup + copie atomique, jamais de --delete)
  migrate <googleHomesDir> <ramDir> [homeName]  Migration initiale SD -> RAM (refuse si un processus agy tient des FDs ouverts)
  status  <googleHomesDir> <ramDir>             Etat JSON (comptes, taille RAM, taille SD, dernier sync)
"""
import fcntl
import glob
import json
import os
import shutil
import sqlite3
import sys
import time

SYNC_SUBS = ("conversations", "brain")
LOCK_FILE = "/tmp/agy-ram-sync.lock"


def log(msg):
    ts = time.strftime("%Y-%m-%d %H:%M:%S")
    sys.stderr.write(f"[agy-ram-sync {ts}] {msg}\n")
    sys.stderr.flush()


def sd_backup_dir(homes_dir, name):
    return os.path.join(homes_dir.rstrip("/") + "-sd", name)


def cli_dir(homes_dir, name):
    return os.path.join(homes_dir, name, ".gemini", "antigravity-cli")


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
    """Sauvegarde SQLite crash-consistent via l'API officielle Online Backup (compatible WAL actif)."""
    os.makedirs(os.path.dirname(dst_db), exist_ok=True)
    tmp = dst_db + f".tmp.{os.getpid()}"
    for ext in ("", "-wal", "-shm", "-journal"):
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
        # Fichier temporaire isole (remplace atomiquement par os.replace apres fsync final) :
        # eviter synchronous=FULL + journal rollback divise par >10 les stalls jbd2/fsync sur la carte SD.
        dst_con.execute("PRAGMA journal_mode=OFF")
        dst_con.execute("PRAGMA synchronous=OFF")
        src_con.backup(dst_con, pages=200, sleep=0.005)
        dst_con.commit()
        dst_con.close()
        dst_con = None
        src_con.close()
        src_con = None
        with open(tmp, "rb") as tf:
            os.fsync(tf.fileno())
        os.replace(tmp, dst_db)
        # Nettoyer d'eventuels vieux -wal/-shm sur la copie SD maintenant que le .db est autonome et propre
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
        for ext in ("", "-wal", "-shm", "-journal"):
            p = tmp + ext
            if os.path.exists(p):
                try:
                    os.unlink(p)
                except OSError:
                    pass


def find_open_fds(prefixes):
    """Retourne les (pid, target) qui tiennent un FD ouvert sous l'un des dossiers prefixes."""
    busy = []
    real_prefixes = tuple(os.path.realpath(p).rstrip("/") + "/" for p in prefixes if os.path.exists(p))
    if not real_prefixes:
        return busy
    my_pid = str(os.getpid())
    for proc_fd in glob.glob("/proc/[0-9]*/fd/*"):
        parts = proc_fd.split("/")
        pid = parts[2]
        if pid == my_pid:
            continue
        try:
            target = os.readlink(proc_fd)
        except OSError:
            continue
        if any(target.startswith(pref) for pref in real_prefixes):
            try:
                with open(f"/proc/{pid}/cmdline", "rb") as f:
                    cmd = f.read().replace(b"\x00", b" ").decode("utf-8", "ignore").strip()[:80]
            except OSError:
                cmd = "?"
            busy.append((int(pid), cmd, target))
    return busy


def list_homes(homes_dir, only_name=None):
    if not os.path.isdir(homes_dir):
        return []
    names = [only_name] if only_name else sorted(os.listdir(homes_dir))
    out = []
    for n in names:
        if not n or n.startswith("."):
            continue
        if os.path.isdir(cli_dir(homes_dir, n)):
            out.append(n)
    return out


def ensure_log_symlink(cdir, ram_root):
    # 08/12 (/rereflechi) : log/ dans ram_root (/dev/shm/.../log) et PAS dans /tmp (evite lien casse apres purge tmpfiles 12 h)
    log_ram = os.path.join(ram_root, "log")
    os.makedirs(log_ram, exist_ok=True)
    lpath = os.path.join(cdir, "log")
    if os.path.islink(lpath):
        if os.readlink(lpath) != log_ram:
            os.unlink(lpath)
            os.symlink(log_ram, lpath)
    elif os.path.isdir(lpath):
        shutil.rmtree(lpath, ignore_errors=True)
        os.symlink(log_ram, lpath)
    elif not os.path.exists(lpath):
        os.symlink(log_ram, lpath)


def prune_old_logs(ram_root, max_age_s=86400):
    log_ram = os.path.join(ram_root, "log")
    if not os.path.isdir(log_ram):
        return
    cutoff = time.time() - max_age_s
    for root, dirs, files in os.walk(log_ram):
        for fn in files:
            p = os.path.join(root, fn)
            try:
                if os.path.getmtime(p) < cutoff:
                    os.unlink(p)
            except OSError:
                pass


def copy_tree_sd_to_ram(sd_sub, ram_sub, is_conversations=False, overwrite_existing=False):
    os.makedirs(ram_sub, exist_ok=True)
    if not os.path.isdir(sd_sub):
        return 0
    n = 0
    for root, dirs, files in os.walk(sd_sub):
        rel = os.path.relpath(root, sd_sub)
        dst_root = ram_sub if rel == "." else os.path.join(ram_sub, rel)
        os.makedirs(dst_root, exist_ok=True)
        for fn in files:
            if ".tmp." in fn:
                continue
            if is_conversations and (fn.endswith("-wal") or fn.endswith("-shm")):
                # Ne pas copier d'anciens -wal/-shm si le .db propre existe deja
                if os.path.exists(os.path.join(root, fn[:-4])):
                    continue
            src = os.path.join(root, fn)
            dst = os.path.join(dst_root, fn)
            if not overwrite_existing and os.path.exists(dst):
                continue
            # Copie atomique : un kill/timeout au milieu ne peut jamais tronquer une .db en RAM
            atomic_copy_file(src, dst)
            n += 1
    return n


def merge_dir_into_ram(real_dir, ram_sub):
    """Fusionne un dossier reel recree par agy (ex. brain/) vers ram_sub sans ecraser de fichier plus recent."""
    os.makedirs(ram_sub, exist_ok=True)
    n = 0
    for root, dirs, files in os.walk(real_dir):
        rel = os.path.relpath(root, real_dir)
        dst_root = ram_sub if rel == "." else os.path.join(ram_sub, rel)
        os.makedirs(dst_root, exist_ok=True)
        for fn in files:
            if ".tmp." in fn:
                continue
            src = os.path.join(root, fn)
            if not os.path.isfile(src):
                continue
            dst = os.path.join(dst_root, fn)
            try:
                if os.path.exists(dst) and os.path.getmtime(dst) >= os.path.getmtime(src):
                    continue
            except OSError:
                pass
            atomic_copy_file(src, dst)
            n += 1
    return n


def cmd_init(homes_dir, ram_dir, only_name=None):
    """Restaure SD -> RAM si un compte migre a perdu sa RAM (reboot). Quasi instantane si deja pret."""
    restored = 0
    for name in list_homes(homes_dir, only_name):
        cdir = cli_dir(homes_dir, name)
        sd_root = sd_backup_dir(homes_dir, name)
        ram_root = os.path.join(ram_dir, name)
        ready_flag = os.path.join(ram_root, ".ready")

        # Actif seulement pour les comptes deja migres (sd_root existe OU symlink vers ram_dir existe)
        is_migrated = os.path.isdir(sd_root) or any(
            os.path.islink(os.path.join(cdir, s)) for s in SYNC_SUBS
        )
        if not is_migrated:
            continue

        ensure_log_symlink(cdir, ram_root)

        ram_ready = os.path.exists(ready_flag)
        if ram_ready and all(
            os.path.isdir(os.path.join(ram_root, s))
            and os.path.islink(os.path.join(cdir, s))
            and os.path.realpath(os.path.join(cdir, s)) == os.path.realpath(os.path.join(ram_root, s))
            for s in SYNC_SUBS
        ):
            continue

        t0 = time.monotonic()
        os.makedirs(ram_root, exist_ok=True)
        total_files = 0
        repaired_links = 0
        for sub in SYNC_SUBS:
            ram_sub = os.path.join(ram_root, sub)
            sd_sub = os.path.join(sd_root, sub)
            # Ne JAMAIS ecraser un ram_sub deja pret (evite la boucle init 120s -> re-sync 710 dbs quand seul 1 symlink a saute)
            if not (ram_ready and os.path.isdir(ram_sub)):
                total_files += copy_tree_sd_to_ram(
                    sd_sub, ram_sub, is_conversations=(sub == "conversations"), overwrite_existing=False
                )
            link = os.path.join(cdir, sub)
            if os.path.islink(link):
                if os.path.realpath(link) != os.path.realpath(ram_sub):
                    os.unlink(link)
                    os.symlink(ram_sub, link)
                    repaired_links += 1
            elif os.path.isdir(link):
                # agy a recree un vrai dossier (ex. brain/) : fusionner vers RAM puis reposer le symlink si aucun FD ouvert
                if find_open_fds([link]):
                    log(f"init {name}/{sub}: vrai dossier encore ouvert par un processus, re-symlink differe")
                    continue
                total_files += merge_dir_into_ram(link, ram_sub)
                bak = link + ".relink-bak"
                if os.path.exists(bak):
                    shutil.rmtree(bak, ignore_errors=True)
                os.rename(link, bak)
                os.symlink(ram_sub, link)
                shutil.rmtree(bak, ignore_errors=True)
                repaired_links += 1
            elif not os.path.exists(link):
                os.symlink(ram_sub, link)
                repaired_links += 1
        if not ram_ready:
            with open(ready_flag, "w") as f:
                f.write(str(int(time.time())))
        restored += 1
        log(f"init {name}: {total_files} fichiers restaures/fusionnes, {repaired_links} lien(s) repare(s) en {(time.monotonic()-t0)*1000:.0f} ms")
    return {"ok": True, "restored": restored}


def file_sig(path):
    st = os.stat(path)
    sig = [st.st_mtime_ns, st.st_size]
    if path.endswith(".db"):
        wal = path + "-wal"
        if os.path.exists(wal):
            wst = os.stat(wal)
            sig.extend([wst.st_mtime_ns, wst.st_size])
    return sig


def cmd_sync(homes_dir, ram_dir, only_name=None):
    """Sauvegarde incrementale et atomique RAM -> SD. Ne supprime JAMAIS rien sur la SD."""
    stats = {"ok": True, "dbs": 0, "files": 0, "errors": [], "ramMB": 0}
    for name in list_homes(homes_dir, only_name):
        ram_root = os.path.join(ram_dir, name)
        ready_flag = os.path.join(ram_root, ".ready")
        if not os.path.exists(ready_flag):
            continue
        sd_root = sd_backup_dir(homes_dir, name)
        os.makedirs(sd_root, exist_ok=True)
        state_file = os.path.join(ram_root, ".sync_state.json")
        try:
            prev_state = json.load(open(state_file))
        except Exception:
            prev_state = {}
        new_state = dict(prev_state)

        # 1) conversations/ : sqlite3.backup atomique pour chaque .db modifiee
        ram_conv = os.path.join(ram_root, "conversations")
        sd_conv = os.path.join(sd_root, "conversations")
        if os.path.isdir(ram_conv):
            os.makedirs(sd_conv, exist_ok=True)
            for fn in sorted(os.listdir(ram_conv)):
                if fn.endswith("-wal") or fn.endswith("-shm") or ".tmp." in fn:
                    continue
                src = os.path.join(ram_conv, fn)
                if not os.path.isfile(src):
                    continue
                dst = os.path.join(sd_conv, fn)
                k = "c:" + fn
                try:
                    sig = file_sig(src)
                except OSError:
                    continue
                if prev_state.get(k) == sig and os.path.exists(dst):
                    continue
                try:
                    if fn.endswith(".db"):
                        atomic_sqlite_backup(src, dst)
                        stats["dbs"] += 1
                    else:
                        atomic_copy_file(src, dst)
                        stats["files"] += 1
                    new_state[k] = sig
                except Exception as e:
                    stats["errors"].append(f"{name}/{fn}: {e}")
                    log(f"sync err {name}/{fn}: {e}")

        # 2) brain/ : copie atomique incrementale (sans jamais effacer sur SD)
        ram_brain = os.path.join(ram_root, "brain")
        sd_brain = os.path.join(sd_root, "brain")
        if os.path.isdir(ram_brain):
            for root, dirs, files in os.walk(ram_brain):
                rel = os.path.relpath(root, ram_brain)
                dst_root = sd_brain if rel == "." else os.path.join(sd_brain, rel)
                for fn in files:
                    if ".tmp." in fn:
                        continue
                    src = os.path.join(root, fn)
                    if not os.path.isfile(src):
                        continue
                    dst = os.path.join(dst_root, fn)
                    rel_f = fn if rel == "." else os.path.join(rel, fn)
                    k = "b:" + rel_f
                    try:
                        sig = file_sig(src)
                    except OSError:
                        continue
                    if prev_state.get(k) == sig and os.path.exists(dst):
                        continue
                    try:
                        atomic_copy_file(src, dst)
                        stats["files"] += 1
                        new_state[k] = sig
                    except Exception as e:
                        stats["errors"].append(f"{name}/brain/{rel_f}: {e}")
                        log(f"sync err {name}/brain/{rel_f}: {e}")

        tmp_st = state_file + ".tmp"
        with open(tmp_st, "w") as f:
            json.dump(new_state, f)
        os.replace(tmp_st, state_file)
        with open(os.path.join(ram_root, ".last_sync"), "w") as f:
            f.write(str(int(time.time())))
        prune_old_logs(ram_root)

    stats["ramMB"] = dir_mb(ram_dir)
    if stats["ramMB"] > 2500:
        log(f"ALERTE RAM {ram_dir} = {stats['ramMB']} Mo (> 2500 Mo)")
    if stats["dbs"] or stats["files"]:
        log(f"sync ok: {stats['dbs']} db(s), {stats['files']} fichier(s), RAM={stats['ramMB']} Mo, err={len(stats['errors'])}")
    return stats


def cmd_migrate(homes_dir, ram_dir, only_name=None):
    """Migration initiale sure SD -> /dev/shm : refuse si des processus agy tiennent encore des fichiers ouverts."""
    migrated = []
    skipped = []
    for name in list_homes(homes_dir, only_name):
        cdir = cli_dir(homes_dir, name)
        ram_root = os.path.join(ram_dir, name)
        subs_to_check = [os.path.join(cdir, s) for s in SYNC_SUBS if os.path.isdir(os.path.join(cdir, s)) and not os.path.islink(os.path.join(cdir, s))]
        if not subs_to_check:
            ensure_log_symlink(cdir, ram_root)
            cmd_init(homes_dir, ram_dir, name)
            skipped.append({"home": name, "reason": "deja_migre"})
            continue

        busy = find_open_fds(subs_to_check)
        if busy:
            pids = sorted({b[0] for b in busy})
            log(f"migrate {name} REFUSE: processus ouverts sur conversations/brain -> PIDs {pids}")
            return {"ok": False, "error": "processus_actifs", "home": name, "pids": pids, "sample": busy[:5]}

        sd_root = sd_backup_dir(homes_dir, name)
        ram_root = os.path.join(ram_dir, name)
        os.makedirs(sd_root, exist_ok=True)
        os.makedirs(ram_root, exist_ok=True)

        # 1) Backup propre vers sd_root (SQLite Online Backup pour .db + copie pour brain)
        src_conv = os.path.join(cdir, "conversations")
        sd_conv = os.path.join(sd_root, "conversations")
        ram_conv = os.path.join(ram_root, "conversations")
        os.makedirs(sd_conv, exist_ok=True)
        os.makedirs(ram_conv, exist_ok=True)
        n_db = 0
        if os.path.isdir(src_conv):
            for fn in sorted(os.listdir(src_conv)):
                if fn.endswith("-wal") or fn.endswith("-shm") or ".tmp." in fn:
                    continue
                src = os.path.join(src_conv, fn)
                if not os.path.isfile(src):
                    continue
                if fn.endswith(".db"):
                    atomic_sqlite_backup(src, os.path.join(sd_conv, fn))
                    shutil.copy2(os.path.join(sd_conv, fn), os.path.join(ram_conv, fn))
                    n_db += 1
                else:
                    atomic_copy_file(src, os.path.join(sd_conv, fn))
                    shutil.copy2(os.path.join(sd_conv, fn), os.path.join(ram_conv, fn))

        src_brain = os.path.join(cdir, "brain")
        sd_brain = os.path.join(sd_root, "brain")
        ram_brain = os.path.join(ram_root, "brain")
        os.makedirs(sd_brain, exist_ok=True)
        os.makedirs(ram_brain, exist_ok=True)
        n_brain = 0
        if os.path.isdir(src_brain):
            for root, dirs, files in os.walk(src_brain):
                rel = os.path.relpath(root, src_brain)
                for fn in files:
                    if ".tmp." in fn:
                        continue
                    src = os.path.join(root, fn)
                    if not os.path.isfile(src):
                        continue
                    dst_sd = os.path.join(sd_brain, fn) if rel == "." else os.path.join(sd_brain, rel, fn)
                    dst_ram = os.path.join(ram_brain, fn) if rel == "." else os.path.join(ram_brain, rel, fn)
                    atomic_copy_file(src, dst_sd)
                    os.makedirs(os.path.dirname(dst_ram), exist_ok=True)
                    shutil.copy2(dst_sd, dst_ram)
                    n_brain += 1

        # 2) Controle d'integrite sur jusqu'a 5 plus grosses .db en RAM avant bascule
        dbs_ram = sorted(
            [os.path.join(ram_conv, f) for f in os.listdir(ram_conv) if f.endswith(".db")],
            key=lambda p: os.path.getsize(p),
            reverse=True,
        )[:5]
        for dbp in dbs_ram:
            con = sqlite3.connect(dbp)
            chk = con.execute("PRAGMA quick_check").fetchone()[0]
            con.close()
            if chk != "ok":
                raise RuntimeError(f"quick_check echec sur {dbp}: {chk}")

        # 3) Poser .ready + basculer les symlinks (les anciens dossiers sont remplaces apres sauvegarde dans sd_root)
        with open(os.path.join(ram_root, ".ready"), "w") as f:
            f.write(str(int(time.time())))

        # Re-verif FDs juste avant le swap
        busy2 = find_open_fds(subs_to_check)
        if busy2:
            pids = sorted({b[0] for b in busy2})
            return {"ok": False, "error": "processus_apparu_pendant_copie", "home": name, "pids": pids}

        for sub in SYNC_SUBS:
            orig = os.path.join(cdir, sub)
            target = os.path.join(ram_root, sub)
            bak = orig + ".pre-ram-bak"
            if os.path.exists(bak):
                shutil.rmtree(bak, ignore_errors=True)
            os.rename(orig, bak)
            os.symlink(target, orig)
            # La copie de reference est deja verifiee dans sd_root -> on peut supprimer bak pour ne pas doubler la SD
            shutil.rmtree(bak, ignore_errors=True)

        ensure_log_symlink(cdir, ram_root)
        # Initialiser l'etat sync pour que le prochain sync ne recopie pas tout inutilement
        cmd_sync(homes_dir, ram_dir, name)
        migrated.append({"home": name, "dbs": n_db, "brainFiles": n_brain, "ramMB": dir_mb(ram_root)})
        log(f"migrate {name} OK: {n_db} dbs, {n_brain} fichiers brain, RAM={dir_mb(ram_root)} Mo")

    return {"ok": True, "migrated": migrated, "skipped": skipped}


def dir_mb(path):
    if not os.path.isdir(path):
        return 0
    tot = 0
    for root, dirs, files in os.walk(path):
        for fn in files:
            try:
                tot += os.path.getsize(os.path.join(root, fn))
            except OSError:
                pass
    return round(tot / 1048576, 1)


def cmd_status(homes_dir, ram_dir):
    rows = []
    for name in list_homes(homes_dir):
        cdir = cli_dir(homes_dir, name)
        ram_root = os.path.join(ram_dir, name)
        sd_root = sd_backup_dir(homes_dir, name)
        last_sync = 0
        try:
            last_sync = int(open(os.path.join(ram_root, ".last_sync")).read().strip())
        except Exception:
            pass
        rows.append({
            "home": name,
            "inRam": all(os.path.islink(os.path.join(cdir, s)) for s in SYNC_SUBS) and os.path.exists(os.path.join(ram_root, ".ready")),
            "ramMB": dir_mb(ram_root),
            "sdBackupMB": dir_mb(sd_root),
            "lastSync": last_sync,
            "oauthOnSd": os.path.isfile(os.path.join(cdir, "antigravity-oauth-token")) and not os.path.islink(os.path.join(cdir, "antigravity-oauth-token")),
        })
    return {"ok": True, "ramDir": ram_dir, "totalRamMB": dir_mb(ram_dir), "homes": rows}


def all_init_ready(homes_dir, ram_dir, only_name=None):
    for name in list_homes(homes_dir, only_name):
        cdir = cli_dir(homes_dir, name)
        sd_root = sd_backup_dir(homes_dir, name)
        ram_root = os.path.join(ram_dir, name)
        is_migrated = os.path.isdir(sd_root) or any(
            os.path.islink(os.path.join(cdir, s)) for s in SYNC_SUBS
        )
        if not is_migrated:
            continue
        if not (
            os.path.exists(os.path.join(ram_root, ".ready"))
            and all(
                os.path.isdir(os.path.join(ram_root, s))
                and os.path.islink(os.path.join(cdir, s))
                and os.path.realpath(os.path.join(cdir, s)) == os.path.realpath(os.path.join(ram_root, s))
                for s in SYNC_SUBS + ("log",)
            )
        ):
            return False
    return True


def main():
    if len(sys.argv) < 4:
        sys.stderr.write("Usage: agy-ram-sync.py <init|sync|migrate|status> <googleHomesDir> <ramDir> [homeName]\n")
        sys.exit(2)
    cmd, homes_dir, ram_dir = sys.argv[1], sys.argv[2], sys.argv[3]
    only_name = sys.argv[4] if len(sys.argv) > 4 else None
    if cmd == "init" and all_init_ready(homes_dir, ram_dir, only_name):
        print(json.dumps({"ok": True, "restored": 0}))
        sys.exit(0)
    os.makedirs(os.path.dirname(LOCK_FILE), exist_ok=True)
    with open(LOCK_FILE, "w") as lf:
        fcntl.flock(lf, fcntl.LOCK_EX)
        if cmd == "init":
            res = cmd_init(homes_dir, ram_dir, only_name)
        elif cmd == "sync":
            res = cmd_sync(homes_dir, ram_dir, only_name)
        elif cmd == "migrate":
            res = cmd_migrate(homes_dir, ram_dir, only_name)
        elif cmd == "status":
            res = cmd_status(homes_dir, ram_dir)
        else:
            res = {"ok": False, "error": "commande inconnue: " + cmd}
    print(json.dumps(res))
    sys.exit(0 if res.get("ok") else 1)


if __name__ == "__main__":
    main()
