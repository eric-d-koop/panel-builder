# Questions

## Answered
1. **Auth vendor:** you didn't have a preference, so Clerk (free, organisations built in). Auth is one swap point (`Authenticate` in `apps/api/src/app.ts`), so changing later is cheap.
2. **File storage:** Neon (Postgres). No object-storage account. 10 MB upload limit, newest 20 exports kept per project.
3. **Door load:** default 0.25 A per door, editable per door in the editor. Drives three checks: fuse (2 A each), UPS output (5 A total), hub relay (1 A).
4. **Pixel-exact match to the reference sheets:** not required.

## Still open (I proceed with the default shown)
5. **Wire gauge / mixed-gauge check.** The data has no gauge. Default: skip. (The customer said no wire types/numbers, so this would be a hidden setting.)
6. **Duct choice for wires from endpoint columns.** Default keeps the prototype rule (the endpoint's own side). OK?
7. **Export title.** Hard-coded "Low Voltage Panel · On-Q EN4280". Should it come from a project name / enclosure field?
8. **Relay load model.** The checks assume a door's load flows through its Power + terminal from a fuse, and only counts against a hub relay if the door's relay contact is wired straight to it (in the reference project the hub switches a TRG signal, not the load). Is that how you wire strikes and maglocks?
