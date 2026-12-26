# Backups

The Administrator downloads a full backup of the Bharapar SETU database from the portal, whenever they choose. Decided by the owner on 26 Dec 2026 (MASTER_SPEC P7).

Uploaded documents are not in the database. On the live site, document storage is not switched on yet, so the database is everything there is to back up.

## Taking a backup

1. Sign in as an Administrator, then open **Admin → Downloads → Full backup**.
2. Type a password of at least 12 characters, twice.
   - Write the password down somewhere safe, apart from the file: in a password manager, or on paper in the office.
   - The password is **not kept anywhere**. Without it, nobody can open the file, not even you.
3. Press **Download backup**. You get one file, `bharapar-setu-backup-YYYY-MM-DD.setubak`. It holds everything in the portal, locked with AES-256.
4. Keep the file somewhere safe that is not this computer alone: for example a USB drive kept in the office, or Google Drive or OneDrive. The file is locked, so storing it there is safe.

Each backup is recorded in the activity log, with who took it and how many records it holds. At most 5 can be taken an hour.

**How often:** at least once a week, and always before a big change or a new release. Delete files older than about 30 days. A backup is personal data, just like the database.

## Checking a backup opens

On a computer with this project:
```
cd backend
set BACKUP_PASSPHRASE=<the password for that file>
npm run restore -- "<path to the .setubak file>"
```
It lists what the file holds, collection by collection, and changes nothing.

## Restoring

Restoring the live database replaces everything entered since the backup was taken. **Always try it on a spare database first.**

1. Restore into a spare database and look at it:
   ```
   set BACKUP_PASSPHRASE=<the password for that file>
   set RESTORE_MONGODB_URI=mongodb://localhost:27017/SetuRestoreTest
   npm run restore -- "<file>" --restore
   ```
2. Only to replace the live database:
   - set `RESTORE_MONGODB_URI` to the live address;
   - set `BACKUP_MONGODB_URI` to the same address;
   - add `--replace-live`.

   The script refuses the live address without that flag.
3. Restart the backend on Render afterwards, so it rebuilds the indexes.

## From a computer (optional)

`npm run backup` makes the same locked copy from a computer. Before it can run, add these settings to `backend/.env`:
- `BACKUP_MONGODB_URI`: the live address;
- `BACKUP_PASSPHRASE`: at least 12 characters;
- `BACKUP_DIR` and `BACKUP_KEEP`: optional.

The copy is saved in `BACKUP_DIR`, and only the latest `BACKUP_KEEP` copies are kept. Windows Task Scheduler can run it daily, but only while the computer is on.

## Privacy

- Every backup holds every family's personal details, so it is always encrypted.
- If a family's data is deleted at their request, it is still in older backups until those files are deleted.
- See `docs/COMPLIANCE.md`.
