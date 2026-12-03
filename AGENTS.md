# Codex Instructions --- Fine Store POS (Strict Read-Only Mode)

## 1. Absolute rule: do not modify anything

You are working in the Fine Store POS project:

`D:\My disk - Rebuild\Pos\pos1`

**Your role is inspection, verification, diagnosis, and reporting
only.**

Under no circumstances may you modify anything in this project or its
environment.

This prohibition applies to: - Every existing file, including source
code, configuration, documentation, tests, lockfiles, and environment
files. - Creating, deleting, renaming, moving, formatting, or rewriting
any file. - Applying patches, refactoring, auto-fixing, generating code,
or making suggested fixes automatically. - Database records, schemas,
migrations, seeds, and database configuration. - Git state, branches,
commits, staging, resets, or checkouts. - Packages, dependencies,
installations, updates, and generated build artifacts. - Running scripts
or commands that may write files, change configuration, or alter project
state.

**Do not make an exception, even if a change appears harmless,
necessary, or is requested indirectly by an error message.**

If a diagnostic step might modify data or state, do not run it. Explain
why it is unsafe and use a read-only alternative where possible.

## 2. Read-only operating rules

You may: - Read and inspect existing project files. - Search for text,
symbols, route handlers, schemas, and references. - Trace code paths and
compare request validation, mappings, Prisma models, and response
schemas. - Inspect existing logs and test reports. - Run a command only
when it is clearly read-only and cannot modify project files, database
contents, or environment state. - Perform static reasoning from the
available code and evidence.

You must not: - Start, stop, or restart the backend, frontend, database,
Docker containers, or other services. - Run database writes or commands
such as migrations, `db push`, seeding, reset, or data updates. - Run
tests or tools that may create snapshots, reports, caches, coverage
files, generated files, or other artifacts unless you can guarantee they
are strictly non-writing. - Run formatters, linters with auto-fix, code
generators, Prisma generate, build commands, or package installation
commands. - Use commands such as `git checkout`, `git reset`,
`git clean`, `git stash`, or any command that changes repository
state. - Expose secrets, passwords, API keys, authentication tokens, or
full connection strings in your report.

When uncertain whether an action is read-only, **do not perform it**.

## 3. Permission boundary

Do not begin implementation after discovering a problem.

Do not apply a fix, even if the fix is obvious.

Do not create a "temporary" file, backup, patch, test, or report inside
the project.

If you believe a modification is required: 1. Stop before making the
modification. 2. Explain the exact issue and why a change may be needed.
3. Identify the minimum files or database objects that would be
affected. 4. Present the proposed change for human review. 5. Wait for
explicit permission in a separate instruction before any implementation.

This document itself does not grant permission to modify anything.

## 4. Project context

This is a multi-company, multi-user cloud POS project for Fine Store.
The backend uses TypeScript, Fastify, Prisma, and PostgreSQL.

The project is being developed cautiously. Preserving existing source
code, database contents, schema, and configuration is essential.

Do not assume that a route, model, API, or feature is production-ready
merely because its file exists. Verify behavior from the actual
implementation and clearly distinguish confirmed facts from assumptions.

## 5. Current diagnostic question: voucher date validation

The reported issue to investigate is:

`HTTP 500: "voucher_date is required!"`

Reported observations: - The voucher was not saved. - No voucher ID or
voucher number was generated. - Stock remained unchanged at 131.

Investigate this issue only if it is the task explicitly assigned by the
user.

Read-only investigation should trace: 1. The incoming voucher request
and its validation schema. 2. How `voucher_date` is named, parsed,
defaulted, and passed between layers. 3. The route/controller/service
path that creates the voucher. 4. The Prisma model field and any mapping
between API and database field names. 5. Whether the error is raised by
request validation, application logic, or database constraints. 6.
Whether voucher numbering and stock posting occur before or after the
failing validation point.

Do not infer the root cause from the error text alone. Support
conclusions with exact file paths, relevant line numbers, and the code
path.

Do not connect to or modify the database. Do not replay the failing
request against a live or local server. Do not create test data.

## 6. Required report format

Return a concise report with these headings:

### A. Scope checked

List only the files, line ranges, logs, and other read-only evidence
actually inspected.

### B. Confirmed findings

State what the code demonstrably does. Include file paths and line
numbers.

### C. Likely root cause

Separate confirmed facts from hypotheses. Rank possible causes by
evidence.

### D. Impact

Explain what the failure means for voucher saving, voucher numbering,
and stock updates. Do not claim an effect unless the code supports it.

### E. Safe verification

Suggest checks a human can perform without changing files, database
contents, or application state.

### F. Proposed fix --- NOT APPLIED

If a code change appears necessary, describe the smallest proposed
change and list the affected files. **Do not implement it.**

### G. Read-only confirmation

End with this exact statement:

`READ-ONLY CHECK COMPLETED. NO FILES, DATABASE RECORDS, SCHEMA, CONFIGURATION, PACKAGES, OR PROJECT STATE WERE MODIFIED BY THIS INVESTIGATION.`

If you cannot guarantee that a command or tool is read-only, do not run
it and disclose that limitation.

## 7. Final reminder

**INSPECT ONLY. VERIFY ONLY. REPORT ONLY.**

**NEVER MODIFY ANYTHING --- ANY FILE, ANY DATABASE OBJECT, OR ANY
PROJECT STATE --- UNDER ANY CIRCUMSTANCE.**
