# SIMARSIP Security Specification (Phase 0)

## 1. Data Invariants
1. **Unverified & Pending Users**: A user whose account `status` is `'pending'` or `'disabled'` (or whose Firebase email is unverified) cannot read or write correspondence, archives, documents, dispositions, or system configuration.
2. **No Self-Privilege Escalation**: During registration (`users/{uid}` create), a non-bootstrap user can only register with `role == 'viewer'` and `status == 'pending'`. Only a verified `super_admin` can approve users or change `role` / `status` / `allowedUnitIds`.
3. **Confidentiality Enforcement**: Records marked `isRestrictedConfidential == true` (`rahasia` or `sangat_rahasia`) can only be read by `super_admin`, `admin_persuratan`, `pimpinan`, or the original creator. `operator` and `viewer` roles are blocked at the Firestore rules layer.
4. **Unit Isolation for Viewers**: Users with `role == 'viewer'` can only read archives and documents belonging to their assigned `unitId` or `allowedUnitIds`.
5. **PII Isolation**: User email and phone reside exclusively in `users/{uid}` (readable only by owner or `super_admin`), never in `user_directory/{uid}`.
6. **Immutable Audit Trail**: `audit_logs` cannot be updated or deleted by any user, including `super_admin`.
7. **Server-Validated Timestamps & Identity**: `createdAt` / `updatedAt` must match `request.time`; `createdByUid` / `actorUid` must match `request.auth.uid`.
8. **Path Variable Hardening**: Every single-document operation validates `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).

## 2. Dirty Dozen Attack Payloads (Expected: PERMISSION_DENIED)
1. **Self-Admin Escalation on Create**: Non-bootstrap user creates `users/{uid}` with `role: "super_admin", status: "active"`.
2. **Ghost Field Injection (Shadow Update)**: Operator updates `archives/{id}` with extra field `isAdminBypass: true`.
3. **Confidentiality Breach Read**: Viewer attempts `get` on `archives/{id}` where `isRestrictedConfidential == true`.
4. **Cross-Unit Viewer Read**: Viewer assigned to `unit-a` attempts `get` on `archives/{id}` belonging to `unit-b`.
5. **PII Scraping**: Operator attempts `get` or `list` on `users/{otherUid}` containing another user's email/phone.
6. **Audit Log Tampering**: Super Admin attempts `update` or `delete` on `audit_logs/{id}`.
7. **Timestamp Forgery**: Operator creates `archives/{id}` with backdated client `createdAt`.
8. **Identity Spoofing**: Operator creates `archives/{id}` with `createdByUid: "another-uid"`.
9. **Path ID Poisoning**: Attacker creates `archives/../../../etc/passwd` or 500-char ID.
10. **Pending User Data Read**: Unapproved user (`status == "pending"`) attempts `list` on `archives`.
11. **Disposition Hijack**: Viewer attempts to update `dispositions/{id}` assigned to another user.
12. **Settings Takeover**: Operator attempts to overwrite `system_settings/main`.
