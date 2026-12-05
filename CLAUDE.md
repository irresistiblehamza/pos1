# Claude Code Project Rules

These rules apply to every task in this repository. Follow the user's latest instruction strictly.

## 1. Do only the requested task
- Make only the change explicitly requested by the user.
- Do not expand the task, add improvements, refactor, or fix unrelated issues.
- Do not investigate unrelated files or modules.
- If the requested change is unclear, ask one concise question instead of guessing.

## 2. Keep work small and scoped
- Prefer the smallest possible edit.
- Touch only the files explicitly named by the user or strictly necessary for the requested change.
- Do not create helper functions, abstractions, tests, documentation, or extra files unless requested or essential.
- Do not modify GET, PUT, schemas, database models, or other endpoints when the task is limited to POST.

## 3. No unnecessary investigation
- Do not perform broad audits or read the whole project.
- Search only for the exact function, route, or code section needed.
- Do not inspect unrelated schemas, routes, models, or history.
- If the exact target cannot be found quickly, stop and report what prevented the change.

## 4. No unrequested operations
Unless the user explicitly asks, do not:
- Create, update, or delete database records.
- Run API/manual integration tests that write data.
- Start, stop, kill, or restart servers or processes.
- Run database migrations, seed commands, or Prisma db push.
- Install, update, or remove packages.
- Change environment variables or configuration.
- Run broad test suites, builds, audits, or benchmarks.

## 5. Verification
- Run only the verification command requested by the user.
- If no verification command is specified, use the smallest relevant check and explain what it checks.
- Do not repeat a verification command unless the first run failed and a correction was made.
- Report the exact command and whether it passed or failed.

## 6. Stop conditions
- Stop immediately when the requested edit and its specified verification are complete.
- Do not continue exploring or suggest additional code changes.
- If blocked, stop and report the precise blocker. Do not try alternative approaches without permission.
- Never keep working silently for an extended period. If the task is taking longer than expected, stop and provide a short status report.

## 7. Required final report
Keep the report concise and include only:
1. Files changed.
2. Exact change made.
3. Verification command and result.
4. Any blocker, if applicable.

Do not claim a task is complete if the requested change or verification did not complete.

## 8. Priority
The user's latest task-specific instruction overrides these general rules. Safety and repository integrity take priority over speed.

## Windows PowerShell Compatibility

This project is developed on Windows using Claude Code and PowerShell.

1. All terminal commands must be compatible with Windows PowerShell 5.1 or newer.
2. Never use Bash-only syntax, including:
   - `<<<`
   - `<<EOF`
   - `$(...)` where it relies on Bash-specific behavior
   - Bash-specific variable syntax such as `$VAR` when not valid PowerShell syntax.
3. For multiline SQL or scripts, use PowerShell here-strings (`@' ... '@` or `@" ... "@`) and pipe them to the appropriate command when supported.
4. Use PowerShell-compatible commands for file operations, environment variables, paths, process inspection and database operations.
5. Use Windows paths or properly quoted paths containing spaces.
6. Before suggesting or executing a command, verify that its syntax is compatible with PowerShell.
7. Do not assume that a command copied from Linux, Bash, Git Bash or macOS will work in PowerShell.
8. For commands requiring a different shell, explicitly explain why and ask for approval before switching shells.
9. Never expose passwords, tokens, connection strings or other secrets in terminal output, logs or responses. Read credentials from existing environment configuration.
10. Do not change project shell configuration merely to work around an incompatible command.
