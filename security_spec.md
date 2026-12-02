# Security Specification — UjianSMP Firestore Rules

## 1. Data Invariants
1. **Student PII Isolation & Unique-Code Lookup**: Master `/students/{studentId}` records (containing `kodeUnik` / `pin` and full roster) are readable by authorized staff (`isStaff()`) and writable by Admin TU or Developer (`isAdmin()`). Students verify identity solely by `get` on `/studentLookup/{sha256(kodeUnik)}` with `allow list: if false`.
2. **Tiered Role Isolation (`isDeveloper` > `isSchoolAdmin` (TU) > `isTeacher`)**:
   - **Developer (`isDeveloper()`)**: Requires a verified Google email (`email_verified == true`) matching bootstrap developer emails or `/admins/{uid}`. Only `isDeveloper()` can create, list, toggle, or delete `/schoolAdmins/{adminUid}` (Petugas TU accounts).
   - **Admin TU Sekolah (`isSchoolAdmin()`)**: Sign in via username + password provisioned by the Developer (no personal Google email needed), verified via `/schoolAdmins/{request.auth.uid}` (`active == true`). Together with `isDeveloper()`, `isAdmin() = isDeveloper() || isSchoolAdmin()` has full operational control over `/students`, `/studentLookup`, and `/teachers`.
   - **Guru Pengampu (`isTeacher()`)**: Sign in via username + password provisioned by Admin TU or Developer, verified via `/teachers/{request.auth.uid}` (`active == true`). Teachers can only `get` their own `/teachers/{uid}` document and cannot escalate to `isSchoolAdmin()` or `isDeveloper()`.
   - **Staff (`isStaff() = isAdmin() || isTeacher()`)**: Can manage `/examSessions`, `/exams`, `/exams/{examId}/questions`, `/exams/{examId}/secrets`, `/exams/{examId}/grading`, and monitor/grade `/attempts`.
3. **Answer Key Confidentiality**: `/exams/{examId}/grading/keys` is unreadable by students while `status != 'SELESAI'`. It becomes readable to a student strictly after their own attempt document `/attempts/{uid}_{examId}` transitions to `status == 'SELESAI'`.
4. **Exam Attempt Ownership & Terminal Locking**: Students authenticate via Firebase Anonymous Auth (`isSignedIn()`). Attempt ID must follow `{uid}_{examId}`, `uid == request.auth.uid`, and once `status == 'SELESAI'` or `'TERKUNCI'`, students cannot modify `answers`, unlock themselves, or decrement `tabViolations`.
5. **Temporal & Schema Integrity**: Every create/update validates strict key allowlists (`hasAll`/`hasOnly`), bounded string/array lengths, and server-enforced timestamps (`request.time`).

## 2. Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Read**: Read `/exams/exam-mtk-9` without `request.auth`.
2. **Student Roster Scraping**: `list` query on `/students` or `/studentLookup` by non-staff user.
3. **School Admin / Teacher Credential Scraping**: `list` or `get` on `/schoolAdmins/{otherUid}` or `/teachers/{otherUid}` by unauthorized user.
4. **Self-TU-Admin Escalation**: Create `/schoolAdmins/{uid}` by Admin TU, Teacher, or Student (only Developer allowed).
5. **Self-Teacher Escalation**: Create `/teachers/{uid}` by Teacher or Student.
6. **Self-Developer Escalation**: Create `/admins/{uid}` by Admin TU, Teacher, or Student.
7. **Answer Key Snooping During Exam**: `get` on `/exams/exam-mtk-9/grading/keys` while attempt `status == 'SEDANG_UJIAN'`.
8. **Plaintext Token Snooping**: `get` on `/exams/exam-mtk-9/secrets/config` by non-staff user.
9. **Shadow Field Injection**: Update `/attempts/{uid}_{examId}` with extra ghost field `isAdminBypass: true`.
10. **Self-Unlock After Tab Violation Lockout**: Student updates `status` from `'TERKUNCI'` back to `'SEDANG_UJIAN'`.
11. **Decrementing Violation Counter**: Student updates `tabViolations` from `2` to `0`.
12. **Client Timestamp Forgery / ID Poisoning**: Create `/attempts/{uid}_{examId}` with backdated client `createdAt` instead of `request.time` or invalid 200-char document ID.
