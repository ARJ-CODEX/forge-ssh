# FORGE SSH — Guide

Connection manager and `~/.ssh/config` editor for Linux. It edits
connection settings only — **passwords are never asked for, stored, or
written**. Use key-based authentication.

## What it does

- Loads `~/.ssh/config` (or another file you pick) and lists every Host
  with its user, hostname and port. Pattern hosts (`Host *`) are marked.
- Edit alias, HostName, User, Port, IdentityFile, ProxyJump,
  ForwardAgent, keepalive/timeout and host-key checking per host.
- Add, duplicate, rename and delete hosts; search the list. New hosts are
  inserted before `Host *` defaults and `Match` blocks so their own
  settings win (ssh uses the first value obtained). Deleting a host
  removes only the first of any duplicate blocks.
- **Copy ssh command** puts `ssh <alias>` on the clipboard.
- **Show effective config** runs `ssh -G <alias>` against the saved file
  so you see exactly what OpenSSH will use. It never connects.

## Safety

- Comments, `Match` blocks, `Include` lines and unknown options are
  preserved exactly (Include files are not followed or edited).
- ssh uses the *first* value of a repeated option; duplicates are flagged,
  and editing a key removes its later duplicates so the edit is real.
- Every save first writes a timestamped backup next to the config, then
  writes atomically with owner-only permissions (0600).
- If the file changed on disk since loading, saving is refused until you
  reload — no silent overwrites of another editor's work.
- Aliases and edited values are validated (single line, port range, no
  dash-leading HostName/ProxyJump), the structured editor only writes its
  known option list, and a `Password` line — or a line switching password
  authentication on, in any casing — is refused outright.
- Option names and enumerated values are case-insensitive in ssh_config,
  so existing lines such as `stricthostkeychecking no` or
  `ForwardAgent YES` are recognised and kept on save (written back in the
  standard spelling), never silently deleted.
- The raw config view is your own file verbatim: advanced directives you
  type there (for example `ProxyCommand` or `Match exec`) are preserved
  and OpenSSH will honour them. `Match exec` blocks are flagged in the
  header, and **Show effective config** asks before running `ssh -G`
  because OpenSSH executes `Match exec` commands while evaluating it.
- Line endings are normalised to LF on save; a symlinked config path is
  followed, so dotfiles setups keep working.
