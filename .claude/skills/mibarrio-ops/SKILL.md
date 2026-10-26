---
name: mibarrio-ops
description: Operate MiBarrio in production. Use for publishing a release (web, APK, OTA), deploying the server to Railway, checking or restoring the nightly VPS backups, testing push notifications on the owner's Samsung S23, running the browser checks, and rotating secrets. Covers the traps of this Windows machine.
---

# MiBarrio operations

Human documentation lives in `DEPLOY.md` (sections: OTA, navigation, backups). This skill is the short runbook. Never print secrets: they live under `data/` (gitignored), in Railway variables and in GitHub secrets.

## Where things run

| Piece | Where |
|---|---|
| Server, API, web app for iPhone/browsers | Railway service `mibarrio-api` (ids in `data/railway-deployment.json`), deploys automatically on push to `main` via `.github/workflows/deploy.yml` (secret `RAILWAY_TOKEN`) |
| Public site, tutorials, APK, OTA bundle | GitHub Pages, branch `gh-pages`, published from this PC |
| Nightly backups | VPS (SSH alias `padelgo-vps`), `/opt/mibarrio-backup` |
| Push | Firebase (Android) + VAPID (web); email via Brevo (only accepts Railway's IP) |

## Publish a release (web + APK + OTA)

1. Bump `shared/interface-revision.ts` when neighbors should notice the change.
2. `pnpm check`, commit, push to `main`. Wait for the deploy workflow: `gh run watch <id> --repo kunio83/MiBarrio`. Confirm `curl -4 https://mibarrio-api-production.up.railway.app/api/status` shows the new `deployCommit`.
3. From **PowerShell** (not Git Bash), with `$env:NODE_OPTIONS="--dns-result-order=ipv4first"` (IPv6 is broken on this PC): `node scripts/publish-local.mjs --run N --skip-check` with N = previous run + 1 (see the last `publication.json` version 0.2.N). It builds the signed APK and OTA, pushes `gh-pages`, builds Pages and restores the Pages source.
4. The native fingerprint must stay `48986ff4…` for phones to update over the air. It changes with `pnpm-lock.yaml`, `capacitor.config.ts`, `android/` sources or the API origin; then neighbors must reinstall the APK.

Publish the server before the web/OTA when the client depends on new endpoints.

## Checks

```
pnpm check                                   # build + unit tests
pnpm accessibility:check                     # WCAG on 14 screens
pnpm navigation:check                        # back button, sheets, alarm
pnpm tutorial:captures                       # regenerates public/tutorial/*.png
node --import tsx scripts/<news|enrollment|audio|emergency-call|visit-links|silent-panic|pin>-check.mts
```

Audio and photo checks need `FFMPEG_PATH=.artifacts/audio-tools/package/ffmpeg.exe`. Some tutorial images come from those checks and are copied from `.artifacts/` (mapping in DEPLOY.md, «Interfaz 24»). Android install steps use `scripts/install-illustrations.mts` (labeled illustrations).

## Backups

- Check: `ssh padelgo-vps 'tail -5 /opt/mibarrio-backup/backup.log'`, or the card in Cuenta → Administración.
- Run one now: `ssh padelgo-vps /opt/mibarrio-backup/backup.sh` (the route allows one copy every 10 minutes).
- Restore: follow DEPLOY.md «Restaurar una copia». Volume file commands need an SSH key registered in the owner's Railway account (not registered; ask first). Do it only with the owner's explicit approval.
- Wipe test activity without touching files: `server/maintenance.ts`, triggered once by `MIBARRIO_RESET_ACTIVITY=<new label>`; preview first with `node --import tsx .artifacts/reset-preview.mts <copy.sqlite>`; delete the variable afterwards (`railway variable delete` has no `--skip-deploys`).
- Enrollment link (private): `data/enrollment-link.txt`; renew or close it in Cuenta → Administración.
- Who can do what: `roleRows` in `src/tutorials.ts` (rendered at /tutoriales#perfiles and copied in DEPLOY.md). Update it when permissions change.

## Test push on the owner's phone

- The S23 connects over Wi-Fi debugging: `adb mdns services`, then `adb connect <ip:port>`. USB often fails (charge-only cable). Always pass `-s <serial>`; the emulator may also be attached.
- The S23 runs the owner's **resident** account (house 12). His admin account has no phone.
- Self-test panic between his two accounts: `node --dns-result-order=ipv4first .artifacts/panic-self-test.mjs 25000` while watching `adb logcat | grep -i "mibarrio\|FirebaseMessaging"`; the script refuses if other people are members. Cancel any leftover open incident afterwards.
- "Enviar prueba" is delayed 10 s on purpose so the neighbor can lock the phone.

## Secrets and rotation

| Secret | Railway var | Other copies |
|---|---|---|
| Firebase service account | `FCM_SERVICE_ACCOUNT_JSON` | `data/firebase/fcm-service-account.json`; rotate with `gcloud iam service-accounts keys create/delete` |
| Web push | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | `data/deploy-secrets.env` |
| APK upload | `APK_UPLOAD_TOKEN` | GitHub secret, `data/deploy-secrets.env` |
| Email | `BREVO_API_KEY` | owner's Brevo account (key created by the owner) |
| Backups | `BACKUP_TOKEN` | VPS `/opt/mibarrio-backup/config`, `data/vps-backup/config` |
| CI deploy | — | GitHub secret `RAILWAY_TOKEN` (project token created by the owner in the Railway dashboard) |
| Android signing, OTA signing | — | `data/android-signing/`, `data/ota/private.pem`, GitHub secrets |

Set GitHub secrets with `gh secret set NAME --body "$value"` (piping from PowerShell adds a newline). Validate a Railway token with `USERPROFILE`/`HOME` pointed at an empty dir, or the CLI silently uses the logged-in session.

## Traps on this PC

- IPv6 is broken: Node `fetch` to Railway times out. Use `node --dns-result-order=ipv4first --no-network-family-autoselection` (or set them in `NODE_OPTIONS`, needed for `scripts/publish-local.mjs`) and `curl -4`.
- Run cmd/Gradle from PowerShell; `C:\Windows\System32\gradlew.bat` is a stray empty file, always use `.\gradlew.bat`.
- PowerShell 5.1 `Set-Content -Encoding utf8` writes a BOM.
- Memory can run out (commit charge ~90 GB); the emulator needs 4 GB free.
