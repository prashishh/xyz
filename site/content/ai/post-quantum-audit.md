---
title: "Are You Post-Quantum Safe? Here Is How to Check"
date: 2026-12-04T00:00:00Z
author: Prashish
tags:
  - ai
  - security
  - agents
description: "prompts to check and upgrade your post-quantum protection"
article_kind: Technical
---
The [NSA recommended](https://www.nsa.gov/Press-Room/Press-Releases-Statements/Press-Release-View/Article/4662430/nsa-advises-immediate-transition-to-post-quantum-cryptography-to-protect-nation/) an immediate switch to post-quantum cryptography for operators of US national security systems on 2 December, after AI companies [disclosed findings](https://www.cisa.gov/news-events/news/joint-statement-recent-advances-cryptographic-and-cybersecurity-capabilities) that affect some of the cryptography we currently use. This was [endorsed](https://www.anthropic.com/news/joint-statement-post-quantum-cryptography) by Amazon, Apple, Google, Microsoft, OpenAI, Anthropic and more. [Chrome](https://blog.google/security/keeping-https-connections-safe-in-chrome/) will no longer trust P-256 CAs from 15 March 2027.

The risk is called ["harvest now, decrypt later"](https://www.openssh.org/pq.html). Someone can record your encrypted traffic today and read it years from now, once quantum computers break the way your devices agreed on a secret key when the connection started.

The fix is to protect that key exchange with two methods at the same time, the older one everyone trusts and a newer quantum-resistant one called ML-KEM. An attacker would have to break both, which is why this combination [is still considered safe](https://blog.cloudflare.com/pq-is-still-safe) even if one of them fails.

Browsers, Signal, iMessage, Cloudflare and OpenSSH already do this by default, but macOS SSH, older Linux servers, Docker images and the connection between a CDN and your own server can still quietly fall back to the older method alone.

Below are prompts that you can copy into your AI coding agent (Claude Code, Codex, Gemini CLI or Cursor):

---

## Quick check

To test your SSH and a website without a full audit, run these:

```bash
# SSH (stops before login): look for mlkem768x25519-sha256 or sntrup761x25519-sha512
ssh -v -N -o BatchMode=yes -o PreferredAuthentications=none you@yourserver 2>&1 | grep 'kex: algorithm'

# Website (needs OpenSSL 3.5+): look for X25519MLKEM768
openssl s_client -connect yoursite.com:443 -servername yoursite.com </dev/null 2>/dev/null | grep -i 'group'
```

On a Mac, the second command needs Homebrew's OpenSSL (`brew install openssl@3`). To check your browser, open [pq.cloudflareresearch.com](https://pq.cloudflareresearch.com).

---

## The prompts

### 1. Audit only, changes nothing

<div class="prompt-box">

````text
Check whether my computer, and the servers I can reach from it, are protected against "harvest now, decrypt later": encrypted traffic recorded today and decrypted once its key exchange is broken. Facts here change weekly, so search for anything newer than December 2026 before advising.

Rules
- Read-only. Don't change, install, restart or log in to anything. Never print secrets.
- Before contacting any host, list the hosts and wait for my OK.
- Prove it. Report the algorithm each connection actually negotiated, not version numbers. Mark each finding tested, inferred or not checked.
- No terminal? Ask what I use and give me one command at a time.

Check
1. SSH: the client's effective key exchange order (`ssh -G <host>`), then a handshake to each host that stops before login: `ssh -v -N -o BatchMode=yes -o PreferredAuthentications=none -o ControlPath=none <host> 2>&1 | grep 'kex: algorithm'`. Pass is mlkem768x25519-sha256 or sntrup761x25519-sha512. Traps: macOS /etc/ssh/crypto.conf puts a classical algorithm first, and Windows' built-in ssh.exe may lack post-quantum support.
2. Websites and APIs I run: the negotiated TLS group, using OpenSSL 3.5+ (pass is X25519MLKEM768). Test the CDN-to-origin hop separately. Look for config lines that pin old curves (ssl_ecdh_curve and similar) and any ECDSA P-256 CA in the certificate chain (Chrome distrusts them from 15 March 2027).
3. Outbound HTTPS from each runtime and container (curl, Python, Node, PHP): the TLS library in use, and a request to https://cloudflare.com/cdn-cgi/trace (pass is kex=X25519MLKEM768). Traps: Ubuntu 24.04 and Debian 12 ship OpenSSL 3.0, and containers bring their own.
4. VPN and tunnels: Tailscale 1.106+ on both peers, a WireGuard pre-shared key, cloudflared with --post-quantum.
5. Databases and other cross-host traffic: TLS on, and the negotiated group (Postgres 18 defaults to classical).
6. Encrypted files and keys: age recipients (age1pq1 is post-quantum), GPG and SSH key types. Flag RSA under 3072 bits and P-256.

Don't flag disk encryption or AES-256 data, which are fine. Don't suggest post-quantum-only on public sites, because older clients will break.

Report
- A summary for a non-technical reader: a one-line verdict, counts, and the top 3 fixes with what an attacker could read and how long each takes.
- A table: Where | Layer | ✅ / ❌ / ⚠️ / ⚪ | Evidence | Fix | Effort.
- Each fix as exact commands marked NOT RUN, with how to verify it and what could break.
````

</div>

### 2. Audit, then ask before each fix

<div class="prompt-box">

````text
Check whether my computer, and the servers I can reach from it, are protected against "harvest now, decrypt later": encrypted traffic recorded today and decrypted once its key exchange is broken. Then help me fix what isn't. Facts here change weekly, so search for anything newer than December 2026 before advising.

Rules
- Audit first, read-only. Before contacting any host, list the hosts and wait for my OK. Never print secrets.
- Prove it. Report the algorithm each connection actually negotiated, not version numbers. Mark each finding tested, inferred or not checked.
- Then propose fixes one at a time, safest first. For each, say what it changes, why, and what could break, and wait for my "yes" before running it.
- For every change: back up the file, validate the config (sshd -t, nginx -t or the tool's own check), apply, then re-run the test. If the test fails, restore the backup.
- SSH server changes: keep the current session open, reload, and confirm a new session works before closing the old one.
- Ask separately, with a warning, before any OS upgrade, container rebuild, key deletion or post-quantum-only setting on a public endpoint.

Check
1. SSH: the client's effective key exchange order (`ssh -G <host>`), then a handshake to each host that stops before login: `ssh -v -N -o BatchMode=yes -o PreferredAuthentications=none -o ControlPath=none <host> 2>&1 | grep 'kex: algorithm'`. Pass is mlkem768x25519-sha256 or sntrup761x25519-sha512. Traps: macOS /etc/ssh/crypto.conf puts a classical algorithm first, and Windows' built-in ssh.exe may lack post-quantum support.
2. Websites and APIs I run: the negotiated TLS group, using OpenSSL 3.5+ (pass is X25519MLKEM768). Test the CDN-to-origin hop separately. Look for config lines that pin old curves (ssl_ecdh_curve and similar) and any ECDSA P-256 CA in the certificate chain (Chrome distrusts them from 15 March 2027).
3. Outbound HTTPS from each runtime and container (curl, Python, Node, PHP): the TLS library in use, and a request to https://cloudflare.com/cdn-cgi/trace (pass is kex=X25519MLKEM768). Traps: Ubuntu 24.04 and Debian 12 ship OpenSSL 3.0, and containers bring their own.
4. VPN and tunnels: Tailscale 1.106+ on both peers, a WireGuard pre-shared key, cloudflared with --post-quantum.
5. Databases and other cross-host traffic: TLS on, and the negotiated group (Postgres 18 defaults to classical).
6. Encrypted files and keys: age recipients (age1pq1 is post-quantum), GPG and SSH key types. Flag RSA under 3072 bits and P-256.

Don't touch disk encryption or AES-256 data, which are fine. Keep a classical fallback on public sites, because older clients will break without it.

Report
- Before fixing: a summary for a non-technical reader (verdict, counts, top 3 fixes with what an attacker could read and the effort) and a table: Where | Layer | ✅ / ❌ / ⚠️ / ⚪ | Evidence | Fix | Effort.
- At the end: the same table with a Before and After column, every file you changed with its backup path, and what's still left to do.
````

</div>

### 3. Audit and fix the safe things

<div class="prompt-box">

````text
Check whether my computer and the servers in my SSH config are protected against "harvest now, decrypt later": encrypted traffic recorded today and decrypted once its key exchange is broken. Then fix what is safe to fix without asking me. Facts here change weekly, so search for anything newer than December 2026 before acting.

Rules
- Scope: this computer and the hosts in my SSH config. Nothing else. Never print secrets.
- Prove it. Report the algorithm each connection actually negotiated, not version numbers. Mark each finding tested, inferred or not checked.
- Fix without asking only reversible config changes that have a validation command, for example: SSH client and server KexAlgorithms, removing pinned curves in nginx/Apache/HAProxy/Postgres, adding --post-quantum to cloudflared after a test run.
- For every change: back up the file with a .bak-pq suffix, validate (sshd -t, nginx -t or the tool's own check), apply, then re-run the test. If validation or the test fails, restore the backup at once.
- SSH server changes: before reloading, schedule an automatic restore of the backup in 5 minutes. Keep the current session open, reload, open a new session, and cancel the restore only if the new session works.
- Don't do these. List them as next steps instead: OS or major package upgrades, container rebuilds or redeploys, certificate reissue, generating or deleting keys, re-encrypting files, and post-quantum-only settings on public endpoints.

Check
1. SSH: the client's effective key exchange order (`ssh -G <host>`), then a handshake to each host that stops before login: `ssh -v -N -o BatchMode=yes -o PreferredAuthentications=none -o ControlPath=none <host> 2>&1 | grep 'kex: algorithm'`. Pass is mlkem768x25519-sha256 or sntrup761x25519-sha512. Traps: macOS /etc/ssh/crypto.conf puts a classical algorithm first, and Windows' built-in ssh.exe may lack post-quantum support.
2. Websites and APIs I run: the negotiated TLS group, using OpenSSL 3.5+ (pass is X25519MLKEM768). Test the CDN-to-origin hop separately. Look for config lines that pin old curves (ssl_ecdh_curve and similar) and any ECDSA P-256 CA in the certificate chain (Chrome distrusts them from 15 March 2027).
3. Outbound HTTPS from each runtime and container (curl, Python, Node, PHP): the TLS library in use, and a request to https://cloudflare.com/cdn-cgi/trace (pass is kex=X25519MLKEM768). Traps: Ubuntu 24.04 and Debian 12 ship OpenSSL 3.0, and containers bring their own.
4. VPN and tunnels: Tailscale 1.106+ on both peers, a WireGuard pre-shared key, cloudflared with --post-quantum.
5. Databases and other cross-host traffic: TLS on, and the negotiated group (Postgres 18 defaults to classical).
6. Encrypted files and keys: age recipients (age1pq1 is post-quantum), GPG and SSH key types. Flag RSA under 3072 bits and P-256.

Don't touch disk encryption or AES-256 data, which are fine. Keep a classical fallback on public sites, because older clients will break without it.

Report
- A summary for a non-technical reader: a one-line verdict, what you fixed, and the top 3 things left with what an attacker could read and the effort.
- A table: Where | Layer | Before | After | Evidence | Change made.
- Every file you changed, its backup path and the one command that undoes it.
- Next steps you didn't take, with the exact commands.
````

</div>

---

## Sample result from the prompts

> **Verdict:** Your public website is protected through Cloudflare, but SSH from your laptop, one server and your API use classical key exchange, so recordings of that traffic could be read later.
>
> **Counts:** 3 protected · 5 not protected · 2 conditional · 2 not checked
>
> **Top fixes**
> 1. **Laptop SSH** prefers a classical algorithm because of Apple's default config. An attacker recording your admin sessions could read them later. Add one line to `~/.ssh/config`. *Minutes.*
> 2. **api.example.com** pins `ssl_ecdh_curve X25519` in nginx, so every API call is classical. Remove the line and reload. *Minutes.*
> 3. **web-2** runs OpenSSH 8.9 with no post-quantum key exchange. Upgrade to Ubuntu 26.04. *Hours.*
>
> **Already fine:** disk encryption, web-1's SSH, and visitors reaching your site through Cloudflare.

| Where | Layer | Status | Evidence | Fix | Effort |
|---|---|---|---|---|---|
| Laptop (macOS) | SSH client | ❌ | `ecdh-sha2-nistp256` (tested) | Prefer `mlkem768x25519-sha256` | Minutes |
| web-1 | SSH server | ✅ | `sntrup761x25519-sha512` (tested) | None | None |
| web-2 | SSH server | ❌ | `curve25519-sha256`, OpenSSH 8.9 (tested) | Upgrade OS | Hours |
| www via Cloudflare | TLS, both hops | ✅ | `X25519MLKEM768` (tested) | None | None |
| api.example.com | TLS | ❌ | `X25519`, curve pinned in nginx (tested) | Remove `ssl_ecdh_curve` | Minutes |
| api.example.com | Certificate | ⚠️ | ECDSA P-256 intermediate (tested) | Reissue before 15 Mar 2027 | Minutes |
| app container | Outbound HTTPS | ❌ | OpenSSL 3.0.13, `kex=X25519` (tested) | Rebuild on `debian:trixie` | Hours |
| Tailscale | VPN | ⚠️ | One peer on 1.104, falls back (inferred) | Update that peer | Minutes |
| backups.age | Files | ❌ | X25519 recipient (tested) | Re-encrypt to an `age1pq1` key | Minutes |
| Laptop | Disk | ✅ | FileVault on (tested) | None | None |
| Postgres | Database TLS | ⚪ | No access | Share read-only DB host | Unknown |
| Password manager | Accounts | ⚪ | Not scanned | Check vendor's PQ status | Unknown |

---

*I'm not a cryptography expert, and I compiled these checks and fixes by exploring several LLMs, articles and posts on X.*
