# Safe code change

1. Read the target files, callers, and existing conventions before writing code.
2. Write down the smallest change that satisfies the request and avoid unrelated edits.
3. Check edge cases, input validation, error handling, and secret hygiene.
4. Apply focused edits matching the repository style.
5. Run the relevant tests, linter, or build check and inspect actual output.
6. Report: what changed (file and behavior), exact checks run and pass/fail status, and anything left unverified or risky.
