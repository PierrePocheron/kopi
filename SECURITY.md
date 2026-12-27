# Security policy

Kopi reads the clipboard of the desktop session, so security reports are taken seriously.

## Supported versions

Only the latest commit on the default branch is supported. There is no tagged release yet. The only GNOME Shell version Kopi is tested on is 48.

## Reporting a vulnerability

Please report vulnerabilities privately, not in a public issue.

Use GitHub's private vulnerability reporting: open the **Security** tab of the repository, then **Report a vulnerability**. The repository address is `https://github.com/PierrePocheron/kopi`.

<!-- TODO(maintainer): add a contact e-mail address here if private reporting is not enabled. -->

Please include the GNOME Shell version, the steps to reproduce, and what an attacker gains. Use made-up clipboard content in your report, never real secrets.

## Scope

In scope: anything in `extension/` that exposes clipboard content (to disk, logs, other processes, or the screen while locked), keeps it after Kopi is disabled or uninstalled outside the known limits, bypasses the password-manager hint, or can be triggered by hostile clipboard content (text, PNG).

Known limits are listed in the [Security model](README.md#-security-model) of the README and are not vulnerabilities by themselves.
