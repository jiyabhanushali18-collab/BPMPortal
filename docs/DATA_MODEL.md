# Data Model (simple version)

**Keep the current structure.** Do not redesign it. Add a field only when a step needs it.

## What exists today
- **Member:** a person who signs in (Google), with a role and a family ID.
- **FamilyMember:** a person in a household, stored by family ID (no login needed).
- **Application:** a request, pointing to a member and a family, with a status and step.
- **WorkflowStep:** one row per stage of an application.

## Small additions, when needed
| Needed for | Change |
|---|---|
| Edit/remove by anyone in the household | Nothing new. Check that the user's family ID matches |
| Head label by age | Nothing stored. Calculated from dates of birth |
| Staff roles | Replace the three roles with the five in the spec; only an Administrator can set them |
| Which student an application is for | Add a link from the application to the family member |
| Return for corrections | Add a locked flag and a reason note on the application |
| Invite by email | Add a small invitation record (email, family, expiry) |
| One person works on an application (spec §7.1.2) | On the application: who holds it (`HeldBy`, `HeldByName`), since when, when they last worked on it (`HeldActiveAt`), and when they were reminded (`ReleaseWarnedAt`). Two settings: quiet days and the most one person holds |

## Later, only if needed
Audit history, policy settings, documents, payments, notifications. Add each when its step starts.
